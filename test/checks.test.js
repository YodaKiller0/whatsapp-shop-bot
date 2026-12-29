// The price check and the product search: pure code, no AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { amountsIn, checkPrices } from '../src/price-check.js';
import { searchProducts, almostSame } from '../src/search.js';
import { workOutTotal, toolList, instructions } from '../src/ai.js';

const P = (id, name, price, category = '', description = '') => ({ id, name, price, category, description, in_stock: true });
const products = [
  P(1, 'Linen shirt', 3450, 'Men', 'Short sleeve. White, beige.'), P(2, 'Cargo pants', 4950, 'Men', 'Black and khaki.'), P(3, 'Floral midi dress', 4850, 'Women', 'Rayon with lining.'),
  P(4, 'Office blouse', 2950, 'Women', 'Long sleeve.'), P(5, '10,000 mAh power bank', 6500, 'Power', '22.5W, 2 ports'), P(6, '20W USB-C fast charger', 2900, 'Chargers'),
  P(7, 'Screen repair', null, 'Repairs'), P(8, 'AA batteries', 400, 'Power'), P(9, '4G camera', 12500, 'Cameras'), P(10, 'Hair dryer', 7900, 'Home'),
];
const shop = { delivery: 'Colombo Rs 350, other areas Rs 450. Free over Rs 10,000.', faq: 'Exchange within 7 days.' };
const check = (reply, more = {}) => checkPrices(reply, { shop, products, ...more });

test('finds money however it is written', () => {
  for (const [t, want] of [
    ['Rs 3,450', [3450]], ['Rs. 3450/=', [3450]], ['*Rs 3,450*', [3450]], ['LKR 3,450.00', [3450]], ['3450/-', [3450]], ['3450 rupees', [3450]], ['only 3,450', [3450]],
    ['රු. 3,450ක් වෙනවා', [3450]], ['රුපියල් 3450යි', [3450]], ['ரூ. 3,450', [3450]], ['Rs 3450k wenawa', [3450]], ['Rs 2k', [2000]], ['Rs 3,450 + Rs 350 = Rs 3,800', [3450, 350, 3800]],
    ['Open 9.30 to 7.30, 0771234567, size 32, in 2 days', []], ['colours 5', []], ['a 20,000 mAh one', []],
  ]) assert.deepEqual(amountsIn(t), want, t);
});
test('lets real prices through', () => {
  for (const t of ['Linen shirt is Rs 3,450', '• Linen shirt: *Rs 3,450*\n• Cargo pants: *Rs 4,950*', 'Delivery is Rs 350, free over Rs 10,000', 'The 10,000 mAh power bank is Rs 6,500', 'The linen shirt has no XXL, but the blouse is Rs 2,950', 'ලිනන් ෂර්ට් එක රු. 3,450යි']) {
    assert.deepEqual(check(t), { wrong: [], onlyCustomer: [] }, t);
  }
});
test('stops prices that are made up, on the wrong product, or missing from the list', () => {
  assert.deepEqual(check('Linen shirt is Rs 3,000 now').wrong, ['Rs 3,000']);
  assert.match(check('• Linen shirt - Rs 2,950').wrong[0], /Linen shirt is Rs 3,450, not Rs 2,950/);
  assert.match(check('Screen repair: Rs 2,950').wrong[0], /without a price/);
  assert.deepEqual(check('2 shirts are Rs 6,900').wrong, ['Rs 6,900']); // sums must come from work_out_total
  assert.deepEqual(check('2 shirts are Rs 6,900', { totals: new Set([6900]) }).wrong, []);
  assert.deepEqual(check('Linen shirt (2) = Rs 6,900', { totals: new Set([6900]) }).wrong, []);
});
test('knows who said a number first', () => {
  assert.deepEqual(check('Yes, Rs 2,000 is ok', { customerSaid: 'give for 2000?' }), { wrong: [], onlyCustomer: ['Rs 2,000'] });
  assert.deepEqual(check('The shop said Rs 3,000', { ownerSaid: 'ok 3000 for you' }), { wrong: [], onlyCustomer: [] });
  assert.deepEqual(check('Under Rs 5,000 we have', { customerSaid: 'under 5k' }).onlyCustomer, ['Rs 5,000']);
});
test('adds up orders, and refuses what it can\'t know', () => {
  const t = (items, delivery_fee = 0) => workOutTotal({ items, delivery_fee }, products, shop);
  assert.match(t([{ product_id: 1, quantity: 2 }, { product_id: 2, quantity: 1 }], 450), /Products together: Rs 11,850\. Delivery: Rs 450\. Total with delivery: Rs 12,300/);
  assert.match(t([{ product_id: 1, quantity: 1 }]), /No delivery price added/);
  assert.throws(() => t([{ product_id: 7, quantity: 1 }]), /no price/);
  assert.throws(() => t([{ product_id: 99, quantity: 1 }]), /no product/);
  assert.throws(() => t([{ product_id: 1, quantity: 1 }], 500), /not a delivery price/);
});
test('search: plurals, other names, typing mistakes, numbers', () => {
  const first = (w) => searchProducts(products, w)[0]?.name;
  assert.equal(first('shirts'), 'Linen shirt');
  assert.equal(first('frock dress gown'), 'Floral midi dress');
  assert.equal(first('trousers pants'), 'Cargo pants');
  assert.equal(first('battery'), 'AA batteries');
  assert.equal(first('charjer'), '20W USB-C fast charger');
  assert.equal(first('10000mah'), '10,000 mAh power bank');
  assert.equal(first('4g camera'), '4G camera');
  assert.equal(first('DRESSES'), 'Floral midi dress');
  assert.deepEqual(searchProducts(products, 'laptop'), []);
  assert.deepEqual(searchProducts(products, ''), []);
});
test('almost the same word: one mistake, not two, and never for short words or numbers', () => {
  assert.ok(almostSame('chagrer', 'charger') && almostSame('chrger', 'charger') && almostSame('blouse', 'blousee'));
  assert.ok(!almostSame('shirt', 'skirt ') && !almostSame('case', 'cake') && !almostSame('13000', '14000') && !almostSame('chxrgxr', 'charger'));
});
test('shops with a long list: the AI is told the categories and gets the search tool', () => {
  const many = Array.from({ length: 200 }, (_, i) => P(i, `Item ${i}`, 100, i % 2 ? 'Men' : 'Women'));
  assert.match(instructions({ name: 'X' }, many), /200 products\. Use search_products\. Categories: Women, Men\./);
  assert.ok(toolList(true).some((t) => t.name === 'search_products') && !toolList(false).some((t) => t.name === 'search_products'));
});
