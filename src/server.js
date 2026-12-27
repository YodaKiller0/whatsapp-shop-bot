// The front door: starts the database and connects web addresses to code.
import express from 'express';
import path from 'node:path';
import { config, checkConfig, ROOT } from './config.js';
import { openDb, q1 } from './db.js';
import { webhook } from './routes/webhook.js';
import { login } from './routes/login.js';
import { shopApi } from './routes/shop.js';
import { adminApi } from './routes/admin.js';
import { demo } from './routes/demo.js';
import { answerWaitingChats, answerAfterPause, forgetOldChats } from './bot.js';
import { addDemoShops } from './demo-shops.js';
import { privacyPage } from './privacy.js';

export async function start() {
  checkConfig();
  await openDb();
  if (!config.online) await addDemoShops();

  const app = express();
  app.set('trust proxy', 1); // Railway sits in front of us
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    // Browser safety rules: only our own scripts run, nobody can put our pages in a frame.
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    if (config.online) res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });

  app.use('/webhook', webhook);      // must come before express.json(): it needs the raw, untouched text
  app.use('/api', (req, res, next) => {
    // Blocks other websites from pressing buttons in your name ("CSRF").
    if (req.method !== 'GET' && req.get('X-App') !== '1') return res.status(403).json({ error: 'Not allowed' });
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '300kb' }));
  app.use('/api/shop', shopApi);
  app.use('/api/admin', adminApi);
  app.use('/api/demo', demo);
  app.use('/api', login);

  // Product photos. Public on purpose: WhatsApp has to download them. The key can't be guessed.
  app.get('/photo/:key', async (req, res) => {
    const p = await q1(`select mime, data from product_photos where key = $1`, [req.params.key]);
    if (!p) return res.sendStatus(404);
    res.set('Cache-Control', 'public, max-age=86400').type(p.mime).send(Buffer.from(p.data));
  });

  const page = (name) => (req, res) => res.sendFile(path.join(ROOT, 'public', name));
  app.get('/', (req, res) => res.redirect('/login'));
  app.get('/login', page('login.html'));
  app.get('/shop', page('shop.html'));
  app.get('/admin', page('admin.html'));
  app.get('/demo/:slug', page('demo.html'));
  app.get('/privacy/:slug', privacyPage); // Meta asks for this address before an app can go live
  app.get('/health', async (req, res) => res.json({ ok: Boolean(await q1('select 1 as ok')) }));
  app.use(express.static(path.join(ROOT, 'public'), { index: false }));

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err, req, res, next) => {
    const known = err.status && err.status < 500;
    if (!known) console.error(err);
    res.status(known ? err.status : 500).json({ error: known ? err.message : 'Something went wrong. Please try again.' });
  });

  const server = app.listen(config.port, () => {
    const at = `http://localhost:${server.address().port}`;
    console.log(`\nRunning at ${config.publicUrl || at}`);
    if (!config.online) {
      console.log(`\n  Admin panel     ${at}/login    name: admin   password: ${config.adminPassword}`);
      console.log(`  Shop dashboard  ${at}/login    name: lumi-phones   password: demo`);
      console.log(`  Demo chat       ${at}/demo/lumi-phones?k=demo`);
      if (!config.aiKey) console.log('\n  ! No ANTHROPIC_API_KEY in .env yet, so the bot can\'t think. Everything else works.');
    }
  });

  await answerWaitingChats();
  setInterval(() => answerAfterPause().catch((e) => console.error('Could not check waiting chats:', e.message)), 15_000).unref();
  const tidy = () => forgetOldChats().catch((e) => console.error('Clean-up failed:', e.message));
  tidy();
  setInterval(tidy, 24 * 3600_000).unref();
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(ROOT, 'src', 'server.js')) start();
