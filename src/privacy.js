// A plain privacy page for each shop. Meta wants this address before the shop's app can go live,
// and customers have a right to know. If you change what the bot stores, change this text too.
import { config } from './config.js';
import { q1 } from './db.js';
import { canHear } from './voice.js';

const safe = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function privacyPage(req, res) {
  const shop = await q1(`select name, display_phone from shops where slug = $1`, [req.params.slug]);
  if (!shop) return res.sendStatus(404);
  const name = safe(shop.name), contact = shop.display_phone ? `on WhatsApp at ${safe(shop.display_phone)}` : 'in the shop';
  res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Privacy - ${name}</title><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/style.css"><script src="/theme.js"></script></head>
<body><main class="page narrow" style="padding-top:48px"><h1>Privacy at ${name}</h1>
<p>When you message ${name} on WhatsApp, an AI assistant may answer you. A person at the shop can read the chat and reply too.</p>
<section class="card stack"><h2>What we keep</h2><p>Your WhatsApp name and number, the messages in your chat, notes on how the assistant worked out its answers, and, if you order, your name, phone number, address and what you ordered.</p>
<h2>What we use it for</h2><p>Only to answer your questions and handle your orders.</p>
<h2>Who else handles it</h2><p>WhatsApp (Meta) delivers the messages. Anthropic's AI reads them to write the replies. ${canHear() ? 'ElevenLabs turns voice messages into text; we keep the text, not the recording. ' : ''}${safe(config.brand)} runs the system for the shop on rented servers.</p>
<h2>How long we keep it</h2><p>Chats are deleted ${config.retentionDays} days after the last message. The shop keeps orders for longer, for its own records.</p>
<h2>Your choice</h2><p>To see, correct or delete what we have about you, or to talk to a person instead of the assistant, tell us ${contact}.</p></section></main></body></html>`);
}
