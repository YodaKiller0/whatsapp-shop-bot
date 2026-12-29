// Everything the shop owner can do. Every query has "shop_id = $1", so shops can never see each other's data.
import express from 'express';
import { q, q1 } from '../db.js';
import { config } from '../config.js';
import { randomKey, hashPassword, checkPassword } from '../security.js';
import { fail, shopOnly } from './login.js';
import { say, forgetChat, ownerReplied } from '../bot.js';
import { monthReport, validMonth } from '../usage.js';
import { readProductList } from '../product-list.js';

export const shopApi = express.Router();
shopApi.use(shopOnly);

const text = (v, max) => String(v ?? '').trim().slice(0, max);
const INFO = { about: 2000, hours: 500, location: 500, delivery: 1500, payment: 1000, faq: 6000, tone: 300 };

// ---- Overview (asked for every few seconds to show what's new)
shopApi.get('/', async (req, res) => {
  const s = req.shop;
  const counts = await q1(
    `select (select count(*) from chats where shop_id = $1 and needs_attention and not hidden)::int as attention,
            (select count(*) from orders where shop_id = $1 and status = 'new')::int as new_orders`, [s.id]);
  res.json({
    id: s.id, name: s.name, slug: s.slug, bot_on: s.bot_on, active: s.active, connected: Boolean(s.wa_token_enc && s.phone_number_id),
    display_phone: s.display_phone, demo: `/demo/${s.slug}?k=${s.demo_key}`, is_admin: req.isAdmin, pause_minutes: s.pause_minutes, brand: config.brand,
    info: Object.fromEntries(Object.keys(INFO).map((k) => [k, s[k]])), ...counts,
  });
});

shopApi.post('/info', async (req, res) => {
  for (const [key, max] of Object.entries(INFO)) { // keys come from our own list, never from the request
    if (req.body[key] !== undefined) await q(`update shops set ${key} = $2 where id = $1`, [req.shop.id, text(req.body[key], max)]);
  }
  if (req.body.pause_minutes !== undefined) {
    const n = Number(req.body.pause_minutes);
    if (!Number.isInteger(n) || n < 0 || n > 720) throw fail(400, 'Choose between 0 and 720 minutes.');
    await q(`update shops set pause_minutes = $2 where id = $1`, [req.shop.id, n]);
  }
  res.json({ ok: true });
});
shopApi.post('/bot', async (req, res) => {
  await q(`update shops set bot_on = $2 where id = $1`, [req.shop.id, req.body.on === true]);
  res.json({ ok: true });
});
shopApi.post('/password', async (req, res) => {
  if (!req.isAdmin && !checkPassword(String(req.body.old || ''), req.shop.password_hash)) throw fail(400, 'The old password is wrong.');
  if (String(req.body.new || '').length < 8) throw fail(400, 'Use 8 characters or more.');
  await q(`update shops set password_hash = $2 where id = $1`, [req.shop.id, hashPassword(String(req.body.new))]);
  res.json({ ok: true });
});

// ---- Chats
shopApi.get('/chats', async (req, res) => {
  res.json(await q(
    `select c.id, c.channel, c.customer_name, c.phone, c.mode, c.needs_attention, c.attention_reason, c.last_message_at,
            (c.mode = 'human' and c.human_until > now()) as paused, m.body as last, m.kind as last_kind, m.sender as last_sender
     from chats c left join lateral (select body, kind, sender from messages where chat_id = c.id and sender <> 'alert' order by id desc limit 1) m on true
     where c.shop_id = $1 and not c.hidden and m.sender is not null
     order by c.needs_attention desc, c.last_message_at desc limit 200`, [req.shop.id]));
});

const getChat = async (req) => {
  const chat = await q1(`select * from chats where id = $2 and shop_id = $1 and not hidden`, [req.shop.id, Number(req.params.id) || 0]);
  if (!chat) throw fail(404, 'Chat not found.');
  return chat;
};

