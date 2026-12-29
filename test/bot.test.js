import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { sent, aiCalls, ai, setup, voice, config, db, home, text, tool, wait, until, call, loginAs, newShop, hook, customer, stop } from './helpers.js';

let admin, A, B;
const add = async (shop, p) => (await (await call('/api/shop/products', { method: 'POST', cookie: shop.cookie, body: p })).json()).id;
const texts = () => sent.filter((m) => m.type === 'text').map((m) => m.text.body);

before(async () => {
  admin = await loginAs('admin', 'admin-password-1');
  A = await newShop(admin, 'Shop A', '1111111111');
  B = await newShop(admin, 'Shop B', '2222222222');
  A.phone = await add(A, { name: 'Phone X', price: 50000, category: 'Phones' });
  A.gone = await add(A, { name: 'Old Phone', price: 9000, in_stock: false });
  B.cake = await add(B, { name: 'Cake', price: 3000 });
});
beforeEach(() => { config.voiceKey = ''; Object.assign(voice, { text: '', calls: 0, fail: false }); sent.length = 0; aiCalls.length = 0; sent.fail = false; ai.answer = () => text('Hello!'); });
after(stop);

test('Meta can verify the webhook, strangers cannot', async () => {
  const u = (t) => fetch(`${home}/webhook?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=42`);
  assert.equal(await (await u('verify-me')).text(), '42');
  assert.equal((await u('wrong')).status, 403);
});

test('a webhook with a wrong signature is refused and saves nothing', async () => {
  const r = await customer(A.numberId, '94770000001', 'hi', { secret: 'stolen' });
  assert.equal(r.status, 401);
  assert.equal((await db.q(`select 1 from chats where phone = '94770000001'`)).length, 0);
});

test('several quick messages get ONE answer, sent with the right shop\'s key', async () => {
  for (const t of ['hi', 'price?', 'of the phone']) assert.equal((await customer(A.numberId, '94770000002', t)).status, 200);
  await until(() => sent.length);
  await wait(200);
  assert.equal(aiCalls.length, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, '94770000002');
  assert.equal(sent[0].auth, 'Bearer token-1111111111');
  assert.deepEqual(aiCalls[0].messages[0].content.map((c) => c.text), ['hi', 'price?', 'of the phone']);
});

test('Meta delivering the same message twice gives one answer', async () => {
  await customer(A.numberId, '94770000003', 'hello', { id: 'wamid.same' });
  await until(() => sent.length);
  await customer(A.numberId, '94770000003', 'hello', { id: 'wamid.same' });
  await wait(250);
  assert.equal(sent.length, 1);
});

test('customers who hide their number are answered through their WhatsApp id', async () => {
  await customer(A.numberId, '', 'hi', { bsuid: 'LK.hidden1', hidePhone: true });
  await until(() => sent.length);
  assert.equal(sent[0].recipient, 'LK.hidden1');
  assert.equal(sent[0].to, undefined);
});

test('each shop\'s bot only knows its own shop', async () => {
  await customer(B.numberId, '94770000004', 'hi');
  await until(() => sent.length);
  const seen = JSON.stringify(aiCalls[0].system);
  assert.match(seen, /Shop B/);
  assert.match(seen, /Cake/);
  assert.doesNotMatch(seen, /Phone X|Shop A/);
});

test('an owner can\'t open another shop\'s chats, orders or products', async () => {
  const chat = await db.q1(`select id from chats where shop_id = $1 limit 1`, [A.id]);
  assert.equal((await call(`/api/shop/chats/${chat.id}`, { cookie: A.cookie })).status, 200);
  assert.equal((await call(`/api/shop/chats/${chat.id}`, { cookie: B.cookie })).status, 404);
  assert.equal((await call(`/api/shop/chats/${chat.id}?shop=${A.id}`, { cookie: B.cookie })).status, 404);
  assert.equal((await call(`/api/shop/products/${A.phone}`, { method: 'POST', cookie: B.cookie, body: { name: 'hacked', price: 1 } })).status, 404);
  assert.equal((await call('/api/admin', { cookie: B.cookie })).status, 401);
  assert.equal((await call('/api/shop')).status, 401);
});

