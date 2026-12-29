// What happens to a message, from the moment it arrives until the reply is sent.
import { q, q1 } from './db.js';
import { config } from './config.js';
import { think } from './ai.js';
import { messagesSent, recordVoice } from './usage.js';
import { startTrace, saveTrace, earlierTotals } from './trace.js';
import { canHear, writeDown } from './voice.js';
import * as wa from './whatsapp.js';

const timers = new Map(); // chat id -> timer (waiting for more messages)
const busy = new Set();   // chat ids we're answering right now
const again = new Set();  // a new message came while we were busy

const FALLBACK = 'Thank you for your message. Someone from the shop will reply to you here soon.';
const WAITING = 'New message is waiting';
const VOICE_NOTE = "Sorry, I can't listen to voice messages. Please type your question, or wait and someone from the shop will reply here.";

// ---------------------------------------------------------------- incoming

/** A customer wrote something. Works the same for WhatsApp and for the demo page. */
export async function onCustomerMessage(shop, m) {
  const chat = await findChat(shop, m);
  const kind = m.kind || 'text';
  if (kind === 'reaction' || kind === 'system' || kind === 'unsupported') return chat;

  // Meta sometimes delivers the same webhook twice. wa_id is unique, so the second one saves nothing.
  const saved = await q1(
    `insert into messages (shop_id, chat_id, sender, kind, body, media_id, wa_id) values ($1,$2,'customer',$3,$4,$5,$6)
     on conflict (wa_id) do nothing returning id`,
    [shop.id, chat.id, kind, (m.text || '').slice(0, 4000), m.mediaId || null, m.waId || null],
  );
  if (!saved) return chat;
  await q(`update chats set last_message_at = now(), hidden = false where id = $1`, [chat.id]);

  // After a long outage Meta delivers old messages. Answering those hours late looks silly, so flag them instead.
  const isOld = m.sentAt && Date.now() - m.sentAt > 6 * 3600_000;
  if (!botMayAnswer(shop, chat) || isOld) {
    await q(`update chats set needs_attention = true, attention_reason = coalesce(attention_reason, $2) where id = $1`, [chat.id, WAITING]);
    return chat;
  }
  if (m.waId && shop.wa_token_enc) wa.showTyping(shop, m.waId);
  answerSoon(chat.id);
  return chat;
}

/** The owner replied from their own phone: save it, and keep the bot quiet in this chat. */
export async function onOwnerPhoneMessage(shop, m) {
  const chat = await findChat(shop, m);
  await q(
    `insert into messages (shop_id, chat_id, sender, body, wa_id) values ($1,$2,'owner_phone',$3,$4) on conflict (wa_id) do nothing`,
    [shop.id, chat.id, m.text || '[Sent from the phone]', m.waId],
  );
  await ownerReplied(shop, chat.id);
}

/** The owner just wrote in this chat (dashboard or phone). The bot waits a few minutes, so they don't talk at
 *  the same time. If the owner pressed "Take over", it stays quiet until they give the chat back. */
export async function ownerReplied(shop, chatId) {
  await q(
    `update chats set mode = 'human', needs_attention = false, attention_reason = null,
       human_until = now() + make_interval(mins => case when held then $3::int else $2::int end) where id = $1`,
    [chatId, shop.pause_minutes, config.handoverHours * 60],
  );
}

/** Runs every few seconds: the wait is over and the customer is still waiting, so the bot answers. */
export async function answerAfterPause() {
  const rows = await q(
    `select c.id from chats c join shops s on s.id = c.shop_id
     where c.mode = 'human' and c.human_until < now() and not c.hidden and s.bot_on and s.active
       and c.last_message_at > now() - interval '3 hours'
       and (select sender from messages where chat_id = c.id and sender <> 'alert' order by id desc limit 1) = 'customer'`,
  );
  rows.filter((r) => !timers.has(r.id) && !busy.has(r.id)).forEach((r) => answerSoon(r.id));
}