shopApi.get('/chats/:id', async (req, res) => {
  const chat = await getChat(req);
  const messages = await q(`select id, sender, kind, body, photo_key, status, created_at from messages where chat_id = $1 order by id desc limit 200`, [chat.id]);
  const last = await q1(`select created_at from messages where chat_id = $1 and sender = 'customer' order by id desc limit 1`, [chat.id]);
  res.json({
    id: chat.id, channel: chat.channel, customer_name: chat.customer_name, phone: chat.phone, needs_attention: chat.needs_attention,
    attention_reason: chat.attention_reason, paused: chat.mode === 'human' && new Date(chat.human_until) > new Date(), human_until: chat.human_until, held: chat.held,
    can_reply: chat.channel === 'demo' || Boolean(last && Date.now() - new Date(last.created_at) < 24 * 3600_000), messages: messages.reverse(),
  });
});

// "What the AI did": only for you. It shows how the bot works inside, which a shop owner doesn't need.
shopApi.get('/chats/:id/traces', async (req, res) => {
  if (!req.isAdmin) throw fail(404, 'Not found.');
  const chat = await getChat(req);
  res.json(await q(
    `select t.id, t.outcome, t.model, t.steps, t.tokens_in, t.tokens_out, t.cost_usd, t.ms, t.created_at, ask.body as question, ask.kind as question_kind, ans.body as reply
     from traces t left join messages ask on ask.id = t.question_id left join messages ans on ans.id = t.reply_id
     where t.chat_id = $1 and t.shop_id = $2 order by t.id desc limit 30`, [chat.id, req.shop.id]));
});

shopApi.post('/chats/:id/reply', async (req, res) => {
  const chat = await getChat(req);
  const body = text(req.body.text, 4000);
  if (!body) throw fail(400, 'Write something first.');
  const last = await q1(`select created_at from messages where chat_id = $1 and sender = 'customer' order by id desc limit 1`, [chat.id]);
  if (chat.channel === 'whatsapp' && (!last || Date.now() - new Date(last.created_at) > 24 * 3600_000)) {
    throw fail(400, 'WhatsApp only allows replies within 24 hours of the customer\'s last message.');
  }
  try { await say(req.shop, chat, 'owner', body); } catch (e) { throw fail(400, e.message); }
  // You stepped in, so the bot stays quiet in this chat for a while.
  await ownerReplied(req.shop, chat.id);
  res.json({ ok: true });
});
shopApi.post('/chats/:id/bot', async (req, res) => { // give the chat back to the bot, or take it
  const chat = await getChat(req);
  await q(`update chats set mode = $2, held = ($2 = 'human'), human_until = case when $2 = 'human' then now() + make_interval(hours => $3::int) end,
             needs_attention = false, attention_reason = null where id = $1`, [chat.id, req.body.on === true ? 'bot' : 'human', config.handoverHours]);
  res.json({ ok: true });
});
shopApi.post('/chats/:id/done', async (req, res) => {
  const chat = await getChat(req);
  await q(`update chats set needs_attention = false, attention_reason = null where id = $1`, [chat.id]);
  res.json({ ok: true });
});
shopApi.delete('/chats/:id', async (req, res) => {
  await forgetChat((await getChat(req)).id);
  res.json({ ok: true });
});

// ---- Orders
shopApi.get('/orders', async (req, res) => {
  res.json(await q(`select * from orders where shop_id = $1 order by (status = 'new') desc, id desc limit 300`, [req.shop.id]));
});
shopApi.post('/orders/:id', async (req, res) => {
  if (!['new', 'confirmed', 'done', 'cancelled'].includes(req.body.status)) throw fail(400, 'Unknown status.');
  await q(`update orders set status = $3 where id = $2 and shop_id = $1`, [req.shop.id, Number(req.params.id) || 0, req.body.status]);
  res.json({ ok: true });
});