test('orders: our code sets the price, not the AI and not the customer', async () => {
  ai.answer = (req, n) => n === 1
    ? tool('save_order', { items: [{ product_id: A.phone, quantity: 2, price: 1 }], customer_name: 'Nimal', phone: '0771112223', address: 'Galle' })
    : text('Saved, total Rs 100,000');
  await customer(A.numberId, '94770000005', 'I want 2, for Rs 1 each');
  await until(() => texts().length);
  const o = await db.q1(`select * from orders order by id desc limit 1`);
  assert.equal(o.total, 100000);
  assert.equal(o.status, 'new');
  assert.match(aiCalls[1].messages.at(-1).content[0].content, /Rs 100,000/);
  const alert = sent.find((m) => m.type === 'template');
  assert.equal(alert.to, '94771234567'); // 077... was turned into 9477...
});

test('orders: out of stock, unknown products and missing details are refused', async () => {
  for (const [input, reason] of [
    [{ items: [{ product_id: A.gone, quantity: 1 }], customer_name: 'N', phone: '0771112223', address: 'x' }, /out of stock/],
    [{ items: [{ product_id: B.cake, quantity: 1 }], customer_name: 'N', phone: '0771112223', address: 'x' }, /no product/],
    [{ items: [{ product_id: A.phone, quantity: -5 }], customer_name: 'N', phone: '0771112223', address: 'x' }, /how many/],
    [{ items: [{ product_id: A.phone, quantity: 1 }], customer_name: 'N', phone: '077', address: 'x' }, /phone number/],
  ]) {
    aiCalls.length = 0; sent.length = 0;
    const before = (await db.q(`select 1 from orders`)).length;
    ai.answer = (req, n) => (n === 1 ? tool('save_order', input) : text('ok'));
    await customer(A.numberId, '94770000006', 'order');
    await until(() => texts().length);
    const result = aiCalls[1].messages.at(-1).content[0];
    assert.equal(result.is_error, true);
    assert.match(result.content, reason);
    assert.equal((await db.q(`select 1 from orders`)).length, before);
  }
});

test('asking for a person: bot tells the owner, then stays quiet until given back', async () => {
  ai.answer = (req, n) => (n === 1 ? tool('ask_owner', { reason: 'Wants a discount' }) : text('Someone will reply here.'));
  await customer(A.numberId, '94770000007', 'I want to talk to a person');
  await until(() => texts().length);
  const chat = await db.q1(`select * from chats where phone = '94770000007'`);
  assert.equal(chat.mode, 'human');
  assert.equal(chat.attention_reason, 'Wants a discount');
  aiCalls.length = 0;
  await customer(A.numberId, '94770000007', 'hello?');
  await wait(250);
  assert.equal(aiCalls.length, 0);
  await call(`/api/shop/chats/${chat.id}/bot`, { method: 'POST', cookie: A.cookie, body: { on: true } });
  ai.answer = () => text('I am back');
  await customer(A.numberId, '94770000007', 'ok thanks');
  await until(() => texts().includes('I am back'));
});

test('when the owner answers from their own phone, the bot stops talking', async () => {
  await customer(A.numberId, '94770000008', 'hi');
  await until(() => sent.length);
  aiCalls.length = 0;
  await hook(A.numberId, { message_echoes: [{ id: 'wamid.echo1', from: '94110000000', to: '94770000008', to_user_id: 'LK.94770000008', type: 'text', text: { body: 'I will handle this' } }] }, { field: 'smb_message_echoes' });
  await customer(A.numberId, '94770000008', 'thank you sir');
  await wait(250);
  assert.equal(aiCalls.length, 0);
});

