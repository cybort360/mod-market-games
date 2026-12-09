// Usage: DATABASE_URL=postgres://... npm run db:migrate
import path from 'node:path';
import { loadDotEnv } from '../src/platform/env.ts';
import { createLogger } from '../src/platform/logger.ts';
import { createPool } from '../src/persistence/postgres.ts';
import { migrate } from '../src/persistence/migrate.ts';

loadDotEnv(path.resolve('.env'));
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is required'); process.exit(1); }
const pool = createPool(url);
try {
  const r = await migrate(pool, { log: createLogger({ level: 'info' }) });
  console.log(r.applied.length ? `Applied: ${r.applied.join(', ')}` : 'Database already up to date', `(schema version ${r.current})`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
