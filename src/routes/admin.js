// Your side: add shops, connect their WhatsApp, see what each one costs, make the bills.
import express from 'express';
import { q, q1 } from '../db.js';
import { config } from '../config.js';
import { encrypt, hashPassword, randomKey } from '../security.js';
import { adminOnly, fail } from './login.js';
import { getRates, saveRates, monthlyPrice } from '../pricing.js';
import { monthReport, validMonth } from '../usage.js';
import { checkNumber, registerNumber, subscribeAccount } from '../whatsapp.js';
import { addDemoShops } from '../demo-shops.js';

export const adminApi = express.Router();
adminApi.use(adminOnly);

adminApi.get('/', async (req, res) => {
  const month = validMonth(req.query.month);
  const shops = [];
  for (const s of await q(`select * from shops order by id`)) {
    shops.push({
      id: s.id, slug: s.slug, name: s.name, active: s.active, bot_on: s.bot_on, connected: Boolean(s.wa_token_enc && s.app_secret_enc && s.phone_number_id),
      phone_number_id: s.phone_number_id, waba_id: s.waba_id, privacy: `/privacy/${s.slug}`, display_phone: s.display_phone, owner_phone: s.owner_phone, has_token: Boolean(s.wa_token_enc), has_secret: Boolean(s.app_secret_enc),
      message_limit: s.message_limit, over_limit: s.over_limit, monthly_price: s.monthly_price, extra_price: s.extra_price, support_hours: s.support_hours, meta_paid_by: s.meta_paid_by,
      demo: `/demo/${s.slug}?k=${s.demo_key}`, report: await monthReport(s, month),
    });
  }
  const demo = await q1(`select coalesce(sum(cost_usd),0)::float8 as usd from ai_usage where channel = 'demo' and created_at > now() - interval '30 days'`);
  res.json({ demo_usd: demo.usd, month, shops, rates: await getRates(), webhook: `${config.publicUrl || `http://localhost:${config.port}`}/webhook`, ai_model: config.aiModel, ai_key: Boolean(config.aiKey), alerts: Boolean(config.alertTemplate), brand: config.brand });
});

adminApi.post('/rates', async (req, res) => {
  try { res.json(await saveRates(req.body)); } catch (e) { throw fail(400, e.message); }
});

adminApi.post('/shops', async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 100);
  if (!name) throw fail(400, 'Give the shop a name.');
  let slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'shop';
  if (slug === 'admin') slug = 'admin-shop';
  for (let i = 2, base = slug; await q1(`select 1 as yes from shops where slug = $1`, [slug]); i++) slug = `${base}-${i}`;
  const password = randomKey(8);
  const shop = await q1(`insert into shops (slug, name, password_hash, demo_key) values ($1,$2,$3,$4) returning id`, [slug, name, hashPassword(password), randomKey()]);
  res.json({ id: shop.id, slug, password }); // the only time the password is shown
});

adminApi.post('/demo-shops', async (req, res) => {
  await addDemoShops({ password: randomKey(12), key: 'random' });
  res.json({ ok: true });
});

const number = (v, min, max, label) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw fail(400, `${label} must be between ${min} and ${max}.`);
  return n;
};

adminApi.post('/shops/:id', async (req, res) => {
  const id = Number(req.params.id) || 0;
  const b = req.body, set = {};
  if (b.name !== undefined) {
    set.name = String(b.name).trim().slice(0, 100);
    if (!set.name) throw fail(400, 'Give the shop a name.');
  }
  if (b.active !== undefined) set.active = b.active === true;
  if (b.message_limit !== undefined) set.message_limit = Math.round(number(b.message_limit, 0, 1e6, 'Messages included'));
  if (b.monthly_price !== undefined) set.monthly_price = Math.round(number(b.monthly_price, 0, 1e7, 'Monthly price'));
  if (b.extra_price !== undefined) set.extra_price = number(b.extra_price, 0, 1000, 'Extra price');
  if (b.support_hours !== undefined) set.support_hours = number(b.support_hours, 0, 200, 'Support hours');
  if (['charge', 'stop'].includes(b.over_limit)) set.over_limit = b.over_limit;
  if (['me', 'shop'].includes(b.meta_paid_by)) set.meta_paid_by = b.meta_paid_by;
  if (b.phone_number_id !== undefined) {
    set.phone_number_id = String(b.phone_number_id).trim() || null;
    if (set.phone_number_id && !/^\d{8,20}$/.test(set.phone_number_id)) throw fail(400, 'The Phone Number ID is the long number from Meta, not the phone number.');
    if (await q1(`select 1 as yes from shops where phone_number_id = $1 and id <> $2`, [set.phone_number_id, id])) throw fail(400, 'Another shop already uses this Phone Number ID.');
  }
  if (b.waba_id !== undefined) {
    set.waba_id = String(b.waba_id).trim() || null;
    if (set.waba_id && !/^\d{8,20}$/.test(set.waba_id)) throw fail(400, 'The WhatsApp Business Account ID is a long number from Meta.');
  }
  if (b.display_phone !== undefined) set.display_phone = String(b.display_phone).trim().slice(0, 30) || null;
  if (b.owner_phone !== undefined) {
    set.owner_phone = String(b.owner_phone).replace(/\D/g, '').replace(/^0(\d{9})$/, '94$1') || null; // 077... -> 9477...
    if (set.owner_phone && set.owner_phone.length < 10) throw fail(400, 'Write the owner\'s full phone number, like 94771234567.');
  }
  if (b.wa_token) set.wa_token_enc = encrypt(String(b.wa_token).trim());
  if (b.app_secret) set.app_secret_enc = encrypt(String(b.app_secret).trim());
  for (const [column, value] of Object.entries(set)) { // column names come from the code above, never from the request
    await q(`update shops set ${column} = $2 where id = $1`, [id, value]);
  }
  res.json({ ok: true });
});