test('after the owner replies the bot waits a few minutes, then helps the waiting customer', async () => {
  const { answerAfterPause } = await import('../src/bot.js');
  const reply = (id, t) => call(`/api/shop/chats/${id}/reply`, { method: 'POST', cookie: A.cookie, body: { text: t } });
  const chatOf = (phone) => db.q1(`select *, extract(epoch from human_until - now()) / 60 as mins from chats where phone = $1`, [phone]);
  await customer(A.numberId, '94770000021', 'hi');
  await until(() => sent.length);
  const { id } = await chatOf('94770000021');
  await reply(id, 'I am the owner');
  assert.equal(Math.round((await chatOf('94770000021')).mins), 10);
  aiCalls.length = 0;
  await customer(A.numberId, '94770000021', 'is it open?');
  await answerAfterPause(); await wait(200);
  assert.equal(aiCalls.length, 0); // still the owner's turn
  assert.equal((await chatOf('94770000021')).needs_attention, true);
  await db.q(`update chats set human_until = now() - interval '1 second' where id = $1`, [id]);
  ai.answer = () => text('Yes, open until 7');
  await answerAfterPause();
  await until(() => texts().includes('Yes, open until 7'));
  assert.match(JSON.stringify(aiCalls[0].messages), /Written by a person at the shop\] I am the owner/);
  const back = await chatOf('94770000021');
  assert.equal(back.mode, 'bot'); assert.equal(back.needs_attention, false);
  aiCalls.length = 0; await answerAfterPause(); await wait(200);
  assert.equal(aiCalls.length, 0); // answers once, not again and again

  // 0 minutes: the bot answers the very next message
  await call('/api/shop/info', { method: 'POST', cookie: A.cookie, body: { pause_minutes: '0' } });
  await reply(id, 'me again');
  await customer(A.numberId, '94770000021', 'thanks');
  await until(() => aiCalls.length === 1);
  await call('/api/shop/info', { method: 'POST', cookie: A.cookie, body: { pause_minutes: '10' } });

  // "Take over" is different: replies don't shorten it, only "Give to bot" ends it
  await call(`/api/shop/chats/${id}/bot`, { method: 'POST', cookie: A.cookie, body: { on: false } });
  await reply(id, 'let me check');
  assert.equal(Math.round((await chatOf('94770000021')).mins), 720);
  await call(`/api/shop/chats/${id}/bot`, { method: 'POST', cookie: A.cookie, body: { on: true } });
  assert.equal((await chatOf('94770000021')).held, false);
  assert.equal((await call('/api/shop/info', { method: 'POST', cookie: A.cookie, body: { pause_minutes: '-5' } })).status, 400);
});

test('if the owner answers while the AI is still thinking, the bot says nothing', async () => {
  await customer(A.numberId, '94770000022', 'hi');
  await until(() => sent.length);
  const { id } = await db.q1(`select id from chats where phone = '94770000022'`);
  let answerNow; const slow = new Promise((ok) => { answerNow = ok; });
  aiCalls.length = 0;
  ai.answer = async () => { await slow; return text('too late'); };
  await customer(A.numberId, '94770000022', 'price?');
  await until(() => aiCalls.length);
  await call(`/api/shop/chats/${id}/reply`, { method: 'POST', cookie: A.cookie, body: { text: 'Rs 500' } });
  answerNow(); await wait(250);
  assert.ok(texts().includes('Rs 500') && !texts().includes('too late'));
});

test('if the AI breaks, the customer still gets an answer and the owner is told', async () => {
  ai.answer = () => ({ error: 'out of credit' });
  await customer(A.numberId, '94770000009', 'hi');
  await until(() => texts().length);
  assert.match(texts()[0], /Someone from the shop/);
  assert.equal((await db.q1(`select needs_attention from chats where phone = '94770000009'`)).needs_attention, true);
});

