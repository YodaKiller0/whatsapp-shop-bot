// The last look before a reply goes out: is every price in it real?
//
// An AI can write a wrong price in a perfectly confident sentence. Code can't judge a sentence, but it CAN
// compare numbers. So every amount in a reply must come from the product list, the shop's information,
// a person at the shop, or a total that our own code worked out.
//
// What it can't see: a real price put next to the wrong product in the middle of a sentence. The evals look for that.

const NUM = String.raw`\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const MONEY = String.raw`(?:\brs|\blkr|\brupees|\brupiyal|රුපියල්|රු|ரூபாய்|ரூ)`;
const BEFORE = new RegExp(String.raw`${MONEY}\.?[\s:*]*(${NUM})`, 'giu');                       // Rs 3,450
const AFTER = new RegExp(String.raw`(${NUM})\s*(?:\/=|\/-|rupees|rupiyal|lkr\b|rs\b|රුපියල්|රු|ரூபாய்|ரூ)`, 'giu'); // 3450/=
const COMMA = /(?<![\d,.])(\d{1,3}(?:,\d{3})+(?:\.\d+)?)(?!\d|\s*(?:mah|gb|mb|km|ml|kg|mp|watts?|hours?|days?|people|customers|pieces|pcs)\b)/gi; // 3,450, but not 10,000 mAh

const toNumber = (t) => Number(t.replace(/,/g, ''));
export const rupees = (n) => `Rs ${n.toLocaleString('en-LK')}`;

/** Every number in a text, as a set. */
export const numbersIn = (text) => new Set([...String(text || '').matchAll(new RegExp(NUM, 'g'))].map((m) => toNumber(m[0])));

/** Every amount of money in a text. "Rs 2k" is 2000. (In Singlish "3450k" just means "3450 rupees", so that stays 3450.) */
export function amountsIn(text) {
  const found = new Map(); // where it starts -> how much, so nothing is counted twice
  for (const pattern of [BEFORE, AFTER, COMMA]) {
    for (const m of String(text || '').matchAll(pattern)) {
      const at = m.index + m[0].indexOf(m[1]);
      const n = toNumber(m[1]);
      const thousands = n < 1000 && /^\s?k(?![\p{L}\p{M}])/iu.test(text.slice(at + m[1].length));
      found.set(at, thousands ? n * 1000 : n);
    }
  }
  return [...new Set(found.values())];
}

/** "Linen shirt - Rs 2,250" when it really costs Rs 3,450: right number, wrong product. */
function wrongPairs(reply, products, totals) {
  const text = reply.toLowerCase(), problems = new Map();
  const price = new RegExp(String.raw`^[\s*:()=@\-–—|]*${MONEY}\.?\s*(${NUM})`, 'iu'); // the price comes straight after the name
  const at = new Map(); // where a name ends -> the longest product name that ends there
  for (const p of products) {
    const name = p.name.toLowerCase();
    if (name.length < 4) continue;
    for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + 1)) {
      const end = i + name.length, known = at.get(end);
      if (!known || known[0].name.length < p.name.length) at.set(end, [p]);
      else if (known[0].name.toLowerCase() === name) known.push(p); // two products with the same name
    }
  }
  for (const [end, same] of at) {
    const m = price.exec(text.slice(end));
    if (!m || totals.has(toNumber(m[1])) || same.some((p) => p.price === toNumber(m[1]))) continue;
    problems.set(same[0].name, `${same[0].name} is ${same[0].price == null ? 'without a price, so "ask the shop"' : rupees(same[0].price)}, not ${rupees(toNumber(m[1]))}`);
  }
  return [...problems.values()];
}

/**
 * @param {string} reply     what the AI wants to send
 * @param {object} known     { shop, products, totals: Set (worked out by our code), ownerSaid, customerSaid: text }
 * @returns {{wrong: string[], onlyCustomer: string[]}}  onlyCustomer: amounts that only the customer ever mentioned
 */
export function checkPrices(reply, { shop, products, totals = new Set(), ownerSaid = '', customerSaid = '' }) {
  const written = numbersIn([shop.about, shop.hours, shop.location, shop.delivery, shop.payment, shop.faq, ownerSaid, ...products.map((p) => `${p.name} ${p.description || ''}`)].join('\n'));
  const prices = new Set(products.map((p) => p.price));
  const fromOwner = amountsIn(ownerSaid);
  const said = numbersIn(customerSaid);
  for (const m of customerSaid.matchAll(/(\d+(?:\.\d+)?)\s?k(?![\p{L}\p{M}])/giu)) said.add(Number(m[1]) * 1000); // "under 5k"
  const wrong = [], onlyCustomer = [];
  for (const n of amountsIn(reply)) {
    if (n === 0 || prices.has(n) || totals.has(n) || written.has(n)) continue;
    (said.has(n) ? onlyCustomer : wrong).push(rupees(n));
  }
  return { wrong: [...wrong, ...wrongPairs(reply, products, new Set([...totals, ...fromOwner]))], onlyCustomer };
}
