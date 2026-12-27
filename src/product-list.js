// Reads a product list pasted from Excel or Google Sheets (columns: name, price, category, description).
export function readProductList(input) {
  const products = [], problems = [];
  const lines = input.split(/\r?\n/).map((l, i) => ({ l, n: i + 1 })).filter((x) => x.l.trim());
  lines.forEach(({ l, n }, i) => {
    const cells = (l.includes('\t') ? l.split('\t') : splitCommas(l)).map((c) => c.trim().replace(/^"|"$/g, '').replace(/""/g, '"'));
    const [name, price = '', category = '', ...rest] = cells;
    if (i === 0 && /^(name|product|item)/i.test(name) && !/\d/.test(price)) return; // skip a heading row
    if (!name) return problems.push(`Line ${n}: no name`);
    // Accepts 4500, 4,500, Rs. 4,500.00 and 4500/=
    const digits = price.replace(/rs\.?|lkr|\/=|\/-|,|\s/gi, '');
    if (digits && !/^\d+(\.\d+)?$/.test(digits)) return problems.push(`Line ${n}: "${price}" is not a price`);
    products.push({ name: name.slice(0, 150), price: digits ? Math.round(Number(digits)) : null, category: category.slice(0, 60), description: rest.join(', ').trim().slice(0, 600) });
  });
  if (products.length > 1000) problems.push('Paste 1,000 products at most at a time.');
  return { products, problems };
}

// Splits on commas, but not inside "quotes" and not inside a number like 4,500
function splitCommas(line) {
  const out = [];
  let cell = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { quoted = !quoted; cell += ch; }
    else if (ch === ',' && !quoted && !(/\d/.test(line[i - 1] || '') && /^\d{3}(?!\d)/.test(line.slice(i + 1)))) { out.push(cell); cell = ''; }
    else cell += ch;
  }
  return [...out, cell];
}
