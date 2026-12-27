// Meta calls this address every time something happens on a shop's WhatsApp number.
import express from 'express';
import { config } from '../config.js';
import { q1 } from '../db.js';
import { decrypt, isFromMeta, sameText } from '../security.js';
import { readWebhook } from '../whatsapp.js';
import { onCustomerMessage, onOwnerPhoneMessage, onStatus } from '../bot.js';

export const webhook = express.Router();

// Once, when you set it up: Meta checks that this address is really yours.
webhook.get('/', (req, res) => {
  if (req.query['hub.mode'] === 'subscribe' && sameText(req.query['hub.verify_token'], config.verifyToken)) {
    return res.type('text/plain').send(String(req.query['hub.challenge'] ?? ''));
  }
  res.sendStatus(403);
});

webhook.post('/', express.raw({ type: '*/*', limit: '3mb' }), async (req, res) => {
  let payload;
  try { payload = JSON.parse(req.body.toString('utf8')); } catch { return res.sendStatus(400); }

  for (const event of readWebhook(payload)) {
    // Which shop does this belong to? Every shop has its own phone_number_id.
    const shop = await q1(`select * from shops where phone_number_id = $1`, [event.numberId]);
    if (!shop) continue;
    if (!isFromMeta(req.body, req.get('X-Hub-Signature-256'), decrypt(shop.app_secret_enc))) return res.sendStatus(401);

    if (event.type === 'message') await onCustomerMessage(shop, event);
    else if (event.type === 'echo') await onOwnerPhoneMessage(shop, event);
    else if (event.type === 'status') await onStatus(event);
  }
  // Answer Meta quickly. The AI's reply is worked out afterwards (see answerSoon in bot.js).
  // If saving failed above, Meta gets an error instead and sends the message again later.
  res.sendStatus(200);
});