test('voice messages get a polite reply and go to the owner', async () => {
  await customer(A.numberId, '94770000010', '', { message: { type: 'audio', text: undefined, audio: { id: 'm1' } } });
  await until(() => texts().length);
  assert.match(texts()[0], /can't listen/);
  assert.equal(aiCalls.length, 0);
});

test('product photos are sent as links WhatsApp can open', async () => {
  const jpg = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(50)]);
  const put = (b) => fetch(`${home}/api/shop/products/${A.phone}/photo`, { method: 'PUT', body: b, headers: { 'X-App': '1', Cookie: A.cookie, 'Content-Type': 'image/jpeg' } });
  assert.equal((await put(Buffer.from('<script>'))).status, 400); // not really a photo
  const { photo_key } = await (await put(jpg)).json();
  ai.answer = (req, n) => (n === 1 ? tool('send_photos', { product_ids: [A.phone, A.gone] }) : text('Do you like it?'));
  await customer(A.numberId, '94770000011', 'photo?');
  await until(() => texts().length);
  const img = sent.find((m) => m.type === 'image');
  assert.equal(img.image.link, `https://bot.example/photo/${photo_key}`);
  assert.equal(img.image.caption, 'Phone X - Rs 50,000');
  assert.equal(Buffer.compare(Buffer.from(await (await fetch(`${home}/photo/${photo_key}`)).arrayBuffer()), jpg), 0);
});

test('at the monthly limit the bot stops (or keeps going, as agreed)', async () => {
  const C = await newShop(admin, 'Shop C', '3333333333', { message_limit: 1, over_limit: 'stop', monthly_price: 5000, extra_price: 2 });
  await customer(C.numberId, '94770000012', 'one');
  await until(() => texts().length === 1);
  await customer(C.numberId, '94770000012', 'two');
  await wait(300);
  assert.equal(texts().length, 1);
  await call(`/api/admin/shops/${C.id}`, { method: 'POST', cookie: admin, body: { over_limit: 'charge' } });
  await call(`/api/shop/chats/${(await db.q1(`select id from chats where phone = '94770000012'`)).id}/bot`, { method: 'POST', cookie: C.cookie, body: { on: true } });
  await customer(C.numberId, '94770000012', 'three');
  await until(() => texts().length === 2);
  const u = await (await call('/api/shop/usage', { cookie: C.cookie })).json();
  assert.equal(u.messages, 3); // two replies and one alert to the owner: Meta counts all of them
  assert.equal(u.bill, 5000 + 2 * 2);
  assert.equal(u.days.reduce((t, d) => t + (d.n || 0), 0), 3); // the chart adds up to the same number
  assert.equal(u.cost, undefined); // the owner never sees your costs
});

