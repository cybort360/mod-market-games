import path from 'node:path';
import type { Env } from '../platform/env.ts';
import type { Logger } from '../platform/logger.ts';
import { createFileRepository } from './file.ts';
import { migrate } from './migrate.ts';
import { createPool, createPostgresRepository } from './postgres.ts';
import type { Repository } from './types.ts';

export type { Repository, PublicationRecord, UserRecord, SessionRecord } from './types.ts';

/** PostgreSQL when DATABASE_URL is set; otherwise the v0.2-compatible JSON file store. */
export async function openRepository(env: Env, root: string, log: Logger): Promise<{ repo: Repository; pool: import('pg').Pool | null }> {
  if (env.databaseUrl) {
    const pool = createPool(env.databaseUrl);
    if (env.autoMigrate) await migrate(pool, { log });
    const repo = createPostgresRepository(pool, { log });
    await repo.health();
    return { repo, pool };
  }
  const dir = env.storageDir ?? path.join(root, '.storage');
  log.warn('storage.file', { dir, note: 'Using JSON file storage. Set DATABASE_URL for PostgreSQL.' });
  return { repo: createFileRepository(dir, { log }), pool: null };
}