export async function onStatus(m, secondTry = false) {
  // Reports can arrive out of order, so never go backwards from "read" to "delivered".
  const rows = await q(
    `update messages set billing = coalesce($3, billing),
       status = case when $2 = 'failed' or array_position(array['sent','delivered','read'], $2) >= coalesce(array_position(array['sent','delivered','read'], status), 0) then $2 else status end
     where wa_id = $1 returning id`,
    [m.waId, m.status, m.billing],
  );
  // The report can even arrive before we finished saving the message. Look once more in 3 seconds.
  if (!rows.length && !secondTry) setTimeout(() => onStatus(m, true).catch(() => {}), 3000);
  if (m.status === 'failed') console.error(`Message ${m.waId} failed: ${m.error || 'no reason given'}`);
}

async function findChat(shop, m) {
  const channel = m.channel || 'whatsapp';
  // Someone may have been saved by phone number first and get a WhatsApp id later. Treat them as one person.
  const known = await q1(
    `select * from chats where shop_id = $1 and channel = $2 and (customer_id = $3 or ($4::text is not null and phone = $4))
     order by (customer_id = $3) desc limit 1`,
    [shop.id, channel, m.customerId, m.phone || null],
  );
  if (known) {
    if ((m.name && m.name !== known.customer_name) || (m.phone && m.phone !== known.phone)) {
      await q(`update chats set customer_name = coalesce(nullif($2,''), customer_name), phone = coalesce($3, phone) where id = $1`, [known.id, m.name || '', m.phone || null]);
    }
    return { ...known, phone: m.phone || known.phone };
  }
  return q1(
    `insert into chats (shop_id, channel, customer_id, phone, customer_name) values ($1,$2,$3,$4,$5)
     on conflict (shop_id, channel, customer_id) do update set last_message_at = now() returning *`,
    [shop.id, channel, m.customerId, m.phone || null, m.name || null],
  );
}

const botMayAnswer = (shop, chat) =>
  shop.active && shop.bot_on && (chat.mode === 'bot' || (chat.human_until && new Date(chat.human_until) < new Date()));

// ---------------------------------------------------------------- answering

function answerSoon(chatId) {
  clearTimeout(timers.get(chatId));
  timers.set(chatId, setTimeout(() => {
    timers.delete(chatId);
    answer(chatId).catch((e) => console.error('Answer failed:', e));
  }, config.batchWaitMs));
}

