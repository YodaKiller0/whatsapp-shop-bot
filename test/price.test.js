import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RATES as R, monthlyPrice, aiCostUsd } from '../src/pricing.js';
import { readProductList } from '../src/product-list.js';
import { toConversation, instructions } from '../src/ai.js';
import { searchProducts } from '../src/search.js';

test('price formula, checked by hand', () => {
  // 3,000 messages, $1.80 of AI, 1.5 hours, 3 shops on the server
  const p = monthlyPrice({ messages: 3000, ai_usd: 1.8, support_hours: 1.5, meta_paid_by: 'me' }, R, 3);
  assert.equal(p.ai.toFixed(2), '599.40');        // 1.8 x 333
  assert.equal(p.whatsapp.toFixed(2), '1332.00'); // 2,000 paid messages x 0.002 x 333
  assert.equal(p.server.toFixed(2), '555.00');    // 5 x 333 / 3
  // (2486.4 x 1.15 + 2250) / 0.7 = 7299.09, rounded up to 7500
  assert.equal(p.price, 7500);
  // (599.4/3000 + 0.666) x 1.15 / 0.7 = 1.42, rounded up to 1.50
  assert.equal(p.extra_price, 1.5);
});
test('small shops pay the lowest price, busy shops pay more', () => {
  const at = (messages) => monthlyPrice({ messages, ai_usd: messages * 0.0006, support_hours: 1, meta_paid_by: 'me' }, R).price;
  assert.equal(at(300), 5000);
  assert.ok(at(3000) < at(10000) && at(10000) < at(30000));
});
test('no WhatsApp cost for you when the shop pays Meta itself', () => {
  assert.equal(monthlyPrice({ messages: 9000, ai_usd: 1, support_hours: 1, meta_paid_by: 'shop' }, R).whatsapp, 0);
});
test('token cost', () => {
  assert.equal(aiCostUsd({ input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 1e6 }, R).toFixed(3), '0.735');
});
test('reads product lists the way Sri Lankan shops write prices', () => {
  const { products, problems } = readProductList('Name\tPrice\nCable\tRs. 1,250.00\tCables\tBraided, 60W\nCharger\t2900/=\nRepair\t\n');
  assert.deepEqual(problems, []);
  assert.deepEqual(products.map((p) => p.price), [1250, 2900, null]);
  assert.equal(products[0].description, 'Braided, 60W');
  const c = readProductList('Power bank, 6,500, Power, fast, 2 ports\n"Case, clear",1200');
  assert.deepEqual(c.products.map((p) => [p.name, p.price]), [['Power bank', 6500], ['Case, clear', 1200]]);
  assert.equal(readProductList('Cable, cheap').problems.length, 1);
});
test('search finds products by name first, also in Sinhala', () => {
  const list = [{ name: 'Outdoor camera', category: '', description: '' }, { name: 'Bag', category: '', description: 'for a camera' }, { name: 'කේක්', category: '', description: '' }];
  assert.deepEqual(searchProducts(list, 'camera').map((p) => p.name), ['Outdoor camera', 'Bag']);
  assert.equal(searchProducts(list, 'කේක්')[0].name, 'කේක්');
});
test('the AI always gets a chat that starts and ends with the customer', () => {
  const c = toConversation([{ id: 1, sender: 'bot', kind: 'text', body: 'old' }, { id: 2, sender: 'customer', kind: 'text', body: 'a' }, { id: 3, sender: 'customer', kind: 'text', body: 'b' }, { id: 4, sender: 'owner', kind: 'text', body: 'yes' }, { id: 5, sender: 'customer', kind: 'audio', body: '' }]);
  assert.deepEqual(c.map((t) => t.role), ['user', 'assistant', 'user']);
  assert.equal(c[0].content.length, 2);
});
test('a shop with a very long product list uses search instead of sending everything', () => {
  const many = Array.from({ length: 400 }, (_, i) => ({ id: i, name: `Item ${i}`, price: 100, in_stock: true, category: '', description: '' }));
  assert.ok(instructions({ name: 'X' }, many).length < 6000);
});
