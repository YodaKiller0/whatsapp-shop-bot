// Logging in and out, and the two "guards" that protect the other routes.
import express from 'express';
import { config } from '../config.js';
import { q1 } from '../db.js';
import { checkPassword, hashPassword, makeSession, readSession, sameText, tooMany } from '../security.js';

export const login = express.Router();
const cookie = (value, seconds) => `session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${config.online ? '; Secure' : ''}`;
const nobody = hashPassword('nobody'); // so a wrong shop name takes as long to check as a wrong password

export const fail = (status, message) => Object.assign(new Error(message), { status });

login.get('/brand', (req, res) => res.json({ brand: config.brand }));

login.post('/login', async (req, res) => {
  const name = String(req.body?.name || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (tooMany(`login:${req.ip}`, 20, 15) || tooMany(`login:${name}`, 10, 15)) throw fail(429, 'Too many tries. Wait 15 minutes.');
  if (name === 'admin') {
    if (!sameText(password, config.adminPassword)) throw fail(401, 'Wrong name or password.');
    res.set('Set-Cookie', cookie(makeSession({ role: 'admin' }, 7), 7 * 86400));
    return res.json({ go: '/admin' });
  }
  const shop = await q1(`select id, password_hash from shops where slug = $1`, [name]);
  if (!checkPassword(password, shop?.password_hash || nobody) || !shop) throw fail(401, 'Wrong name or password.');
  // "v" ties the login to the current password: change the password and old logins stop working.
  res.set('Set-Cookie', cookie(makeSession({ role: 'shop', shopId: shop.id, v: shop.password_hash.slice(-8) }), 14 * 86400));
  res.json({ go: '/shop' });
});

login.post('/logout', (req, res) => {
  res.set('Set-Cookie', cookie('', 0));
  res.json({ ok: true });
});

export function adminOnly(req, res, next) {
  if (readSession(req.get('Cookie'))?.role !== 'admin') throw fail(401, 'Please log in.');
  next();
}

/** Loads req.shop. A shop owner only ever gets their own shop; you (admin) can open any with ?shop=ID. */
export async function shopOnly(req, res, next) {
  const s = readSession(req.get('Cookie'));
  if (!s) throw fail(401, 'Please log in.');
  const id = s.role === 'admin' ? Number(req.query.shop) : s.shopId;
  req.shop = Number.isInteger(id) ? await q1(`select * from shops where id = $1`, [id]) : null;
  if (!req.shop || (s.role === 'shop' && s.v !== req.shop.password_hash.slice(-8))) throw fail(401, 'Please log in.');
  req.isAdmin = s.role === 'admin';
  next();
}