async function answer(chatId) {
  if (busy.has(chatId)) { again.add(chatId); return; } // never two answers at once in one chat
  busy.add(chatId);
  try {
    // Read everything fresh: the owner may have switched the bot off while we waited.
    const chat = await q1(`select * from chats where id = $1`, [chatId]);
    const shop = await q1(`select * from shops where id = $1`, [chat.shop_id]);
    if (!botMayAnswer(shop, chat)) return;
    if (chat.mode === 'human') {
      await q(
        `update chats set mode = 'bot', human_until = null, held = false,
           needs_attention = needs_attention and attention_reason <> $2, attention_reason = nullif(attention_reason, $2) where id = $1`,
        [chatId, WAITING],
      );
    }

    if (chat.channel === 'whatsapp' && shop.over_limit === 'stop' && (await messagesSent(shop.id)) >= shop.message_limit) {
      const told = await q1(`select 1 as yes from messages where shop_id = $1 and sender = 'alert' and body like '%Monthly message limit%' and created_at > now() - interval '20 days' limit 1`, [shop.id]);
      await handToHuman(chatId, 'Monthly message limit reached. Please reply yourself, or ask to raise the limit.', false, Boolean(told));
      return; // stays silent: every message costs money
    }
    const today = await q1(`select count(*)::int as n from messages where chat_id = $1 and sender = 'bot' and created_at > now() - interval '1 day'`, [chatId]);
    if (today.n >= config.maxRepliesPerChatPerDay) {
      await handToHuman(chatId, 'Very long chat today. The bot stopped so it doesn\'t waste messages.');
      return;
    }

    const messages = (await q(`select * from messages where chat_id = $1 order by id desc limit $2`, [chatId, config.historyMessages])).reverse().filter((m) => m.sender !== 'alert');
    if (messages.at(-1)?.sender !== 'customer') return;

    const trace = startTrace(), model = config.aiModel, questionId = messages.at(-1).id;
    const unread = messages.slice(messages.findLastIndex((m) => m.sender !== 'customer') + 1);
    await listen(shop, chat, unread, trace);

    // Files, and voice messages we couldn't turn into text: the AI can't use them.
    if (unread.every((m) => !(['text', 'image', 'button', 'interactive', 'location'].includes(m.kind) || (m.kind === 'audio' && m.body)))) {
      await say(shop, chat, 'bot', VOICE_NOTE);
      await handToHuman(chatId, unread.at(-1).kind === 'audio' ? 'Sent a voice message' : `Sent a file (${unread.at(-1).kind})`, true);
      if (trace.steps.length) await saveTrace(shop, chat, trace, { questionId, outcome: 'handed', model });
      return;
    }

    const photos = new Map();
    for (const m of unread.filter((x) => x.kind === 'image' && x.media_id).slice(-2)) {
      const photo = await wa.downloadPhoto(shop, m.media_id).catch(() => null);
      if (photo) photos.set(m.id, photo);
    }

    let reply, handed = false, outcome = 'answered';
    try {
      reply = await think(shop, chat, messages, photos, {
        sendPhotos: (input, products) => sendPhotos(shop, chat, input, products),
        saveOrder: (input, products) => {
          onlyHeard(input.phone, messages);
          return saveOrder(shop, chat, input, products);
        },
        askOwner: async (input) => {
          handed = true;
          await handToHuman(chatId, String(input.reason || 'Needs a person').slice(0, 300));
          return 'Done. The shop has been told. Now tell the customer that someone will reply here.';
        },
      }, trace, await earlierTotals(chatId));
      if (handed) outcome = 'handed';
    } catch (e) {
      console.error('AI problem:', e.message);
      trace.add('check', { problem: `Technical problem: ${e.message}` });
      outcome = 'error';
      await handToHuman(chatId, 'The AI had a technical problem. Please reply yourself.');
      reply = FALLBACK;
    }
    if (trace.blocked) {
      outcome = 'blocked';
      if (!handed) await handToHuman(chatId, `The bot wrote a price it can't be sure of (${trace.blocked.join('; ')}), so we stopped it. Please reply yourself.`.slice(0, 300));
      reply = FALLBACK;
    } else if (!reply && !handed) {
      outcome = 'handed';
      await handToHuman(chatId, 'The bot could not answer this one.');
      reply = FALLBACK;
    }
    // Did the owner answer while the AI was thinking? Then the bot keeps quiet.
    const ownerWasFaster = await q1(`select 1 as yes from messages where chat_id = $1 and id > $2 and sender in ('owner','owner_phone') limit 1`, [chatId, messages.at(-1).id]);
    if (ownerWasFaster) outcome = 'quiet';
    let replyId = null;
    try {
      if (reply && !ownerWasFaster) replyId = await say(shop, chat, 'bot', reply);
    } finally {
      await saveTrace(shop, chat, trace, { questionId, replyId, outcome, model });
    }
  } finally {
    busy.delete(chatId);
    if (again.delete(chatId)) answerSoon(chatId);
  }
}

/** Turns new voice messages into text and saves the words, so the owner and the AI can both read them. */
async function listen(shop, chat, unread, trace) {
  if (!canHear()) return;
  for (const m of unread.filter((x) => x.kind === 'audio' && !x.body && x.media_id).slice(-5)) {
    try {
      const audio = await wa.downloadVoice(shop, m.media_id);
      if (!audio) throw new Error('The recording is too long or can\'t be opened');
      const { text, seconds } = await writeDown(audio);
      trace.usd += await recordVoice(shop, chat, config.voiceModel, seconds);
      if (!text) throw new Error('No words in this recording');
      m.body = text;
      await q(`update messages set body = $2 where id = $1`, [m.id, text]);
      trace.add('voice', { result: text });
    } catch (e) {
      console.error('Voice message:', e.message);
      trace.add('voice', { result: e.message, failed: true });
    }
  }
}

