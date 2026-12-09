// Usage: DATABASE_URL=postgres://... npm run db:import-legacy -- [path/to/publications.json]
// Imports MOD v0.2 file-store publications into PostgreSQL, preserving ids, timestamps and parents.
import path from 'node:path';
import { loadDotEnv } from '../src/platform/env.ts';
import { createPool, createPostgresRepository } from '../src/persistence/postgres.ts';
import { migrate } from '../src/persistence/migrate.ts';
import { importLegacyPublications } from '../src/persistence/legacy-import.ts';

loadDotEnv(path.resolve('.env'));
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is required'); process.exit(1); }
const file = process.argv[2] ?? path.join(process.env.STORAGE_DIR ?? '.storage', 'publications.json');
const pool = createPool(url);
try {
  await migrate(pool);
  const report = await importLegacyPublications(file, createPostgresRepository(pool));
  console.log(JSON.stringify({ file, ...report }, null, 2));
  if (report.invalid.length) process.exitCode = 2;
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
