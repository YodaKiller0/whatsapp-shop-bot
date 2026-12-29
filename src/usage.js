// The meter: how much each shop really used in a month, and what that means in rupees.
import { q, q1 } from './db.js';
import { config } from './config.js';
import { getRates, aiCostUsd, monthlyPrice } from './pricing.js';

const TZ = config.timezone;
/** "2026-12" for today, in Sri Lankan time. */
export const thisMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).format(new Date());
export const validMonth = (m) => (/^20\d\d-(0[1-9]|1[0-2])$/.test(m || '') ? m : thisMonth());
// SQL: "is this row inside month $n?" in Sri Lankan time
const inMonth = (n, col = 'created_at') => `${col} >= (($${n} || '-01')::timestamp at time zone '${TZ}')
  and ${col} < ((($${n} || '-01')::timestamp + interval '1 month') at time zone '${TZ}')`;

export async function recordAi(shop, chat, model, usage) {
  const cost = aiCostUsd(usage, await getRates());
  await q(
    `insert into ai_usage (shop_id, chat_id, channel, model, input_tokens, output_tokens, cache_read, cache_write, cost_usd)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [shop.id, chat.id, chat.channel, model, usage.input_tokens || 0, usage.output_tokens || 0,
      usage.cache_read_input_tokens || 0, usage.cache_creation_input_tokens || 0, cost],
  );
  return cost;
}

/** Voice messages are paid per second, not per token, but they go on the same meter. */
export async function recordVoice(shop, chat, model, seconds) {
  const cost = (seconds / 3600) * (await getRates()).voice_hour;
  await q(
    `insert into ai_usage (shop_id, chat_id, channel, model, input_tokens, output_tokens, cache_read, cache_write, cost_usd) values ($1,$2,$3,$4,0,0,0,0,$5)`,
    [shop.id, chat.id, chat.channel, model, cost],
  );
  return cost;
}

/** Messages we sent through WhatsApp's API this month. This is what Meta counts, so it's what we count. */
export async function messagesSent(shopId, month = thisMonth()) {
  const row = await q1(
    `select count(*)::int as n from messages m
     where shop_id = $1 and sender in ('bot','owner','alert') and coalesce(status,'') <> 'failed'
       and exists (select 1 from chats c where c.id = m.chat_id and c.channel = 'whatsapp')
       and ${inMonth(2)}`,
    [shopId, month],
  );
  return row.n;
}

/** Messages sent on each day of a month, for the chart. Days that haven't come yet are null. */
export async function messagesPerDay(shopId, month) {
  const rows = await q(
    `select to_char(created_at at time zone '${TZ}', 'YYYY-MM-DD') as day, count(*)::int as n from messages m
     where shop_id = $1 and sender in ('bot','owner','alert') and coalesce(status,'') <> 'failed'
       and exists (select 1 from chats c where c.id = m.chat_id and c.channel = 'whatsapp') and ${inMonth(2)}
     group by 1`,
    [shopId, month],
  );
  const counts = new Map(rows.map((r) => [r.day, r.n]));
  const today = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
  const [y, m] = month.split('-').map(Number);
  return Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => {
    const day = `${month}-${String(i + 1).padStart(2, '0')}`;
    return { day, n: day > today ? null : counts.get(day) || 0 };
  });
}

/** Everything about one shop's month: usage, real cost, the bill, and the price it should be. */
export async function monthReport(shop, month = thisMonth()) {
  const rates = await getRates();
  const messages = await messagesSent(shop.id, month);
  const paidByMeta = await q1(
    `select count(*) filter (where billing = 'paid')::int as paid, count(billing)::int as known
     from messages where shop_id = $1 and ${inMonth(2)}`,
    [shop.id, month],
  );
  const ai = await q1(
    `select count(*)::int as calls, coalesce(sum(input_tokens + cache_read + cache_write),0)::int as tokens_in,
            coalesce(sum(output_tokens),0)::int as tokens_out, coalesce(sum(cost_usd),0)::float8 as usd
     from ai_usage where shop_id = $1 and channel = 'whatsapp' and ${inMonth(2)}`,
    [shop.id, month],
  );
  const people = await q1(
    `select count(distinct m.chat_id)::int as n from messages m join chats c on c.id = m.chat_id
     where m.shop_id = $1 and c.channel = 'whatsapp' and m.sender = 'customer'
       and ${inMonth(2, 'm.created_at')}`,
    [shop.id, month],
  );
  const shops = (await q1(`select count(*)::int as n from shops where active and monthly_price > 0`)).n;

  const use = { ai_usd: ai.usd, messages, support_hours: shop.support_hours, meta_paid_by: shop.meta_paid_by };
  const cost = monthlyPrice(use, rates, shops); // real cost: the server split between the shops you have today
  if (!shop.monthly_price || !shop.active) { cost.running -= cost.server; cost.server = 0; } // demo shops don't carry the server

  const extraMessages = Math.max(0, messages - shop.message_limit);
  const extraCharge = shop.over_limit === 'charge' ? Math.round(extraMessages * shop.extra_price) : 0;
  const bill = shop.monthly_price + extraCharge;

  // For the month we're in, stretch the usage so far to a full month before suggesting a price.
  let suggestion = null;
  const days = await daysCounted(shop, month);
  if (days.counted >= 7 && messages > 0) {
    const f = days.inMonth / days.counted;
    const full = { ...use, ai_usd: ai.usd * f, messages: Math.round(messages * f) };
    const p = monthlyPrice(full, rates);
    suggestion = { ...p, messages: full.messages, from_days: Math.floor(days.counted) };
  }

  return {
    month, messages, people: people.n, limit: shop.message_limit,
    paid_by_meta: paidByMeta.paid, meta_reports: paidByMeta.known,
    ai_calls: ai.calls, tokens_in: ai.tokens_in, tokens_out: ai.tokens_out,
    cost: { ai: cost.ai, whatsapp: cost.whatsapp, server: cost.server, running: cost.running, my_time: cost.my_time },
    monthly_price: shop.monthly_price, extra_messages: extraMessages, extra_price: shop.extra_price,
    days: await messagesPerDay(shop.id, month), extra_charge: extraCharge, bill, you_keep: bill - cost.running, suggestion,
  };
}

async function daysCounted(shop, month) {
  const row = await q1(
    `select extract(epoch from (least(now(), stop) - greatest(start, first))) / 86400 as counted,
            extract(epoch from (stop - start)) / 86400 as in_month
     from (select ($2 || '-01')::timestamp at time zone '${TZ}' as start,
                  (($2 || '-01')::timestamp + interval '1 month') at time zone '${TZ}' as stop,
                  (select min(m.created_at) from messages m join chats c on c.id = m.chat_id
                    where m.shop_id = $1 and c.channel = 'whatsapp') as first) t`,
    [shop.id, month],
  );
  return { counted: Number(row.counted || 0), inMonth: Number(row.in_month) };
}
