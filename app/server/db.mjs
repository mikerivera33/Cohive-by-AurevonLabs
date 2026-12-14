/**
 * Postgres connection + migrations. `DATABASE_URL` selects this backend.
 */
import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import pg from 'pg';

// numeric / int8 arrive as strings by default — the app wants numbers.
pg.types.setTypeParser(1700, Number);
pg.types.setTypeParser(20, Number);

const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations/', import.meta.url));

export function createDb(url) {
  const ssl = /sslmode=require/.test(url) || /\.(supabase\.co|neon\.tech|render\.com)/.test(url);
  // Verify the server certificate by default — skipping it lets anyone on the
  // network path impersonate the database. A provider with a private CA passes
  // it via COHIVE_PG_CA_FILE; COHIVE_PG_TLS_INSECURE=1 is the explicit escape hatch.
  const caFile = process.env.COHIVE_PG_CA_FILE;
  const insecure = process.env.COHIVE_PG_TLS_INSECURE === '1';
  if (ssl && insecure) console.warn('[cohive-db] COHIVE_PG_TLS_INSECURE=1 — database certificate is NOT verified');
  const pool = new pg.Pool({
    connectionString: url,
    max: Number(process.env.COHIVE_PG_POOL) || 8,
    ...(ssl
      ? { ssl: insecure ? { rejectUnauthorized: false } : { rejectUnauthorized: true, ...(caFile ? { ca: readFileSync(caFile, 'utf8') } : {}) } }
      : {}),
  });
  pool.on('error', (e) => console.warn('[cohive-db] idle client error:', e?.message || e));

  const query = (text, params) => pool.query(text, params);

  /** Run `fn(client)` inside BEGIN/COMMIT; rolls back and rethrows on error. */
  async function tx(fn) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const out = await fn(client);
      await client.query('COMMIT');
      return out;
    } catch (e) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore
      }
      throw e;
    } finally {
      client.release();
    }
  }

  async function migrate() {
    await query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())'
    );
    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
    await tx(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(7264410)'); // one migrator at a time
      const { rows } = await c.query('SELECT name FROM schema_migrations');
      const done = new Set(rows.map((r) => r.name));
      for (const f of files) {
        if (done.has(f)) continue;
        const sql = await readFile(MIGRATIONS_DIR + f, 'utf8');
        await c.query(sql);
        await c.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
      }
    });
  }

  return { pool, query, tx, migrate, close: () => pool.end() };
}