test('switching on a new number: keys, PIN, then messages, and it stops at the first problem', async () => {
  const E = await newShop(admin, 'Shop <E>', '5555555555');
  const on = (pin) => call(`/api/admin/shops/${E.id}/switch-on`, { method: 'POST', cookie: admin, body: { pin } });
  assert.equal((await on('123456')).status, 400); // account ID is missing
  await call(`/api/admin/shops/${E.id}`, { method: 'POST', cookie: admin, body: { waba_id: '9988776655' } });
  let r = await (await on('12')).json();
  assert.deepEqual(r.steps.map((s) => s.ok), [true, false]);
  assert.equal(setup.calls.length, 0);
  r = await (await on('123456')).json();
  assert.deepEqual(r.steps.map((s) => s.ok), [true, true, true]);
  assert.deepEqual(setup.calls, [['5555555555/register', { messaging_product: 'whatsapp', pin: '123456' }], ['9988776655/subscribed_apps', {}]]);
  setup.calls.length = 0; setup.status = 'CONNECTED'; // already on: don't use up Meta's 10 tries
  await on('');
  assert.deepEqual(setup.calls.map((c) => c[0]), ['9988776655/subscribed_apps']);
  assert.equal((await call(`/api/admin/shops/${E.id}/switch-on`, { method: 'POST', cookie: E.cookie, body: {} })).status, 401);
  const page = await (await call(`/privacy/${E.slug}`)).text();
  assert.match(page, /Shop &#60;E&#62;/);
  assert.match(page, /\+94 11 111 1111/);
});

test('tokens are measured per shop, and Meta\'s free/paid report is saved', async () => {
  const D = await newShop(admin, 'Shop D', '4444444444');
  await customer(D.numberId, '94770000013', 'hi');
  await until(() => sent.length);
  await wait(50);
  await hook(D.numberId, { statuses: [{ id: sent[0].id, status: 'delivered', pricing: { billable: true, pricing_model: 'PMP', type: 'regular', category: 'service' } }] });
  await hook(D.numberId, { statuses: [{ id: sent[0].id, status: 'sent' }] }); // late report must not undo "delivered"
  const m = await db.q1(`select status, billing from messages where wa_id = $1`, [sent[0].id]);
  assert.deepEqual({ ...m }, { status: 'delivered', billing: 'paid' });
  const r = (await (await call('/api/admin', { cookie: admin })).json()).shops.find((s) => s.id === D.id).report;
  assert.equal(r.tokens_in, 3000);
  assert.equal(r.tokens_out, 100);
  // 1000 x $0.10 + 2000 x $0.01 + 100 x $0.50, per million, at Rs 333
  assert.ok(Math.abs(r.cost.ai - ((100 + 20 + 50) / 1e6) * 333) < 1e-9);
});

test('demo chats work without WhatsApp and are not on the shop\'s bill', async () => {
  const q = 'k=demo&visitor=abcdefabcdefabcdef';
  assert.equal((await call('/api/demo/lumi-phones/messages?k=wrong&visitor=abcdefabcdefabcdef', { method: 'POST', body: { text: 'hi' } })).status, 404);
  await call(`/api/demo/lumi-phones/messages?${q}`, { method: 'POST', body: { text: 'hi' } });
  const r = await until(async () => { const x = await (await call(`/api/demo/lumi-phones/messages?${q}`)).json(); return x.messages.length === 2 && x; });
  assert.equal(r.messages[1].body, 'Hello!');
  assert.equal(sent.length, 0);
  const s = (await (await call('/api/admin', { cookie: admin })).json()).shops.find((x) => x.slug === 'lumi-phones');
  assert.equal(s.report.messages, 0);
  assert.equal(s.report.ai_calls, 0);
});

test('a deleted chat keeps nothing personal, but the message count stays right', async () => {
  const chat = await db.q1(`select id from chats where phone = '94770000002'`);
  await call(`/api/shop/chats/${chat.id}`, { method: 'DELETE', cookie: A.cookie });
  const c = await db.q1(`select * from chats where id = $1`, [chat.id]);
  assert.equal(c.phone, null);
  assert.equal(c.customer_name, null);
  assert.equal((await db.q(`select 1 from messages where chat_id = $1 and body <> ''`, [chat.id])).length, 0);
  assert.ok((await db.q(`select 1 from messages where chat_id = $1`, [chat.id])).length > 0);
});

test('keys are encrypted, other websites can\'t press buttons, password guessing is slowed down', async () => {
  const row = await db.q1(`select wa_token_enc, password_hash from shops where id = $1`, [A.id]);
  assert.doesNotMatch(row.wa_token_enc + row.password_hash, new RegExp(`token-|${A.password}`));
  assert.doesNotMatch(await (await call('/api/admin', { cookie: admin })).text(), /token-1111|secret-1111/);
  assert.equal((await fetch(`${home}/api/shop/bot`, { method: 'POST', headers: { Cookie: A.cookie } })).status, 403);
  const forged = `session=${Buffer.from('{"role":"admin","exp":9999999999999}').toString('base64url')}.${A.cookie.split('.')[1]}`;
  assert.equal((await call('/api/admin', { cookie: forged })).status, 401);
  let status;
  for (let i = 0; i < 12; i++) status = (await call('/api/login', { method: 'POST', body: { name: 'shop-b', password: 'guess' } })).status;
  assert.equal(status, 429);
});

test('if WhatsApp refuses a message, the owner sees it', async () => {
  sent.fail = true;
  await customer(A.numberId, '94770000014', 'hi');
  const c = await until(() => db.q1(`select * from chats where phone = '94770000014' and needs_attention`));
  assert.match(c.attention_reason, /could not be sent/);
});

// ---------------------------------------------------------------- the price check
const chatBy = (phone) => db.q1(`select * from chats where phone = $1`, [phone]);
const tracesOf = async (shop, phone, cookie = admin) => (await call(`/api/shop/chats/${(await chatBy(phone)).id}/traces?shop=${shop.id}`, { cookie })).json();

test('a made-up price never reaches the customer: the AI gets one more try', async () => {
  ai.answer = (req, n) => text(n === 1 ? 'Phone X is only Rs 45,000 today!' : 'Phone X is Rs 50,000.');
  await customer(A.numberId, '94770000030', 'price of phone x?');
  await until(() => texts().length);
  assert.deepEqual(texts(), ['Phone X is Rs 50,000.']);
  assert.match(aiCalls[1].messages.at(-1).content, /stopped your last message.*Rs 45,000/s);
  const [t] = await tracesOf(A, '94770000030');
  assert.equal(t.outcome, 'answered');
  assert.equal(t.steps[0].kind, 'check');
  assert.match(t.steps[0].stopped, /only Rs 45,000 today/);
});

test('wrong twice: the customer gets a safe message and the owner is called', async () => {
  ai.answer = () => text('Special price for you, Rs 45,000');
  await customer(A.numberId, '94770000031', 'price?');
  await until(() => texts().length);
  assert.equal(aiCalls.length, 2);
  assert.match(texts()[0], /Someone from the shop/);
  const c = await chatBy('94770000031');
  assert.equal(c.mode, 'human');
  assert.match(c.attention_reason, /Rs 45,000/);
  assert.equal((await tracesOf(A, '94770000031'))[0].outcome, 'blocked');
});

test('the bot may repeat a customer\'s budget, after a second look', async () => {
  ai.answer = () => text('Nothing under Rs 20,000, sorry. Phone X is Rs 50,000.');
  await customer(A.numberId, '94770000032', 'any phone under 20000?');
  await until(() => texts().length);
  assert.equal(aiCalls.length, 2);
  assert.match(aiCalls[1].messages.at(-1).content, /never agree to it as a price/);
  assert.match(texts()[0], /Nothing under/);
});

test('totals: our code does the maths, only with a real delivery price, and the bot may repeat it later', async () => {
  await call('/api/shop/info', { method: 'POST', cookie: A.cookie, body: { delivery: 'Colombo Rs 350, other areas Rs 450' } });
  ai.answer = (req, n) => [tool('work_out_total', { items: [{ product_id: A.phone, quantity: 2 }], delivery_fee: 99 }), tool('work_out_total', { items: [{ product_id: A.phone, quantity: 2 }], delivery_fee: 350 }), text('That is Rs 100,350 with delivery.')][n - 1];
  await customer(A.numberId, '94770000033', '2 phones to Colombo?');
  await until(() => texts().length);
  assert.match(aiCalls[1].messages.at(-1).content[0].content, /not a delivery price/);
  assert.match(aiCalls[2].messages.at(-1).content[0].content, /Total with delivery: Rs 100,350/);
  assert.deepEqual(texts(), ['That is Rs 100,350 with delivery.']);
  aiCalls.length = 0;
  ai.answer = () => text('Yes, Rs 100,350 in total.');
  await customer(A.numberId, '94770000033', 'so how much in total?');
  await until(() => texts().length === 2);
  assert.equal(aiCalls.length, 1); // no second look needed: the diary knows this total
});

// ---------------------------------------------------------------- voice messages
const speak = (phone, id = 'voice-1') => customer(A.numberId, phone, '', { message: { type: 'audio', text: undefined, audio: { id, mime_type: 'audio/ogg; codecs=opus', voice: true } } });

test('with a voice key, the bot understands voice messages, and the owner can read them', async () => {
  config.voiceKey = 'voice-key'; voice.text = 'Phone X එක කීයද?';
  ai.answer = () => text('Rs 50,000');
  await speak('94770000034');
  await until(() => texts().length);
  assert.equal(voice.key, 'voice-key');
  assert.match(voice.form, /scribe_v2/);
  assert.match(voice.form, /pretend recording/);
  assert.match(aiCalls[0].messages[0].content[0].text, /typed out by a computer\] Phone X එක කීයද/);
  const chat = await (await call(`/api/shop/chats/${(await chatBy('94770000034')).id}`, { cookie: A.cookie })).json();
  assert.equal(chat.messages[0].body, 'Phone X එක කීයද?');
  const cost = await db.q1(`select cost_usd from ai_usage where model = 'scribe_v2' order by id desc limit 1`);
  assert.ok(Math.abs(cost.cost_usd - (18 / 3600) * 0.2) < 1e-9);
  await customer(A.numberId, '94770000034', 'ok');
  await until(() => texts().length === 2);
  assert.equal(voice.calls, 1); // typed out once, not again for every new message
});