// ---- Products
shopApi.get('/products', async (req, res) => {
  res.json(await q(
    `select p.id, p.name, p.price, p.category, p.description, p.in_stock, ph.key as photo_key
     from products p left join product_photos ph on ph.product_id = p.id where p.shop_id = $1 order by p.category, p.name, p.id`, [req.shop.id]));
});
function readProduct(b) {
  const name = text(b.name, 150);
  if (!name) throw fail(400, 'Give the product a name.');
  const raw = b.price === '' || b.price == null ? null : Math.round(Number(b.price));
  if (raw !== null && (!Number.isInteger(raw) || raw < 0 || raw > 100_000_000)) throw fail(400, 'The price must be a number.');
  return [name, raw, text(b.category, 60), text(b.description, 600), b.in_stock !== false];
}
const room = async (shopId, adding) => {
  const { n } = await q1(`select count(*)::int as n from products where shop_id = $1`, [shopId]);
  if (n + adding > 3000) throw fail(400, 'One shop can have 3,000 products at most.');
};
shopApi.post('/products', async (req, res) => {
  const p = readProduct(req.body);
  await room(req.shop.id, 1);
  res.json(await q1(`insert into products (shop_id, name, price, category, description, in_stock) values ($1,$2,$3,$4,$5,$6) returning id`, [req.shop.id, ...p]));
});
shopApi.post('/products/list', async (req, res) => { // many at once, pasted from Excel
  const { products, problems } = readProductList(String(req.body.text || ''));
  if (req.body.save === true && !problems.length) {
    await room(req.shop.id, products.length);
    for (const p of products) {
      await q(`insert into products (shop_id, name, price, category, description, in_stock) values ($1,$2,$3,$4,$5,true)`, [req.shop.id, p.name, p.price, p.category, p.description]);
    }
  }
  res.json({ products, problems });
});
shopApi.post('/products/:id', async (req, res) => {
  const rows = await q(`update products set name=$3, price=$4, category=$5, description=$6, in_stock=$7 where id=$2 and shop_id=$1 returning id`, [req.shop.id, Number(req.params.id) || 0, ...readProduct(req.body)]);
  if (!rows.length) throw fail(404, 'Product not found.');
  res.json({ ok: true });
});
shopApi.delete('/products/:id', async (req, res) => {
  await q(`delete from products where id = $2 and shop_id = $1`, [req.shop.id, Number(req.params.id) || 0]);
  res.json({ ok: true });
});
// The browser makes the photo small first (see shop.js), then sends it here.
shopApi.put('/products/:id/photo', express.raw({ type: ['image/jpeg', 'image/png'], limit: '1mb' }), async (req, res) => {
  const p = await q1(`select id from products where id = $2 and shop_id = $1`, [req.shop.id, Number(req.params.id) || 0]);
  if (!p) throw fail(404, 'Product not found.');
  const b = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  // Look at the first bytes, not at what the browser claims: is it really a JPEG or PNG?
  const mime = b.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg' : b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png' : null;
  if (!mime) throw fail(400, 'Please use a JPG or PNG photo.');
  const key = randomKey();
  await q(`insert into product_photos (product_id, key, mime, data) values ($1,$2,$3,$4)
           on conflict (product_id) do update set key = excluded.key, mime = excluded.mime, data = excluded.data`, [p.id, key, mime, b]);
  res.json({ photo_key: key });
});

// ---- This month's use. Owners see their use and their bill, never your costs.
shopApi.get('/usage', async (req, res) => {
  const r = await monthReport(req.shop, validMonth(req.query.month));
  res.json({ month: r.month, days: r.days, messages: r.messages, people: r.people, limit: r.limit, over_limit: req.shop.over_limit, monthly_price: r.monthly_price, extra_messages: r.extra_messages, extra_price: r.extra_price, extra_charge: r.extra_charge, bill: r.bill });
});
