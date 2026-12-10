import pg from 'pg';
import { AppError } from '../platform/errors.ts';
import type { Logger } from '../platform/logger.ts';
import { silentLogger } from '../platform/logger.ts';
import { validateSpec } from '../spec/schema.ts';
import type { CaptureRecord, PublicationRecord, Repository, ScoreRecord, SessionRecord, UserRecord } from './types.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface PublicationRow { id: string; created_at: Date; parent_id: string | null; owner_id: string | null; spec: unknown }
interface UserRow { id: string; email: string; display_name: string; password_hash: string; recovery_hash: string | null; created_at: Date }
interface CaptureRow { id: string; created_at: Date; mode: string; mode_options: Record<string, unknown>; spec: unknown; params: Record<string, number>; readings: unknown[]; raw: Record<string, number | null> | null; raw_expires_at: Date | null; input_hash: string; play: CaptureRecord['play'] }
const toCapture = (r: CaptureRow): CaptureRecord => ({ id: r.id, createdAt: r.created_at.toISOString(), mode: r.mode, modeOptions: r.mode_options, spec: validateSpec(r.spec), params: r.params, readings: r.readings, raw: r.raw, rawExpiresAt: r.raw_expires_at?.toISOString() ?? null, inputHash: r.input_hash, play: r.play });
interface ScoreRow { id: string; created_at: Date; challenge_id: string; game: string; rules_version: number; score: number; outcome: 'won' | 'lost'; reason: string; summary: ScoreRecord['summary']; user_id: string | null; player_name: string }
const toScore = (r: ScoreRow): Omit<ScoreRecord, 'actions'> => ({ id: r.id, createdAt: r.created_at.toISOString(), challengeId: r.challenge_id, game: r.game, rulesVersion: r.rules_version, score: r.score, outcome: r.outcome, reason: r.reason, summary: r.summary, userId: r.user_id, playerName: r.player_name });
const SCORE_COLS = 'id, created_at, challenge_id, game, rules_version, score, outcome, reason, summary, user_id, player_name';
interface SessionRow { token_hash: string; user_id: string; created_at: Date; expires_at: Date }

// Stored specs are re-validated (and upgraded) on read so old rows always yield the current shape.
const toPublication = (r: PublicationRow): PublicationRecord => ({ id: r.id, createdAt: r.created_at.toISOString(), parent: r.parent_id, ownerId: r.owner_id, spec: validateSpec(r.spec) });
const toUser = (r: UserRow): UserRecord => ({ id: r.id, email: r.email, displayName: r.display_name, passwordHash: r.password_hash, recoveryHash: r.recovery_hash, createdAt: r.created_at.toISOString() });
const toSession = (r: SessionRow): SessionRecord => ({ tokenHash: r.token_hash, userId: r.user_id, createdAt: r.created_at.toISOString(), expiresAt: r.expires_at.toISOString() });

