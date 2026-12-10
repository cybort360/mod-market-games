import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { AppError } from '../platform/errors.ts';
import type { Logger } from '../platform/logger.ts';
import { silentLogger } from '../platform/logger.ts';
import { checkSpec } from '../spec/schema.ts';
import type { CaptureRecord, PublicationRecord, Repository, ScoreRecord, SessionRecord, UserRecord } from './types.ts';

/**
 * JSON-file repository for local development and tests without PostgreSQL.
 * `publications.json` stays readable by — and compatible with — MOD v0.2 storage:
 * legacy records ({id, createdAt, parent, spec}) load and their specs are upgraded in memory.
 * Files are written atomically (tmp + rename). Single-process only.
 */
export function createFileRepository(dir: string | null, options: { maxPublications?: number; log?: Logger } = {}): Repository {
  const { maxPublications = 1000, log = silentLogger } = options;
  if (dir) mkdirSync(dir, { recursive: true });
  const file = (name: string) => (dir ? path.join(dir, name) : null);
  function load<T>(name: string): T[] {
    const f = file(name);
    if (!f || !existsSync(f)) return [];
    const data: unknown = JSON.parse(readFileSync(f, 'utf8'));
    return Array.isArray(data) ? (data as T[]) : [];
  }
  function persist(name: string, rows: unknown[]) {
    const f = file(name);
    if (!f) return;
    writeFileSync(f + '.tmp', JSON.stringify(rows, null, 2));
    renameSync(f + '.tmp', f);
  }

  let skipped = 0;
  const publications: PublicationRecord[] = load<Record<string, unknown>>('publications.json').flatMap((raw) => {
    const r = checkSpec(raw.spec);
    if (!r.ok || typeof raw.id !== 'string') { skipped++; return []; }
    return [{ id: raw.id, createdAt: String(raw.createdAt), parent: (raw.parent as string | null) ?? null, ownerId: (raw.ownerId as string | null) ?? null, spec: r.spec }];
  });
  if (skipped) log.warn('file-repository.invalid-records-skipped', { skipped });
  let users = load<UserRecord>('users.json');
  let sessions = load<SessionRecord>('sessions.json');
  let captures = load<CaptureRecord>('captures.json').map((c) => ({ ...c, play: c.play ?? { difficulty: 'normal', options: {} } }));
  let scores = load<ScoreRecord>('scores.json');
  let daily = load<{ day: string; game: string; challengeId: string }>('daily.json');
  const strip = ({ actions: _a, ...rest }: ScoreRecord) => rest;
  const rank = (a: ScoreRecord, b: ScoreRecord) => b.score - a.score || a.createdAt.localeCompare(b.createdAt);

  return {
    kind: dir ? 'file' : 'memory',
    publications: {
      async list(limit) { return publications.slice(-limit).reverse(); },
      async get(id) { return publications.find((p) => p.id === id) ?? null; },
      async create(record) {
        if (publications.length >= maxPublications) throw new AppError('STORAGE_LIMIT', 'Local publication limit reached');
        if (record.parent && !publications.some((p) => p.id === record.parent)) throw new AppError('VALIDATION_FAILED', 'Invalid remix parent');
        publications.push(record);
        persist('publications.json', publications);
        return record;
      },
    },
    users: {
      async replaceCredentials(user, passwordHash, recoveryHash) {
        const current = users.find((u) => u.id === user.id);
        if (!current || current.passwordHash !== user.passwordHash || (current.recoveryHash ?? null) !== (user.recoveryHash ?? null)) return false;
        users = users.map((u) => u.id === user.id ? { ...u, passwordHash, recoveryHash } : u);
        sessions = sessions.filter((s) => s.userId !== user.id);
        persist('users.json', users); persist('sessions.json', sessions);
        return true;
      },
      async create(user) {
        if (users.some((u) => u.email.toLowerCase() === user.email.toLowerCase())) throw new AppError('CONFLICT', 'An account with this email already exists');
        users = [...users, user];
        persist('users.json', users);
        return user;
      },
      async getById(id) { return users.find((u) => u.id === id) ?? null; },
      async getByEmail(email) { return users.find((u) => u.email.toLowerCase() === email.toLowerCase()) ?? null; },
    },
    captures: {
      async create(c) {
        if (captures.length >= maxPublications * 10) throw new AppError('STORAGE_LIMIT', 'Local capture limit reached');
        captures = [...captures, c];
        persist('captures.json', captures);
        return c;
      },
      async get(id) { return captures.find((c) => c.id === id) ?? null; },
      async purgeExpiredRaw(now) {
        let n = 0;
        captures = captures.map((c) => (c.raw && c.rawExpiresAt && new Date(c.rawExpiresAt) <= now ? (n++, { ...c, raw: null }) : c));
        if (n) persist('captures.json', captures);
        return n;
      },
    },
    scores: {
      async create(sc) {
        if (scores.length >= 50_000) throw new AppError('STORAGE_LIMIT', 'Local score limit reached');
        scores = [...scores, sc];
        persist('scores.json', scores);
        return sc;
      },
      async top(challengeId, limit) { return scores.filter((x) => x.challengeId === challengeId).sort(rank).slice(0, limit).map(strip); },
      async byUser(userId) { return scores.filter((x) => x.userId === userId).map(strip); },
    },
    daily: {
      async get(day, game) { return daily.find((d) => d.day === day && d.game === game)?.challengeId ?? null; },
      async claim(day, game, challengeId) {
        const existing = daily.find((d) => d.day === day && d.game === game);
        if (existing) return existing.challengeId;
        daily = [...daily, { day, game, challengeId }];
        persist('daily.json', daily);
        return challengeId;
      },
    },
    sessions: {
      async create(s) { sessions = [...sessions, s]; persist('sessions.json', sessions); },
      async get(h) { return sessions.find((s) => s.tokenHash === h) ?? null; },
      async delete(h) { sessions = sessions.filter((s) => s.tokenHash !== h); persist('sessions.json', sessions); },
      async deleteExpired(now) {
        const before = sessions.length;
        sessions = sessions.filter((s) => new Date(s.expiresAt) > now);
        if (sessions.length !== before) persist('sessions.json', sessions);
        return before - sessions.length;
      },
    },
    async health() {},
    async close() {},
  };
}
