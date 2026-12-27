// The demo chat you show to a shop owner before they buy. Same bot, but no WhatsApp and no WhatsApp cost.
import express from 'express';
import { q, q1 } from '../db.js';
import { sameText, tooMany } from '../security.js';
import { onCustomerMessage } from '../bot.js';
import { fail } from './login.js';

export const demo = express.Router();

demo.use('/:slug', async (req, res, next) => {
  const shop = await q1(`select * from shops where slug = $1`, [req.params.slug]);
  // The link has a secret key in it, because every demo message costs you a little AI money.
  if (!shop || !sameText(req.query.k, shop.demo_key)) throw fail(404, 'This demo link doesn\'t work.');
  req.shop = shop;
  req.visitor = /^[\w-]{16,40}$/.test(req.query.visitor || '') ? req.query.visitor : null;
  next();
});

demo.get('/:slug', (req, res) => res.json({ name: req.shop.name }));

demo.get('/:slug/messages', async (req, res) => {
  if (!req.visitor) throw fail(400, 'Reload the page.');
  const chat = await q1(`select id, needs_attention, mode from chats where shop_id = $1 and channel = 'demo' and customer_id = $2`, [req.shop.id, req.visitor]);
  if (!chat) return res.json({ messages: [], waiting: false, handed: false });
  const messages = await q(`select id, sender, kind, body, photo_key, created_at from messages where chat_id = $1 and id > $2 and sender <> 'alert' order by id limit 100`, [chat.id, Number(req.query.after) || 0]);
  const last = await q1(`select sender from messages where chat_id = $1 order by id desc limit 1`, [chat.id]);
  res.json({ messages, waiting: last?.sender === 'customer' && chat.mode === 'bot', handed: chat.mode === 'human' });
});

demo.post('/:slug/messages', async (req, res) => {
  if (!req.visitor) throw fail(400, 'Reload the page.');
  const text = String(req.body.text || '').trim().slice(0, 1000);
  if (!text) throw fail(400, 'Write something first.');
  if (tooMany(`demo:${req.visitor}`, 40, 60) || tooMany(`demo-shop:${req.shop.id}`, 300, 60 * 24)) throw fail(429, 'This demo has had a lot of messages. Try again later.');
  await onCustomerMessage(req.shop, { channel: 'demo', customerId: req.visitor, name: 'Demo visitor', text, kind: 'text' });
  res.json({ ok: true });
});
