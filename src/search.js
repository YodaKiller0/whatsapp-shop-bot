// Finding products, for shops with a list too long to show the AI every time.
//
// The work is split in two. The AI knows that "frock" means dress, so it sends several words that mean the
// same thing. This code handles what computers are good at: plurals, small typing mistakes and ranking.

// "Shirts" -> "shirt", "batteries" -> "battery", "dresses" -> "dress"
const singular = (w) => {
  if (!/^[a-z]{4,}$/.test(w)) return w; // only English words get this treatment
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (/(ss|x|ch|sh|z)es$/.test(w)) return w.slice(0, -2);
  return /[^su]s$/.test(w) ? w.slice(0, -1) : w;
};

/** Cuts text into words we can compare. "10,000 mAh" and "10000mah" become the same word. */
export function wordsOf(text) {
  return String(text || '').toLowerCase()
    .replace(/(\d),(?=\d{3})/g, '$1')
    .replace(/(\d)\s+(mah|gb|tb|mp|kg|ml|cm|mm|inch|channel)\b/g, '$1$2')
    .split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 1).map(singular);
}

/** True if one letter is wrong, missing, extra, or swapped with its neighbour: "charjer", "chrger", "chagrer". */
export function almostSame(a, b) {
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1 || /\d/.test(a + b)) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const restA = a.slice(i), restB = b.slice(i);
  return restA.slice(1) === restB.slice(1) || restA.slice(1) === restB || restA === restB.slice(1)
    || (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2));
}

// How well does one search word fit one product word? 4 = same word ... 0 = not at all
const fit = (want, have) =>
  want === have ? 4 : want.length > 2 && have.startsWith(want) ? 3 : want.length > 3 && have.includes(want) ? 2 : almostSame(want, have) ? 1 : 0;

/** The 15 best products for these words. A word in the name counts double. */
export function searchProducts(products, words) {
  const wanted = [...new Set(wordsOf(words))].slice(0, 20);
  return products
    .map((p) => {
      const name = wordsOf(p.name), rest = wordsOf(`${p.category || ''} ${p.description || ''}`);
      const best = (want, list) => list.reduce((max, have) => Math.max(max, fit(want, have)), 0);
      return { p, score: wanted.reduce((sum, w) => sum + Math.max(2 * best(w, name), best(w, rest)), 0) };
    })
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 15).map((x) => x.p);
}
