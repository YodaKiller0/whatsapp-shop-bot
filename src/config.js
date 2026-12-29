// Reads the settings from .env (on your laptop) or from Railway's "Variables" page (online).
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const env = process.env;
const online = env.NODE_ENV === 'production';

// On your laptop we make a secret for you and keep it in the data folder.
function localSecret() {
  const file = path.join(DATA_DIR, 'secret.txt');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  return fs.readFileSync(file, 'utf8').trim();
}

export const config = {
  online,
  port: Number(env.PORT || 3000),
  brand: env.BRAND_NAME || 'Shop Assistant',
  secret: env.APP_SECRET || (online ? '' : localSecret()),
  adminPassword: env.ADMIN_PASSWORD || (online ? '' : 'admin'),
  databaseUrl: env.DATABASE_URL || '',
  verifyToken: env.VERIFY_TOKEN || (online ? '' : 'local-verify-token'),
  publicUrl: (env.PUBLIC_URL || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : '')).replace(/\/$/, ''),
  aiKey: env.ANTHROPIC_API_KEY || '',
  aiModel: env.AI_MODEL || 'claude-haiku-5-5',
  graphUrl: env.GRAPH_URL || 'https://graph.facebook.com/v26.0',
  alertTemplate: env.OWNER_ALERT_TEMPLATE || '',
  alertLang: env.OWNER_ALERT_LANG || 'en',
  // Voice messages (optional). Without a key the bot politely asks people to type.
  voiceKey: env.ELEVENLABS_API_KEY || '',
  voiceModel: env.VOICE_MODEL || 'scribe_v2',
  voiceUrl: env.VOICE_URL || 'https://api.elevenlabs.io',

  timezone: 'Asia/Colombo',
  // Customers often send "hi" / "price?" / "the black one" as 3 messages.
  // We wait a moment and answer them together: nicer to read, and one AI call instead of three.
  batchWaitMs: Number(env.BATCH_WAIT_MS || 3500),
  historyMessages: 20,          // how much of the chat the AI sees. More = smarter but more tokens.
  catalogLimit: 150,            // above this many products the bot searches instead of reading the whole list
  handoverHours: 12,            // how long the bot stays quiet after "Take over", or when a customer needs a person
  maxRepliesPerChatPerDay: 40,  // stops a prankster (or another bot) from burning your money
  retentionDays: Number(env.RETENTION_DAYS || 180),
};

// Refuse to start online with missing or weak secrets. Better a clear error than a hacked shop.
export function checkConfig() {
  if (!online) return;
  const problems = [];
  if (config.secret.length < 32) problems.push('APP_SECRET must be at least 32 characters');
  if (config.adminPassword.length < 12) problems.push('ADMIN_PASSWORD must be at least 12 characters');
  if (!config.databaseUrl) problems.push('DATABASE_URL is missing');
  if (config.verifyToken.length < 8) problems.push('VERIFY_TOKEN must be at least 8 characters');
  if (!config.aiKey) problems.push('ANTHROPIC_API_KEY is missing');
  if (problems.length) {
    console.error('Cannot start:\n - ' + problems.join('\n - '));
    process.exit(1);
  }
  // Railway only gives you an address after the first start, so this is a reminder and not a stop.
  if (!config.publicUrl) console.warn('\n! No web address yet. In Railway: Settings -> Networking -> Generate Domain, then Redeploy.\n  Until then WhatsApp can\'t reach the bot or load product photos.\n');
}