adminApi.post('/shops/:id/password', async (req, res) => {
  const password = randomKey(8);
  await q(`update shops set password_hash = $2 where id = $1`, [Number(req.params.id) || 0, hashPassword(password)]);
  res.json({ password });
});

// Asks WhatsApp "who am I?" with the saved keys. The quickest way to find a wrong key.
adminApi.post('/shops/:id/check', async (req, res) => {
  const shop = await q1(`select * from shops where id = $1`, [Number(req.params.id) || 0]);
  if (!shop?.phone_number_id || !shop.wa_token_enc) throw fail(400, 'Save the Phone Number ID and the access token first.');
  try {
    const n = await checkNumber(shop);
    if (n.display_phone_number) await q(`update shops set display_phone = $2 where id = $1`, [shop.id, n.display_phone_number]);
    res.json({ name: n.verified_name, phone: n.display_phone_number });
  } catch (e) { throw fail(400, e.message); }
});

// The last step of connecting a shop: check the keys, switch the number on, and ask Meta to send us its messages.
adminApi.post('/shops/:id/switch-on', async (req, res) => {
  const shop = await q1(`select * from shops where id = $1`, [Number(req.params.id) || 0]);
  if (!shop?.phone_number_id || !shop.waba_id || !shop.wa_token_enc || !shop.app_secret_enc) throw fail(400, 'Save all four WhatsApp fields first.');
  const pin = String(req.body.pin || '').trim();
  const steps = [];
  const step = async (what, work) => {
    if (steps.some((s) => !s.ok)) return null; // stop at the first problem
    try { const r = await work(); steps.push({ what, ok: true }); return r; } catch (e) { steps.push({ what, ok: false, problem: e.message }); return null; }
  };
  const number = await step('The keys work', () => checkNumber(shop));
  if (number?.display_phone_number) await q(`update shops set display_phone = $2 where id = $1`, [shop.id, number.display_phone_number]);
  await step('The number is switched on', async () => {
    if (number.status === 'CONNECTED') return; // already done, and Meta limits how often you may try
    if (!/^\d{6}$/.test(pin)) throw new Error('Type a 6-digit PIN first.');
    await registerNumber(shop, pin);
  });
  await step('Meta sends this shop\'s messages to your bot', () => subscribeAccount(shop));
  res.json({ steps, phone: number?.display_phone_number, name: number?.verified_name });
});

adminApi.delete('/shops/:id', async (req, res) => {
  const shop = await q1(`select name from shops where id = $1`, [Number(req.params.id) || 0]);
  if (!shop || req.body?.name !== shop.name) throw fail(400, 'Type the shop\'s name exactly to delete it.');
  await q(`delete from shops where id = $1`, [Number(req.params.id)]);
  res.json({ ok: true });
});

// Try a deal before you agree to it.
adminApi.post('/price', async (req, res) => {
  const b = req.body;
  const use = {
    messages: number(b.messages, 0, 1e6, 'Messages'), support_hours: number(b.support_hours, 0, 200, 'Support hours'),
    ai_usd: number(b.ai_usd_per_message, 0, 10, 'AI cost') * Number(b.messages), meta_paid_by: b.meta_paid_by === 'shop' ? 'shop' : 'me',
  };
  res.json(monthlyPrice(use, await getRates()));
});
