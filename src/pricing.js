// THE PRICE FORMULA. The price calculator sheet uses exactly the same steps.
//
//   running cost = AI tokens + WhatsApp messages + a share of the server
//   my time      = support hours x hourly rate
//   price        = (running cost + safety buffer + my time) / (1 - profit margin)
//
// Why divide by (1 - margin) and not multiply by (1 + margin)?
// Because "30% margin" should mean: 30% of what the shop PAYS is yours to keep as profit.
import { q1, q } from './db.js';

export const DEFAULT_RATES = {
  usd_lkr: 333,          // rupees for one dollar (checked 21 Dec 2026)
  ai_input: 0.10,        // dollars per 1 million tokens, Claude Haiku 5.5
  ai_output: 0.50,
  ai_cache_read: 0.01,
  ai_cache_write: 0.125,
  voice_hour: 0.20,      // dollars per hour of voice messages, ElevenLabs Scribe (checked 28 Dec 2026)
  wa_free: 1000,         // free service messages per WhatsApp number per month
  wa_message: 0.0020,    // dollars per message after that, Sri Lanka
  server: 5,             // dollars per month for the whole server, shared by all shops
  server_shops: 5,       // plan for this many shops, so your first shop doesn't pay for the whole server
  hourly_rate: 1500,     // what one hour of your time costs, LKR
  buffer: 0.15,          // in case the dollar goes up or a month is busier than expected
  margin: 0.30,          // your profit, as a share of the price
  min_price: 5000,       // never go below this per month, LKR
  round_to: 500,
};

export async function getRates() {
  const row = await q1(`select value from settings where key = 'rates'`);
  return { ...DEFAULT_RATES, ...(row?.value || {}) };
}

export async function saveRates(changes) {
  const rates = await getRates();
  for (const key of Object.keys(DEFAULT_RATES)) {
    if (changes[key] === undefined) continue;
    const n = Number(changes[key]);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${key} must be a number, 0 or more`);
    if (key === 'margin' && n >= 0.9) throw new Error('margin must be below 0.9 (90%)');
    if (['round_to', 'usd_lkr', 'server_shops'].includes(key) && n === 0) throw new Error(`${key} can't be 0`);
    rates[key] = n;
  }
  await q(
    `insert into settings (key, value) values ('rates', $1::jsonb)
     on conflict (key) do update set value = excluded.value`,
    [JSON.stringify(rates)],
  );
  return rates;
}

/** Dollars for one AI call. "usage" is what the AI company reports back after every call. */
export function aiCostUsd(usage, r) {
  return (
    ((usage.input_tokens || 0) * r.ai_input +
      (usage.output_tokens || 0) * r.ai_output +
      (usage.cache_read_input_tokens || 0) * r.ai_cache_read +
      (usage.cache_creation_input_tokens || 0) * r.ai_cache_write) /
    1_000_000
  );
}

// The tiny nudge (1e-9) stops 7000.0000000001 from being rounded up to 7500.
const roundUp = (n, step) => Math.ceil(n / step - 1e-9) * step;

/**
 * What to charge one shop per month.
 * @param {object} use  { ai_usd, messages, support_hours, meta_paid_by }
 * @param {number} shops  how many shops share the server (normally the number you plan for)
 */
export function monthlyPrice(use, r, shops = r.server_shops) {
  const ai = use.ai_usd * r.usd_lkr;
  const shopPaysMeta = use.meta_paid_by === 'shop';
  const whatsapp = shopPaysMeta ? 0 : Math.max(0, use.messages - r.wa_free) * r.wa_message * r.usd_lkr;
  const server = (r.server * r.usd_lkr) / Math.max(1, shops);
  const running = ai + whatsapp + server;
  const myTime = use.support_hours * r.hourly_rate;
  const raw = (running * (1 + r.buffer) + myTime) / (1 - r.margin);
  const price = Math.max(r.min_price, roundUp(raw, r.round_to));

  // Price for each message above the limit. No free messages left by then, so count the full fee.
  const perMessage = (use.messages ? ai / use.messages : 0) + (shopPaysMeta ? 0 : r.wa_message * r.usd_lkr);
  const extra = roundUp((perMessage * (1 + r.buffer)) / (1 - r.margin), 0.5);

  return { ai, whatsapp, server, running, my_time: myTime, price, extra_price: extra, you_keep: price - running };
}
