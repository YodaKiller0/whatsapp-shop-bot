// Passwords, login cookies, encrypted keys, and checking that a webhook really came from Meta.
import crypto from 'node:crypto';
import { config } from './config.js';

// --- Passwords: we store a scrambled version (a hash), never the password itself ---
export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(password, salt, 32).toString('hex')}`;
}
export function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':').map((x) => Buffer.from(x, 'hex'));
  return crypto.timingSafeEqual(crypto.scryptSync(password, salt, 32), hash);
}

// Compares two texts in constant time, so an attacker can't guess letter by letter
// by measuring how long we take.
export function sameText(a, b) {
  const h = (x) => crypto.createHash('sha256').update(String(x ?? '')).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

export const randomKey = (bytes = 12) => crypto.randomBytes(bytes).toString('base64url');

// --- Login cookie: {who, until when} + a signature only we can make ---
const sign = (text) => crypto.createHmac('sha256', config.secret).update(text).digest('base64url');

export function makeSession(data, days = 14) {
  const body = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + days * 864e5 })).toString('base64url');
  return `${body}.${sign(body)}`;
}
export function readSession(cookieHeader) {
  const raw = /(?:^|;\s*)session=([^;]+)/.exec(cookieHeader || '')?.[1];
  if (!raw) return null;
  const [body, signature] = raw.split('.');
  if (!signature || !sameText(signature, sign(body))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString());
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

// --- Shops' WhatsApp keys: encrypted, so a leaked database alone is useless ---
const boxKey = () => crypto.createHash('sha256').update('box:' + config.secret).digest();

export function encrypt(text) {
  if (!text) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', boxKey(), iv);
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64');
}
export function decrypt(stored) {
  if (!stored) return '';
  try {
    const b = Buffer.from(stored, 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', boxKey(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return ''; // APP_SECRET was changed: the keys have to be typed in again
  }
}

// --- Is this webhook really from Meta? ---
// Meta signs every webhook with the app's secret. We make the same signature and compare.
// Without this, anyone who finds your web address could send fake "customer messages".
export function isFromMeta(rawBody, header, appSecret) {
  if (!appSecret || !rawBody) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  return sameText(header, expected);
}

// --- Slow down people who guess passwords or spam ---
const hits = new Map();
export function tooMany(key, max, minutes) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => t > now - minutes * 60_000);
  if (list.length >= max) return true;
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.delete(hits.keys().next().value);
  return false;
}
