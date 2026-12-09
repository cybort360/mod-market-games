import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import type { Logger } from '../platform/logger.ts';
import { silentLogger } from '../platform/logger.ts';

export const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations/', import.meta.url));
const LOCK_ID = 7_310_442; // arbitrary constant: serializes concurrent migrators

export interface Migration { version: number; name: string; sql: string; checksum: string }

export function loadMigrations(dir = MIGRATIONS_DIR): Migration[] {
  const out = readdirSync(dir)
    .filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map((f) => {
      const sql = readFileSync(dir + f, 'utf8');
      return { version: Number(f.slice(0, 4)), name: f.replace(/\.sql$/, ''), sql, checksum: createHash('sha256').update(sql).digest('hex') };
    });
  out.forEach((m, i) => { if (m.version !== i + 1) throw new Error(`Migration versions must be contiguous; expected ${i + 1}, found ${m.name}`); });
  return out;
}

/**
 * Applies pending migrations, each in its own transaction, under an advisory lock.
 * Refuses to run if an already-applied migration file was edited (checksum drift).
 */
export async function migrate(pool: pg.Pool, options: { dir?: string; log?: Logger } = {}): Promise<{ applied: string[]; current: number }> {
  const log = options.log ?? silentLogger;
  const migrations = loadMigrations(options.dir);
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version integer PRIMARY KEY, name text NOT NULL, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    const { rows } = await client.query<{ version: number; name: string; checksum: string }>('SELECT version, name, checksum FROM schema_migrations ORDER BY version');
    for (const row of rows) {
      const m = migrations.find((x) => x.version === row.version);
      if (!m) throw new Error(`Database has migration ${row.name} that is missing from this build`);
      if (m.checksum !== row.checksum) throw new Error(`Migration ${row.name} was modified after being applied (checksum mismatch)`);
    }
    const applied: string[] = [];
    for (const m of migrations.filter((x) => !rows.some((r) => r.version === x.version))) {
      await client.query('BEGIN');
      try {
        await client.query(m.sql);
        await client.query('INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)', [m.version, m.name, m.checksum]);
        await client.query('COMMIT');
        applied.push(m.name);
        log.info('db.migration.applied', { migration: m.name });
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${m.name} failed: ${(e as Error).message}`, { cause: e });
      }
    }
    return { applied, current: migrations.at(-1)?.version ?? 0 };
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
    client.release();
  }
}
