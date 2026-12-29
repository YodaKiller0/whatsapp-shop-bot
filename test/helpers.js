// Pretend versions of WhatsApp, the AI and the voice service, so the tests cost nothing and need no keys.
import http from 'node:http';
import crypto from 'node:crypto';

export const sent = [];     // what the bot sent to "WhatsApp"
export const aiCalls = [];  // what the bot asked the "AI"
export const ai = { answer: null };
export const voice = { text: '', calls: 0 }; // what the "voice service" hears
export const setup = { calls: [], status: 'PENDING' }; // for connecting a new number
let n = 0;

const fake = http.createServer(async (req, res) => {
  if (req.url === '/file/voice') { res.setHeader('Content-Type', 'audio/ogg'); return res.end('pretend recording'); }
  if (req.url.startsWith('/voice/')) {
    let form = ''; for await (const c of req) form += c;
    voice.calls++; voice.form = form; voice.key = req.headers['xi-api-key'];
    res.setHeader('Content-Type', 'application/json');
    if (voice.fail) { res.statusCode = 401; return res.end('{"detail":{"status":"invalid_api_key","message":"Invalid API key"}}'); }
    return res.end(JSON.stringify({ language_code: 'sin', text: voice.text, words: [{ text: 'x', start: 0, end: 18, type: 'word' }] }));
  }
  let body = '';
  for await (const c of req) body += c;
  const json = body ? JSON.parse(body) : null;
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/ai/')) {
    aiCalls.push(json);
    const r = await ai.answer(json, aiCalls.length);
    if (r.error) { res.statusCode = 400; return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: r.error } })); }
    return res.end(JSON.stringify({ id: `msg_${++n}`, type: 'message', role: 'assistant', model: json.model, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 }, stop_reason: r.content.some((c) => c.type === 'tool_use') ? 'tool_use' : 'end_turn', ...r }));
  }
  if (req.url.startsWith('/graph/')) {
    const [path] = req.url.replace('/graph/', '').split('?');
    if (path.startsWith('voice-')) return res.end(JSON.stringify({ url: `http://localhost:${fake.address().port}/file/voice`, mime_type: 'audio/ogg; codecs=opus', file_size: path === 'voice-long' ? 9e6 : 17 }));
    if (req.method === 'GET') return res.end(JSON.stringify({ display_phone_number: '+94 11 111 1111', verified_name: 'Test Shop', status: setup.status }));
    if (path.endsWith('/register') || path.endsWith('/subscribed_apps')) { setup.calls.push([path, json]); return res.end('{"success":true}'); }
    if (json?.status === 'read') return res.end('{"success":true}');
    if (sent.fail) { res.statusCode = 401; return res.end('{"error":{"message":"Bad token"}}'); }
    const id = `wamid.out${++n}`;
    sent.push({ id, url: req.url, auth: req.headers.authorization, ...json });
    return res.end(JSON.stringify({ messages: [{ id }] }));
  }
  res.statusCode = 404; res.end('{}');
});
await new Promise((ok) => fake.listen(0, ok));
const base = `http://localhost:${fake.address().port}`;

Object.assign(process.env, {
  NODE_ENV: 'test', PGLITE_MEMORY: '1', PORT: '0', BATCH_WAIT_MS: '60', ANTHROPIC_API_KEY: 'test', ANTHROPIC_BASE_URL: `${base}/ai`, GRAPH_URL: `${base}/graph`, VOICE_URL: `${base}/voice`, ELEVENLABS_API_KEY: '',
  APP_SECRET: 'x'.repeat(40), ADMIN_PASSWORD: 'admin-password-1', VERIFY_TOKEN: 'verify-me', PUBLIC_URL: 'https://bot.example', OWNER_ALERT_TEMPLATE: 'owner_alert', DATABASE_URL: process.env.TEST_DATABASE_URL || '',
});

const { start } = await import('../src/server.js');
export const server = await start();
export const db = await import('../src/db.js');
export const { config } = await import('../src/config.js');
export const home = `http://localhost:${server.address().port}`;

export const text = (t) => ({ content: [{ type: 'text', text: t }] });
export const tool = (name, input) => ({ content: [{ type: 'tool_use', id: `tu_${++n}`, name, input }] });
export const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
export async function until(check, ms = 4000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(20)) { const v = await check(); if (v) return v; }
  throw new Error('Waited too long');
}

export function call(path, { method = 'GET', body, cookie, headers = {} } = {}) {
  return fetch(home + path, { method, redirect: 'manual', headers: { 'X-App': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
}
export async function loginAs(name, password) {
  const r = await call('/api/login', { method: 'POST', body: { name, password } });
  return r.ok ? r.headers.get('set-cookie').split(';')[0] : null;
}

/** Makes a connected shop and returns it with its login. */
export async function newShop(admin, name, numberId, extra = {}) {
  const s = await (await call('/api/admin/shops', { method: 'POST', cookie: admin, body: { name } })).json();
  const r = await call(`/api/admin/shops/${s.id}`, { method: 'POST', cookie: admin, body: { phone_number_id: numberId, wa_token: `token-${numberId}`, app_secret: `secret-${numberId}`, owner_phone: '0771234567', ...extra } });
  if (!r.ok) throw new Error(await r.text());
  return { ...s, numberId, cookie: await loginAs(s.slug, s.password) };
}

/** Sends a webhook the way Meta does, signed with the shop's app secret. */
export function hook(numberId, value, { secret = `secret-${numberId}`, field = 'messages' } = {}) {
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field, value: { messaging_product: 'whatsapp', metadata: { phone_number_id: numberId }, ...value } }] }] });
  return fetch(`${home}/webhook`, { method: 'POST', body: raw, headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex') } });
}
export function customer(numberId, phone, body, { id = `wamid.in${++n}`, bsuid = `LK.${phone}`, hidePhone = false, message = {} , ...o } = {}) {
  return hook(numberId, {
    contacts: [{ profile: { name: 'Kamal' }, user_id: bsuid, ...(hidePhone ? {} : { wa_id: phone }) }],
    messages: [{ id, from_user_id: bsuid, ...(hidePhone ? {} : { from: phone }), timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body }, ...message }],
  }, o);
}
export const stop = () => { server.close(); fake.close(); setTimeout(() => process.exit(process.exitCode || 0), 100).unref(); };
