// One small function, q(), for every database call.
// Online it talks to Supabase (Postgres). On your laptop, with no DATABASE_URL,
// it uses PGlite: a real Postgres that lives in the ./data folder, nothing to install.
//
// Always pass values in the second argument: q('... where id = $1', [id]).
// Never glue them into the text. That is what stops "SQL injection".
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT, DATA_DIR } from './config.js';

let run;

export async function openDb() {
  const schema = fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8');
  if (config.databaseUrl) {
    const { default: pg } = await import('pg');
    const local = /@(localhost|127\.0\.0\.1)/.test(config.databaseUrl);
    const pool = new pg.Pool({
      connectionString: config.databaseUrl,
      max: 8,
      // Always encrypted online. Supabase signs its own certificate, so to also CHECK it,
      // download the certificate from Supabase and paste it into DATABASE_CA.
      ssl: local ? false : process.env.DATABASE_CA ? { ca: process.env.DATABASE_CA } : { rejectUnauthorized: false },
    });
    pool.on('error', (e) => console.error('Database connection problem:', e.message));
    await pool.query(schema);
    run = (sql, params) => pool.query(sql, params);
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const lite = new PGlite(process.env.PGLITE_MEMORY ? undefined : path.join(DATA_DIR, 'db'));
    await lite.exec(schema);
    run = (sql, params) => lite.query(sql, params);
  }
}

/** Run SQL, get back a list of rows. */
export async function q(sql, params = []) {
  return (await run(sql, params)).rows;
}

/** Run SQL, get back the first row (or null). */
export async function q1(sql, params = []) {
  return (await q(sql, params))[0] ?? null;
}