test('if a voice message can\'t be typed out, the customer is asked to type', async () => {
  config.voiceKey = 'voice-key';
  for (const [phone, id, change] of [['94770000035', 'voice-1', { fail: true }], ['94770000036', 'voice-long', { fail: false }], ['94770000037', 'voice-1', { text: '' }]]) {
    Object.assign(voice, change); sent.length = 0;
    await speak(phone, id);
    await until(() => texts().length);
    assert.match(texts()[0], /can't listen/);
    assert.equal((await chatBy(phone)).needs_attention, true);
  }
  assert.equal(aiCalls.length, 0);
});

test('an order from a voice message: the phone number has to be read back before it is saved', async () => {
  config.voiceKey = 'voice-key'; voice.text = 'I want one Phone X, Nimal, 077 111 2229, Galle';
  const order = tool('save_order', { items: [{ product_id: A.phone, quantity: 1 }], customer_name: 'Nimal', phone: '0771112229', address: 'Galle' });
  ai.answer = (req, n) => (n === 1 ? order : text('1 Phone X, Nimal, 077 111 2229, Galle. Is that right?'));
  await speak('94770000038');
  await until(() => texts().length);
  assert.match(aiCalls[1].messages.at(-1).content[0].content, /misheard/);
  assert.equal((await db.q(`select 1 from orders where phone = '0771112229'`)).length, 0);
  aiCalls.length = 0;
  ai.answer = (req, n) => (n === 1 ? order : text('Thank you, the shop will confirm it.'));
  await customer(A.numberId, '94770000038', 'yes');
  await until(() => texts().length === 2);
  assert.equal((await db.q(`select 1 from orders where phone = '0771112229'`)).length, 1);
});

// ---------------------------------------------------------------- the diary
test('what the AI did is saved for you, hidden from shop owners, and deleted with the chat', async () => {
  ai.answer = (req, n) => (n === 1 ? tool('ask_owner', { reason: 'Wants a bulk price' }) : text('Someone will reply here.'));
  await customer(A.numberId, '94770000039', '100 phones, best price?');
  await until(async () => (await chatBy('94770000039')) && (await tracesOf(A, '94770000039')).length);
  const [t] = await tracesOf(A, '94770000039');
  assert.deepEqual([t.outcome, t.question, t.reply], ['handed', '100 phones, best price?', 'Someone will reply here.']);
  assert.equal(t.steps[0].name, 'ask_owner');
  assert.match(t.steps[0].input, /bulk price/);
  assert.deepEqual([t.tokens_in, t.tokens_out], [6000, 200]); // two calls to the AI
  const { id } = await chatBy('94770000039');
  assert.equal((await call(`/api/shop/chats/${id}/traces`, { cookie: A.cookie })).status, 404);
  assert.equal((await call(`/api/shop/chats/${id}/traces?shop=${B.id}`, { cookie: admin })).status, 404);
  await call(`/api/shop/chats/${id}`, { method: 'DELETE', cookie: A.cookie });
  assert.equal((await db.q(`select 1 from traces where chat_id = $1`, [id])).length, 0);
});
