// Talking to WhatsApp (Meta's "Cloud API"). Everything goes through callGraph().
import { config } from './config.js';
import { decrypt } from './security.js';

async function callGraph(shop, path, body) {
  const res = await fetch(`${config.graphUrl}/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${decrypt(shop.wa_token_enc)}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`WhatsApp said no (${res.status}): ${data?.error?.message || 'unknown reason'}`);
  return data;
}

// Customers can hide their phone number behind a username. Then we only have WhatsApp's id
// for them, and it goes in "recipient" instead of "to".
const address = (chat) => (chat.phone ? { to: chat.phone } : { recipient: chat.customer_id });

async function send(shop, chat, message) {
  const data = await callGraph(shop, `${shop.phone_number_id}/messages`, {
    messaging_product: 'whatsapp', recipient_type: 'individual', ...address(chat), ...message,
  });
  return data.messages?.[0]?.id ?? null;
}

export const sendText = (shop, chat, body) =>
  send(shop, chat, { type: 'text', text: { body: body.slice(0, 4096), preview_url: false } });

export const sendPhoto = (shop, chat, link, caption) =>
  send(shop, chat, { type: 'image', image: { link, caption: caption.slice(0, 1024) } });

/** Blue ticks + "typing..." while the AI is thinking. Not important, so errors are ignored. */
export const showTyping = (shop, waId) =>
  callGraph(shop, `${shop.phone_number_id}/messages`, {
    messaging_product: 'whatsapp', status: 'read', message_id: waId, typing_indicator: { type: 'text' },
  }).catch(() => {});

/** Alerts the owner's own phone. Needs a template approved by Meta (README, step 6). */
export const sendOwnerAlert = (shop, reason, customer) =>
  send(shop, { phone: shop.owner_phone.replace(/\D/g, '') }, {
    type: 'template',
    template: {
      name: config.alertTemplate,
      language: { code: config.alertLang },
      components: [{ type: 'body', parameters: [{ type: 'text', text: customer.slice(0, 60) }, { type: 'text', text: reason.replace(/\s+/g, ' ').slice(0, 200) }] }],
    },
  });

/** Downloads something the customer sent. Returns null if it's the wrong kind of file or too big. */
async function download(shop, mediaId, allowed, maxBytes) {
  const info = await callGraph(shop, encodeURIComponent(mediaId));
  if (!allowed.test(info.mime_type || '') || Number(info.file_size) > maxBytes) return null;
  const res = await fetch(info.url, {
    headers: { Authorization: `Bearer ${decrypt(shop.wa_token_enc)}` }, signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) return null;
  const data = Buffer.from(await res.arrayBuffer());
  return data.length <= maxBytes ? { mime: info.mime_type, data } : null;
}

/** A photo, so the AI can look at it. */
export async function downloadPhoto(shop, mediaId) {
  const photo = await download(shop, mediaId, /^image\/(jpeg|png|webp)$/, 4_000_000);
  return photo && { mime: photo.mime, base64: photo.data.toString('base64') };
}

/** A voice message. 3 MB is far longer than a normal question, and a limit stops someone from sending an hour of radio. */
export const downloadVoice = (shop, mediaId) => download(shop, mediaId, /^audio\//, 3_000_000);

/** Turns Meta's big nested webhook into a simple list of things that happened. */
export function readWebhook(payload) {
  const events = [];
  for (const entry of payload?.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      const numberId = v.metadata?.phone_number_id;
      if (!numberId) continue;
      if (change.field === 'messages') {
        (v.messages || []).forEach((m, i) => {
          const contact = v.contacts?.find((c) => c.user_id && c.user_id === m.from_user_id) || v.contacts?.[i] || v.contacts?.[0] || {};
          const customerId = m.from_user_id || contact.user_id || m.from;
          if (!customerId || m.group_id) return;
          const phone = [m.from, contact.wa_id].find((x) => /^\d{6,}$/.test(x || '')) || null;
          events.push({
            type: 'message', numberId, customerId, phone, waId: m.id, kind: m.type,
            name: contact.profile?.name || contact.profile?.username || '',
            text: textOf(m), mediaId: m.image?.id || m.audio?.id || null, sentAt: Number(m.timestamp) * 1000 || Date.now(),
          });
        });
        for (const s of v.statuses || []) {
          events.push({ type: 'status', numberId, waId: s.id, status: s.status, billing: billingOf(s.pricing), error: s.errors?.[0]?.title });
        }
      }
      // The owner answered from the WhatsApp Business app on their own phone.
      if (change.field === 'smb_message_echoes') {
        for (const m of v.message_echoes || []) {
          const customerId = m.to_user_id || m.to;
          if (customerId) events.push({ type: 'echo', numberId, customerId, phone: m.to || null, waId: m.id, text: textOf(m) });
        }
      }
    }
  }
  return events;
}

function textOf(m) {
  return (
    m.text?.body || m.image?.caption || m.button?.text ||
    m.interactive?.button_reply?.title || m.interactive?.list_reply?.title ||
    (m.location ? `[Location: ${[m.location.name, m.location.address].filter(Boolean).join(', ') || `${m.location.latitude}, ${m.location.longitude}`}]` : '') || ''
  );
}

// Meta tells us if each message was free or paid. We save it so your bill matches theirs.
const billingOf = (p) => (!p?.type ? null : p.type === 'regular' ? 'paid' : 'free');

/** Asks WhatsApp which number these keys belong to. status is CONNECTED once the number is switched on. */
export const checkNumber = (shop) => callGraph(shop, `${shop.phone_number_id}?fields=display_phone_number,verified_name,status`);

/** Switches a new number on. Meta only allows this from code, not on its website.
 *  The PIN becomes the number's two-step code (or must match the one it already has). Max 10 tries in 3 days. */
export const registerNumber = (shop, pin) => callGraph(shop, `${shop.phone_number_id}/register`, { messaging_product: 'whatsapp', pin });

/** Tells Meta: "send this account's messages to our app". Without it the bot never hears anything. */
export const subscribeAccount = (shop) => callGraph(shop, `${shop.waba_id}/subscribed_apps`, {});