/** A phone number that was only ever spoken may be misheard. The bot has to write it down for the customer to check first. */
function onlyHeard(phone, messages) {
  const digits = String(phone || '').replace(/\D/g, '').slice(-9);
  if (digits.length < 9 || !messages.some((m) => m.sender === 'customer' && m.kind === 'audio' && m.body)) return;
  const inWriting = messages.some((m) => (m.sender !== 'customer' || m.kind !== 'audio') && m.body.replace(/\D/g, '').includes(digits));
  if (!inWriting) throw new Error('This phone number came from a voice message and may be misheard. Write the items, name, phone number and address back to the customer, ask if everything is right, and save the order after they say yes.');
}

/** Sends a text and saves it. sender is 'bot' or 'owner'. Returns the id of the saved message. */
export async function say(shop, chat, sender, body) {
  let waId = null, status = null, problem = null;
  if (chat.channel === 'whatsapp') {
    try {
      waId = await wa.sendText(shop, chat, body);
      status = 'sent';
    } catch (e) {
      status = 'failed';
      problem = e.message;
      console.error(e.message);
    }
  }
  const saved = await q1(`insert into messages (shop_id, chat_id, sender, body, wa_id, status) values ($1,$2,$3,$4,$5,$6) returning id`, [shop.id, chat.id, sender, body, waId, status]);
  await q(`update chats set last_message_at = now() where id = $1`, [chat.id]);
  if (problem) {
    if (sender === 'bot') await handToHuman(chat.id, 'A reply could not be sent. Check the WhatsApp connection.');
    throw new Error(problem);
  }
  return saved.id;
}

// ---------------------------------------------------------------- the tools that change something

async function sendPhotos(shop, chat, input, products) {
  const ids = [...new Set(Array.isArray(input.product_ids) ? input.product_ids : [])].slice(0, 3);
  const sent = [], missing = [];
  for (const id of ids) {
    const p = products.find((x) => x.id === id);
    if (!p?.photo_key) { missing.push(`#${id}`); continue; }
    const caption = `${p.name}${p.price == null ? '' : ` - Rs ${p.price.toLocaleString('en-LK')}`}`;
    let waId = null;
    if (chat.channel === 'whatsapp') waId = await wa.sendPhoto(shop, chat, `${config.publicUrl}/photo/${p.photo_key}`, caption);
    await q(`insert into messages (shop_id, chat_id, sender, kind, body, photo_key, wa_id, status) values ($1,$2,'bot','image',$3,$4,$5,$6)`,
      [shop.id, chat.id, caption, p.photo_key, waId, waId ? 'sent' : null]);
    sent.push(p.name);
  }
  if (!sent.length) throw new Error(`No photo for ${missing.join(', ') || 'that product'}. Describe it in words instead.`);
  return `Sent: ${sent.join(', ')}.${missing.length ? ` No photo for ${missing.join(', ')}.` : ''}`;
}

