// The bot's diary: for every answer, what the AI looked up, what it got back, and what our code stopped.
// When a customer gets a strange answer, this is where you see WHY. Only you (admin) can read it.
import { q } from './db.js';

const cut = (v, max) => { const t = typeof v === 'string' ? v : JSON.stringify(v ?? null); return t.length > max ? `${t.slice(0, max)}...` : t; };

export function startTrace() {
  const began = Date.now();
  return {
    steps: [], tokensIn: 0, tokensOut: 0, usd: 0, blocked: null,
    /** kind: 'voice' | 'tool' | 'check' */
    add(kind, step) { this.steps.push({ kind, at_ms: Date.now() - began, ...Object.fromEntries(Object.entries(step).map(([k, v]) => [k, typeof v === 'boolean' ? v : cut(v, 1500)])) }); },
    get ms() { return Date.now() - began; },
  };
}

/** outcome: answered, handed (to a person), blocked (by the price check), error, quiet (the owner was faster) */
export async function saveTrace(shop, chat, trace, { questionId, replyId = null, outcome, model }) {
  await q(
    `insert into traces (shop_id, chat_id, question_id, reply_id, outcome, model, steps, tokens_in, tokens_out, cost_usd, ms)
     values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11)`,
    [shop.id, chat.id, questionId, replyId, outcome, model, JSON.stringify(trace.steps), trace.tokensIn, trace.tokensOut, trace.usd, trace.ms],
  ).catch((e) => console.error('Could not save the trace:', e.message)); // the diary must never stop an answer
}

/** What our code told the AI earlier in this chat (totals and saved orders). The price check may trust these numbers. */
export async function earlierTotals(chatId) {
  const rows = await q(`select steps from traces where chat_id = $1 and created_at > now() - interval '2 days' order by id desc limit 30`, [chatId]);
  return rows.flatMap((r) => r.steps).filter((s) => s.kind === 'tool' && !s.failed && ['work_out_total', 'save_order'].includes(s.name)).map((s) => s.result).join('\n');
}