export function createPool(url: string): pg.Pool {
  return new pg.Pool({ connectionString: url, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
}

export function createPostgresRepository(pool: pg.Pool, options: { log?: Logger } = {}): Repository {
  const log = options.log ?? silentLogger;
  pool.on('error', (e) => log.error('db.pool.error', { error: e }));
  const mapError = (e: unknown): never => {
    const code = (e as { code?: string }).code;
    if (code === '23505') throw new AppError('CONFLICT', 'An account with this email already exists');
    if (code === '23503') throw new AppError('VALIDATION_FAILED', 'Invalid remix parent');
    throw e;
  };
  return {
    kind: 'postgres',
    publications: {
      async list(limit) {
        // Platform game versions are listed through discovery (with visibility rules), not here.
        const { rows } = await pool.query<PublicationRow>('SELECT id, created_at, parent_id, owner_id, spec FROM publications WHERE game_id IS NULL ORDER BY created_at DESC, id LIMIT $1', [limit]);
        return rows.map(toPublication);
      },
      async get(id) {
        if (!UUID.test(id)) return null;
        const { rows } = await pool.query<PublicationRow & { game_id: string | null }>('SELECT id, created_at, parent_id, owner_id, spec, game_id FROM publications WHERE id = $1', [id]);
        if (rows[0]) return { ...toPublication(rows[0]), gameId: rows[0].game_id };
        return rows[0] ? toPublication(rows[0]) : null;
      },
      async create(p) {
        await pool
          .query('INSERT INTO publications (id, created_at, parent_id, owner_id, schema_version, game, title, spec) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [
            p.id, p.createdAt, p.parent, p.ownerId, p.spec.schemaVersion, p.spec.game, p.spec.title, JSON.stringify(p.spec),
          ])
          .catch(mapError);
        return p;
      },
    },
    users: {
      async replaceCredentials(user, passwordHash, recoveryHash) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const r = await client.query('UPDATE users SET password_hash = $2, recovery_hash = $3 WHERE id = $1 AND password_hash = $4 AND recovery_hash IS NOT DISTINCT FROM $5', [user.id, passwordHash, recoveryHash, user.passwordHash, user.recoveryHash ?? null]);
          if (r.rowCount) await client.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
          await client.query('COMMIT');
          return r.rowCount === 1;
        } catch (e) { await client.query('ROLLBACK'); throw e; }
        finally { client.release(); }
      },
      async create(u) {
        await pool.query('INSERT INTO users (id, email, display_name, password_hash, created_at) VALUES ($1,$2,$3,$4,$5)', [u.id, u.email, u.displayName, u.passwordHash, u.createdAt]).catch(mapError);
        return u;
      },
      async getById(id) {
        if (!UUID.test(id)) return null;
        const { rows } = await pool.query<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
        return rows[0] ? toUser(rows[0]) : null;
      },
      async getByEmail(email) {
        const { rows } = await pool.query<UserRow>('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
        return rows[0] ? toUser(rows[0]) : null;
      },
    },
    captures: {
      async create(c) {
        await pool.query('INSERT INTO market_captures (id, created_at, mode, mode_options, spec, params, readings, raw, raw_expires_at, input_hash, play) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [
          c.id, c.createdAt, c.mode, JSON.stringify(c.modeOptions), JSON.stringify(c.spec), JSON.stringify(c.params), JSON.stringify(c.readings), c.raw === null ? null : JSON.stringify(c.raw), c.rawExpiresAt, c.inputHash, JSON.stringify(c.play),
        ]);
        return c;
      },
      async get(id) {
        if (!UUID.test(id)) return null;
        const { rows } = await pool.query<CaptureRow>('SELECT * FROM market_captures WHERE id = $1', [id]);
        return rows[0] ? toCapture(rows[0]) : null;
      },
      async purgeExpiredRaw(now) {
        return (await pool.query('UPDATE market_captures SET raw = NULL WHERE raw IS NOT NULL AND raw_expires_at <= $1', [now])).rowCount ?? 0;
      },
    },
    scores: {
      async create(sc) {
        await pool.query('INSERT INTO scores (id, created_at, challenge_id, game, rules_version, score, outcome, reason, summary, actions, action_count, user_id, player_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)', [
          sc.id, sc.createdAt, sc.challengeId, sc.game, sc.rulesVersion, sc.score, sc.outcome, sc.reason, JSON.stringify(sc.summary), JSON.stringify(sc.actions), sc.actions.length, sc.userId, sc.playerName,
        ]);
        return sc;
      },
      async top(challengeId, limit) {
        if (!UUID.test(challengeId)) return [];
        return (await pool.query<ScoreRow>(`SELECT ${SCORE_COLS} FROM scores WHERE challenge_id = $1 ORDER BY score DESC, created_at LIMIT $2`, [challengeId, limit])).rows.map(toScore);
      },
      async byUser(userId) { return (await pool.query<ScoreRow>(`SELECT ${SCORE_COLS} FROM scores WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1000`, [userId])).rows.map(toScore); },
    },
    daily: {
      async get(day, game) { return (await pool.query<{ challenge_id: string }>('SELECT challenge_id FROM daily_challenges WHERE day = $1 AND game = $2', [day, game])).rows[0]?.challenge_id ?? null; },
      async claim(day, game, challengeId) {
        await pool.query('INSERT INTO daily_challenges (day, game, challenge_id) VALUES ($1,$2,$3) ON CONFLICT (day, game) DO NOTHING', [day, game, challengeId]);
        return (await pool.query<{ challenge_id: string }>('SELECT challenge_id FROM daily_challenges WHERE day = $1 AND game = $2', [day, game])).rows[0]!.challenge_id;
      },
    },
    sessions: {
      async create(s) { await pool.query('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES ($1,$2,$3,$4)', [s.tokenHash, s.userId, s.createdAt, s.expiresAt]); },
      async get(h) {
        const { rows } = await pool.query<SessionRow>('SELECT * FROM sessions WHERE token_hash = $1', [h]);
        return rows[0] ? toSession(rows[0]) : null;
      },
      async delete(h) { await pool.query('DELETE FROM sessions WHERE token_hash = $1', [h]); },
      async deleteExpired(now) { return (await pool.query('DELETE FROM sessions WHERE expires_at <= $1', [now])).rowCount ?? 0; },
    },
    async health() { await pool.query('SELECT 1'); },
    async close() { await pool.end(); },
  };
}