// The AI's order is a request, not a fact. We check every part and work out the price ourselves,
// so nobody can talk the bot into selling a phone for Rs 1.
export async function saveOrder(shop, chat, input, products) {
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 30) throw new Error('The order has no items.');
  const items = input.items.map((it) => {
    const p = products.find((x) => x.id === it.product_id);
    if (!p) throw new Error(`There is no product #${it.product_id}. Check the product list.`);
    if (!p.in_stock) throw new Error(`${p.name} is out of stock.`);
    if (!Number.isInteger(it.quantity) || it.quantity < 1 || it.quantity > 1000) throw new Error(`Ask the customer how many ${p.name} they want.`);
    return { product_id: p.id, name: p.name, price: p.price, quantity: it.quantity };
  });
  const clean = (v, max) => String(v || '').trim().slice(0, max);
  const name = clean(input.customer_name, 100), phone = clean(input.phone, 30), where = clean(input.address, 300);
  if (!name) throw new Error('Ask for the customer\'s name.');
  if (phone.replace(/\D/g, '').length < 9) throw new Error('Ask for a full phone number.');
  if (!where) throw new Error('Ask for the address, or if they will pick it up.');

  const total = items.some((i) => i.price == null) ? null : items.reduce((s, i) => s + i.price * i.quantity, 0);
  const same = await q1(
    `select id from orders where chat_id = $1 and items = $2::jsonb and address = $3 and status = 'new' and created_at > now() - interval '30 minutes'`,
    [chat.id, JSON.stringify(items), where],
  );
  if (same) return `This order is already saved as order ${same.id}. Don't save it again.`;
  const order = await q1(
    `insert into orders (shop_id, chat_id, channel, customer_name, phone, address, note, items, total) values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9) returning id`,
    [shop.id, chat.id, chat.channel, name, phone, where, clean(input.note, 500), JSON.stringify(items), total],
  );
  await alertOwner(chat.id, `New order ${order.id}${total == null ? '' : `, Rs ${total.toLocaleString('en-LK')}`}`, true);
  return `Saved as order ${order.id}. ${total == null ? 'One price must be confirmed by the shop, so give no total.' : `Total for the items: Rs ${total.toLocaleString('en-LK')} (delivery not included).`} The shop will confirm it.`;
}

/** Pause the bot in one chat and call the owner. */
export async function handToHuman(chatId, reason, keepBotOn = false, quiet = false) {
  await q(
    `update chats set mode = case when $4 then mode else 'human' end, held = false,
       human_until = case when $4 then human_until else now() + make_interval(hours => $3::int) end,
       needs_attention = ($2::text is not null), attention_reason = $2 where id = $1`,
    [chatId, reason, config.handoverHours, keepBotOn],
  );
  if (reason && !quiet) await alertOwner(chatId, reason);
}

async function alertOwner(chatId, reason, always = false) {
  const chat = await q1(`select * from chats where id = $1`, [chatId]);
  const shop = await q1(`select * from shops where id = $1`, [chat.shop_id]);
  if (chat.channel !== 'whatsapp' || !config.alertTemplate || !shop.owner_phone || !shop.wa_token_enc) return;
  // At most one alert per chat every 30 minutes, because each one costs a little.
  if (!always && chat.last_alert_at && Date.now() - new Date(chat.last_alert_at) < 30 * 60_000) return;
  try {
    const waId = await wa.sendOwnerAlert(shop, reason, chat.customer_name || chat.phone || 'A customer');
    await q(`update chats set last_alert_at = now() where id = $1`, [chatId]);
    await q(`insert into messages (shop_id, chat_id, sender, body, wa_id, status) values ($1,$2,'alert',$3,$4,'sent')`, [shop.id, chatId, `Alert sent to the owner: ${reason}`, waId]);
  } catch (e) {
    console.error('Owner alert failed:', e.message);
  }
}

// ---------------------------------------------------------------- housekeeping

/** After a restart, answer customers who were waiting. */
export async function answerWaitingChats() {
  const rows = await q(
    `select c.id from chats c where c.last_message_at > now() - interval '15 minutes'
       and (select sender from messages where chat_id = c.id order by id desc limit 1) = 'customer'`,
  );
  rows.forEach((r) => answerSoon(r.id));
}

/** Privacy: wipe what was said and who said it, but keep the empty rows so old bills still add up. */
export async function forgetChat(chatId) {
  await q(`update messages set body = '', media_id = null, photo_key = null where chat_id = $1`, [chatId]);
  await q(`delete from traces where chat_id = $1`, [chatId]); // the diary repeats names and addresses
  await q(`update chats set customer_id = 'deleted-' || id, phone = null, customer_name = null, attention_reason = null, needs_attention = false, hidden = true where id = $1`, [chatId]);
}
export async function forgetOldChats() {
  const old = await q(`select id from chats where not hidden and last_message_at < now() - make_interval(days => $1::int)`, [config.retentionDays]);
  for (const c of old) await forgetChat(c.id);
}
