import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type pg from 'pg';
import * as z from 'zod';
import { AppError } from '../platform/errors.ts';
import { validateSpec, type GameSpec } from '../spec/schema.ts';
import { gameRegistry } from '../game/registry.ts';
import { builtinObject } from '../market/sdk/builtins.ts';
import { verifyPassword } from '../auth/password.ts';
import { ACHIEVEMENTS, type ActivityFacts } from './achievements.ts';
import { split, type PaymentsMode, type SaleKind } from './revenue.ts';

export const CATEGORIES = ['strategy', 'economy', 'arcade', 'survival', 'territory', 'challenge', 'casual'] as const;
export type Category = (typeof CATEGORIES)[number];
const DEFAULT_CATEGORY: Record<string, Category> = { city: 'economy', arcade: 'arcade', wars: 'territory' };
export const VISIBILITIES = ['private', 'unlisted', 'public'] as const;
export const REPORT_REASONS = ['spam', 'abuse', 'inappropriate', 'copyright', 'cheating', 'other'] as const;

export interface Actor { id: string; displayName: string; handle: string; role: 'player' | 'moderator' | 'admin'; status: 'active' | 'suspended' }
const isStaff = (a: Actor | null) => a?.role === 'moderator' || a?.role === 'admin';

const parse = <T>(schema: z.ZodType<T>, input: unknown, what = 'request'): T => {
  const r = schema.safeParse(input);
  if (!r.success) throw new AppError('VALIDATION_FAILED', `Invalid ${what}: ${r.error.issues[0]!.path.join('.')} ${r.error.issues[0]!.message}`.trim(), { details: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
  return r.data;
};
const requireActor = (a: Actor | null): Actor => {
  if (!a) throw new AppError('UNAUTHENTICATED', 'Sign in to do this');
  if (a.status !== 'active') throw new AppError('FORBIDDEN', 'Your account is suspended');
  return a;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'game';

interface GameRow {
  id: string; slug: string; owner_id: string | null; title: string; archetype: string; category: string; tags: string[]; visibility: string; moderation: string;
  featured: boolean; editor_pick: boolean; preview_token: string; current_version: string | null; remix_of_game: string | null; price_cents: number;
  created_at: Date; updated_at: Date; published_at: Date | null;
}

const createGameInput = z.object({
  spec: z.unknown(), visibility: z.enum(VISIBILITIES).default('public'), category: z.enum(CATEGORIES).optional(),
  tags: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,24}$/)).max(6).default([]), notes: z.string().trim().max(500).default(''),
  remixOf: z.string().regex(UUID).nullish(),
});
const versionInput = z.object({ spec: z.unknown(), notes: z.string().trim().max(500).default('') });
const updateInput = z.object({ visibility: z.enum(VISIBILITIES).optional(), category: z.enum(CATEGORIES).optional(), tags: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,24}$/)).max(6).optional() });

/**
 * Distribution platform. PostgreSQL-backed; every count is computed from recorded rows
 * (plays, ratings, comments, favourites, follows, orders) — nothing is estimated or seeded.
 */
/** Per-account storage quotas (each version can hold a ~320 KB spec). */
export const QUOTAS = { games: 100, versionsPerGame: 200, collections: 50 } as const;

export function createCommunityService(pool: pg.Pool, o: { paymentsMode: PaymentsMode; adminEmails: readonly string[]; now?: () => number }) {
  const now = o.now ?? Date.now;
  const quota = async (sql: string, id: string, max: number, what: string) => {
    const n = (await pool.query<{ n: number }>(sql, [id])).rows[0]!.n;
    if (n >= max) throw new AppError('CONFLICT', `Limit reached: at most ${max} ${what} per account. Delete or reuse existing ones first.`);
  };
  const q = <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) => pool.query<T>(sql, params);
  const audit = (actor: Actor | null, action: string, targetType: string, targetId: string, details: Record<string, unknown> = {}) =>
    q('INSERT INTO audit_log (actor_id, action, target_type, target_id, details) VALUES ($1,$2,$3,$4,$5)', [actor?.id ?? null, action, targetType, targetId, JSON.stringify(details)]);

  async function loadActor(userId: string): Promise<Actor | null> {
    const { rows } = await q<{ id: string; display_name: string; handle: string | null; role: Actor['role']; status: Actor['status'] }>('SELECT id, display_name, handle, role, status FROM users WHERE id = $1', [userId]);
    const r = rows[0];
    if (!r) return null;
    let handle = r.handle;
    if (!handle) {
      const base = slugify(r.display_name).slice(0, 24) || 'player';
      for (let i = 0; i < 20 && !handle; i++) {
        const cand = i === 0 ? base : `${base}-${randomBytes(2).toString('hex')}`;
        const u = await q('UPDATE users SET handle = $2 WHERE id = $1 AND handle IS NULL AND NOT EXISTS (SELECT 1 FROM users WHERE lower(handle) = lower($2))', [r.id, cand]);
        if (u.rowCount) handle = cand;
      }
    }
    return { id: r.id, displayName: r.display_name, handle: handle!, role: r.role, status: r.status };
  }

  /** Visibility rules: who may see a game (and therefore play or fetch its versions). */
  async function canView(g: GameRow, actor: Actor | null, previewToken?: string | null): Promise<{ ok: boolean; reason?: string }> {
    const owner = actor && g.owner_id === actor.id;
    if (owner || isStaff(actor)) return { ok: true };
    if (g.visibility === 'removed') return { ok: false, reason: 'This game has been removed' };
    if (g.moderation === 'hidden') return { ok: false, reason: 'This game is unavailable while under moderation review' };
    if (g.visibility === 'private' && !(previewToken && previewToken === g.preview_token)) return { ok: false, reason: 'This game is private' };
    return { ok: true };
  }
  async function hasEntitlement(g: GameRow, actor: Actor | null) {
    if (g.price_cents === 0 || (actor && (actor.id === g.owner_id || isStaff(actor)))) return true;
    if (!actor) return false;
    const { rows } = await q('SELECT 1 FROM entitlements e JOIN products p ON p.id = e.product_id WHERE e.user_id = $1 AND p.game_id = $2 AND p.kind IN (\'paid_game\', \'premium_template\') LIMIT 1', [actor.id, g.id]);
    return rows.length > 0;
  }
  async function gameBy(idOrSlug: string): Promise<GameRow | null> {
    const { rows } = await q<GameRow>(UUID.test(idOrSlug) ? 'SELECT * FROM games WHERE id = $1' : 'SELECT * FROM games WHERE slug = $1', [idOrSlug]);
    return rows[0] ?? null;
  }
  const discoverable = `g.visibility = 'public' AND g.moderation = 'ok' AND g.current_version IS NOT NULL`;
  const cardSql = (where: string, order: string) => `
    SELECT g.*, p.spec, u.display_name AS owner_name, u.handle AS owner_handle,
      (SELECT count(*)::int FROM plays pl WHERE pl.game_id = g.id) AS plays,
      (SELECT count(*)::int FROM plays pl WHERE pl.game_id = g.id AND pl.started_at > now() - interval '7 days') AS plays_7d,
      (SELECT count(DISTINCT coalesce(pl.user_id::text, pl.guest_id))::int FROM plays pl WHERE pl.game_id = g.id) AS players,
      (SELECT round(avg(stars)::numeric, 2)::float FROM ratings r WHERE r.game_id = g.id) AS rating,
      (SELECT count(*)::int FROM ratings r WHERE r.game_id = g.id) AS ratings,
      (SELECT count(*)::int FROM favourites f WHERE f.game_id = g.id) AS favourites
    FROM games g LEFT JOIN publications p ON p.id = g.current_version LEFT JOIN users u ON u.id = g.owner_id
    WHERE ${where} ORDER BY ${order}`;
  type CardRow = GameRow & { spec: GameSpec | null; owner_name: string | null; owner_handle: string | null; plays: number; plays_7d: number; players: number; rating: number | null; ratings: number; favourites: number };
  const card = (r: CardRow) => ({
    id: r.id, slug: r.slug, title: r.title, archetype: r.archetype, category: r.category, tags: r.tags, visibility: r.visibility, moderation: r.moderation,
    featured: r.featured, editorPick: r.editor_pick, priceCents: r.price_cents, currentVersion: r.current_version, remixOf: r.remix_of_game,
    description: r.spec?.description ?? '', tagline: r.spec?.appearance?.tagline ?? null, cover: r.spec?.appearance?.cover ?? null, accent: r.spec?.appearance?.accent ?? null, theme: r.spec?.theme ?? 'violet',
    owner: r.owner_handle ? { handle: r.owner_handle, displayName: r.owner_name } : null,
    publishedAt: r.published_at?.toISOString() ?? null, updatedAt: r.updated_at.toISOString(),
    stats: { plays: r.plays, plays7d: r.plays_7d, players: r.players, rating: r.rating, ratings: r.ratings, favourites: r.favourites },
  });
  type Card = ReturnType<typeof card>;
  const cards = async (where: string, order: string, params: unknown[] = [], limit = 24, offset = 0): Promise<Card[]> =>
    (await q<CardRow>(`${cardSql(where, order)} LIMIT ${Math.min(100, Math.max(1, limit))} OFFSET ${Math.max(0, offset)}`, params)).rows.map(card);

  async function insertVersion(client: pg.PoolClient | pg.Pool, gameId: string, spec: GameSpec, ownerId: string, parent: string | null, notes: string) {
    const id = randomUUID();
    await client.query('INSERT INTO publications (id, created_at, parent_id, owner_id, schema_version, game, title, spec, game_id, notes) VALUES ($1, now(), $2, $3, $4, $5, $6, $7, $8, $9)', [id, parent, ownerId, spec.schemaVersion, spec.game, spec.title, JSON.stringify(spec), gameId, notes]);
    return id;
  }

  return {
    paymentsMode: o.paymentsMode,
    loadActor,
    /** Called after register/login: grants admin to bootstrap emails; blocks suspended accounts. */
    async onSignIn(userId: string, email: string): Promise<Actor> {
      if (o.adminEmails.includes(email.toLowerCase())) await q("UPDATE users SET role = 'admin' WHERE id = $1 AND role <> 'admin'", [userId]);
      const a = (await loadActor(userId))!;
      if (a.status === 'suspended') throw new AppError('FORBIDDEN', 'This account is suspended');
      return a;
    },

    // ---- Publishing --------------------------------------------------------------
    async createGame(actorIn: Actor | null, body: unknown) {
      const actor = requireActor(actorIn);
      const b = parse(createGameInput, body, 'game');
      await quota('SELECT count(*)::int AS n FROM games WHERE owner_id = $1', actor.id, QUOTAS.games, 'games');
      const spec: GameSpec = { ...validateSpec(b.spec), author: actor.displayName };
      let remixGame: string | null = null, parent: string | null = null;
      if (b.remixOf) {
        const { rows } = await q<{ id: string; game_id: string | null }>('SELECT id, game_id FROM publications WHERE id = $1', [b.remixOf]);
        if (!rows[0]) throw new AppError('VALIDATION_FAILED', 'Remix source not found');
        if (rows[0].game_id) { const src = (await gameBy(rows[0].game_id))!; if (!(await canView(src, actor)).ok || !(await hasEntitlement(src, actor))) throw new AppError('FORBIDDEN', 'You cannot remix this game'); remixGame = src.id; }
        parent = rows[0].id;
      }
      const id = randomUUID(), slug = `${slugify(spec.title)}-${randomBytes(3).toString('hex')}`;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('INSERT INTO games (id, slug, owner_id, title, archetype, category, tags, visibility, preview_token, remix_of_game, published_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
          [id, slug, actor.id, spec.title, spec.game, b.category ?? DEFAULT_CATEGORY[spec.game], b.tags, b.visibility, randomBytes(18).toString('base64url'), remixGame, b.visibility === 'public' ? new Date(now()) : null]);
        const v = await insertVersion(client, id, spec, actor.id, parent, b.notes || 'Initial release');
        await client.query('UPDATE games SET current_version = $2 WHERE id = $1', [id, v]);
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
      return this.manageView(actor, id);
    },
    async releaseVersion(actorIn: Actor | null, gameId: string, body: unknown) {
      const actor = requireActor(actorIn);
      const g = await gameBy(gameId);
      if (!g) throw new AppError('NOT_FOUND', 'Game not found');
      if (g.owner_id !== actor.id) throw new AppError('FORBIDDEN', 'Only the owner can release new versions');
      const b = parse(versionInput, body, 'version');
      await quota('SELECT count(*)::int AS n FROM publications WHERE game_id = $1', g.id, QUOTAS.versionsPerGame, 'versions of this game');
      const spec: GameSpec = { ...validateSpec(b.spec), author: actor.displayName };
      if (spec.game !== g.archetype) throw new AppError('VALIDATION_FAILED', `A ${g.archetype} game cannot become a ${spec.game} game; create a new game instead`);
      const v = await insertVersion(pool, g.id, spec, actor.id, g.current_version, b.notes);
      await q('UPDATE games SET current_version = $2, title = $3, updated_at = now() WHERE id = $1', [g.id, v, spec.title]);
      return this.manageView(actor, g.id);
    },
    async updateGame(actorIn: Actor | null, gameId: string, body: unknown) {
      const actor = requireActor(actorIn);
      const g = await gameBy(gameId);
      if (!g) throw new AppError('NOT_FOUND', 'Game not found');
      if (g.owner_id !== actor.id) throw new AppError('FORBIDDEN', 'Only the owner can change this game');
      if (g.visibility === 'removed') throw new AppError('FORBIDDEN', 'This game was removed');
      const b = parse(updateInput, body, 'update');
      await q(`UPDATE games SET visibility = coalesce($2, visibility), category = coalesce($3, category), tags = coalesce($4, tags), updated_at = now(),
        published_at = CASE WHEN $2 = 'public' AND published_at IS NULL THEN now() ELSE published_at END WHERE id = $1`, [g.id, b.visibility ?? null, b.category ?? null, b.tags ?? null]);
      return this.manageView(actor, g.id);
    },
    async manageView(actor: Actor, gameId: string) {
      const g = (await gameBy(gameId))!;
      const [c] = await cards('g.id = $1', 'g.id', [g.id], 1);
      return { ...c!, previewToken: g.owner_id === actor.id ? g.preview_token : undefined };
    },
    /** Version access for /api/publications/:id: game visibility and paid-access rules apply. */
    async assertVersionAccess(versionGameId: string | null, actor: Actor | null, previewToken?: string | null) {
      if (!versionGameId) return;
      const g = await gameBy(versionGameId);
      if (!g) return;
      const v = await canView(g, actor, previewToken);
      if (!v.ok) throw new AppError('NOT_FOUND', v.reason ?? 'Not found');
      if (!(await hasEntitlement(g, actor))) throw new AppError('FORBIDDEN', 'This game requires a purchase (payments are in test mode or disabled)');
    },

    // ---- Discovery -------------------------------------------------------------------
    async discover(actor: Actor | null) {
      const [featured, editorPicks, trending, recent] = await Promise.all([
        cards(`${discoverable} AND g.featured`, 'g.published_at DESC', [], 8),
        cards(`${discoverable} AND g.editor_pick`, 'g.published_at DESC', [], 8),
        cards(`${discoverable} AND EXISTS (SELECT 1 FROM plays pl WHERE pl.game_id = g.id AND pl.started_at > now() - interval '7 days')`, 'plays_7d DESC, g.published_at DESC', [], 8),
        cards(discoverable, 'g.published_at DESC', [], 12),
      ]);
      const categories = (await q<{ category: string; n: number }>(`SELECT category, count(*)::int AS n FROM games g WHERE ${discoverable} GROUP BY category ORDER BY n DESC`)).rows;
      let recommended: Card[] = [], basis: string | null = null;
      if (actor) {
        // Personalised from actual activity: categories/archetypes played or favourited, plus followed creators.
        recommended = await cards(`${discoverable} AND g.owner_id IS DISTINCT FROM $1 AND NOT EXISTS (SELECT 1 FROM plays pl WHERE pl.game_id = g.id AND pl.user_id = $1) AND (
            g.category IN (SELECT g2.category FROM plays pl JOIN games g2 ON g2.id = pl.game_id WHERE pl.user_id = $1 UNION SELECT g3.category FROM favourites f JOIN games g3 ON g3.id = f.game_id WHERE f.user_id = $1)
            OR g.archetype IN (SELECT g2.archetype FROM plays pl JOIN games g2 ON g2.id = pl.game_id WHERE pl.user_id = $1)
            OR g.owner_id IN (SELECT creator_id FROM follows WHERE follower_id = $1))`, 'plays_7d DESC, g.published_at DESC', [actor.id], 8);
        basis = 'Based on games you played or favourited and creators you follow';
      }
      return { featured, editorPicks, trending, recent, categories, recommended, recommendationBasis: basis };
    },
    async search(params: URLSearchParams) {
      const s = parse(z.object({ q: z.string().trim().max(80).default(''), category: z.enum(CATEGORIES).optional(), archetype: z.enum(['city', 'arcade', 'wars']).optional(), sort: z.enum(['trending', 'new', 'rating', 'plays']).default('new'), page: z.coerce.number().int().min(0).max(100).default(0) }), Object.fromEntries(params), 'search');
      const where = [discoverable]; const args: unknown[] = [];
      if (s.q) { args.push(s.q); where.push(`(to_tsvector('simple', g.title || ' ' || array_to_string(g.tags, ' ')) @@ plainto_tsquery('simple', $${args.length}) OR g.title ILIKE '%' || $${args.length} || '%')`); }
      if (s.category) { args.push(s.category); where.push(`g.category = $${args.length}`); }
      if (s.archetype) { args.push(s.archetype); where.push(`g.archetype = $${args.length}`); }
      const order = { trending: 'plays_7d DESC, g.published_at DESC', new: 'g.published_at DESC', rating: 'rating DESC NULLS LAST, ratings DESC', plays: 'plays DESC' }[s.sort];
      return { query: s, results: await cards(where.join(' AND '), order, args, 24, s.page * 24) };
    },

    // ---- Game details ------------------------------------------------------------------
    async details(slugOrId: string, actor: Actor | null, previewToken?: string | null) {
      const g = await gameBy(slugOrId);
      if (!g) throw new AppError('NOT_FOUND', 'Game not found');
      const v = await canView(g, actor, previewToken);
      if (!v.ok) throw new AppError('NOT_FOUND', v.reason ?? 'Not found');
      const [c] = await cards('g.id = $1', 'g.id', [g.id], 1);
      const spec = (await q<{ spec: GameSpec }>('SELECT spec FROM publications WHERE id = $1', [g.current_version])).rows[0]?.spec;
      const def = spec ? gameRegistry[spec.game] : null;
      const versions = (await q<{ id: string; created_at: Date; notes: string; title: string }>('SELECT id, created_at, notes, title FROM publications WHERE game_id = $1 ORDER BY created_at DESC', [g.id])).rows.map((r) => ({ id: r.id, createdAt: r.created_at.toISOString(), notes: r.notes, title: r.title }));
      const s = (await q<{ started: number; finished: number; wins: number; avg_score: number | null; avg_ms: number | null; players: number; members: number }>(`SELECT count(*)::int AS started, count(ended_at)::int AS finished, count(*) FILTER (WHERE outcome = 'won')::int AS wins,
        round(avg(score))::float AS avg_score, round(avg(duration_ms))::float AS avg_ms, count(DISTINCT coalesce(user_id::text, guest_id))::int AS players, count(DISTINCT user_id)::int AS members FROM plays WHERE game_id = $1`, [g.id])).rows[0]!;
      const dist = (await q<{ stars: number; n: number }>('SELECT stars, count(*)::int AS n FROM ratings WHERE game_id = $1 GROUP BY stars', [g.id])).rows;
      const comments = (await q<{ id: string; body: string; hidden: boolean; created_at: Date; user_id: string; display_name: string; handle: string }>(`SELECT c.id, c.body, c.hidden, c.created_at, c.user_id, u.display_name, u.handle FROM comments c JOIN users u ON u.id = c.user_id WHERE c.game_id = $1 ${isStaff(actor) ? '' : 'AND (NOT c.hidden OR c.user_id = $2)'} ORDER BY c.created_at DESC LIMIT 100`, isStaff(actor) ? [g.id] : [g.id, actor?.id ?? null])).rows
        .map((r) => ({ id: r.id, body: r.body, hidden: r.hidden, createdAt: r.created_at.toISOString(), author: { handle: r.handle, displayName: r.display_name }, mine: r.user_id === actor?.id }));
      const related = await cards(`${discoverable} AND g.id <> $1 AND (g.category = $2 OR g.archetype = $3)`, 'plays DESC, g.published_at DESC', [g.id, g.category, g.archetype], 4);
      const products = (await q<{ id: string; kind: string; title: string; price_cents: number; description: string }>('SELECT id, kind, title, price_cents, description FROM products WHERE game_id = $1 AND active', [g.id])).rows;
      let me = null;
      if (actor) {
        const [r, f, fo, ent] = await Promise.all([
          q<{ stars: number }>('SELECT stars FROM ratings WHERE user_id = $1 AND game_id = $2', [actor.id, g.id]),
          q('SELECT 1 FROM favourites WHERE user_id = $1 AND game_id = $2', [actor.id, g.id]),
          g.owner_id ? q('SELECT 1 FROM follows WHERE follower_id = $1 AND creator_id = $2', [actor.id, g.owner_id]) : Promise.resolve({ rows: [] }),
          hasEntitlement(g, actor),
        ]);
        me = { rating: r.rows[0]?.stars ?? null, favourite: f.rows.length > 0, followsCreator: fo.rows.length > 0, isOwner: g.owner_id === actor.id, canModerate: isStaff(actor), entitled: ent };
      }
      const integrations = spec ? spec.rules.map((r) => ({ target: r.target, label: def!.parameters.find((p) => p.id === r.target)?.label ?? r.target, marketRole: def!.parameters.find((p) => p.id === r.target)?.marketRole ?? '', source: 'object' in r ? builtinObject(r.object)?.name ?? spec.objects?.find((x) => x.id === r.object)?.name ?? r.object : `${r.asset} ${r.metric}` })) : [];
      const graphInputs = spec?.graph?.nodes.filter((n) => n.type === 'market' || n.type === 'marketChange').map((n) => builtinObject(String(n.params.object))?.name ?? String(n.params.object)) ?? [];
      // Remix attribution: name and link the source game and its creator (only if the source is still viewable).
      let remixSource: { slug: string; title: string; owner: { handle: string; displayName: string } | null } | null = null;
      if (g.remix_of_game) {
        const src = await gameBy(g.remix_of_game);
        if (src && (await canView(src, actor, null)).ok) {
          const o = src.owner_id ? (await q<{ handle: string; display_name: string }>('SELECT handle, display_name FROM users WHERE id = $1', [src.owner_id])).rows[0] : undefined;
          remixSource = { slug: src.slug, title: src.title, owner: o ? { handle: o.handle, displayName: o.display_name } : null };
        }
      }
      return {
        remixSource,
        ...c!, spec, instructions: def?.tutorial ?? [], integrations, ruleInputs: [...new Set(graphInputs)], rulesCount: spec?.graph?.nodes.length ?? 0,
        versions, stats: { ...c!.stats, sessionsStarted: s.started, sessionsFinished: s.finished, wins: s.wins, winRate: s.finished ? Math.round((s.wins / s.finished) * 1000) / 10 : null, avgScore: s.avg_score, avgDurationSec: s.avg_ms === null ? null : Math.round(s.avg_ms / 1000), uniquePlayers: s.players, memberPlayers: s.members, ratingDistribution: Object.fromEntries([1, 2, 3, 4, 5].map((k) => [k, dist.find((d) => d.stars === k)?.n ?? 0])) },
        comments, related, products, me, moderationNotice: g.moderation === 'hidden' ? 'Hidden by moderators — only you and staff can see it.' : g.visibility === 'private' ? 'Private — only you and people with the preview link can see it.' : null,
        previewToken: actor && g.owner_id === actor.id ? g.preview_token : undefined,
      };
    },

    // ---- Plays (real analytics) -----------------------------------------------------------
    async startPlay(actor: Actor | null, guestId: string | null, versionId: string, previewToken?: string | null) {
      if (!UUID.test(versionId)) throw new AppError('NOT_FOUND', 'Version not found');
      const { rows } = await q<{ game_id: string | null }>('SELECT game_id FROM publications WHERE id = $1', [versionId]);
      if (!rows[0]) throw new AppError('NOT_FOUND', 'Version not found');
      if (!rows[0].game_id) return { playId: null, tracked: false };
      const g = (await gameBy(rows[0].game_id))!;
      if (!(await canView(g, actor, previewToken)).ok) throw new AppError('NOT_FOUND', 'Game not available');
      if (!(await hasEntitlement(g, actor))) throw new AppError('FORBIDDEN', 'This game requires a purchase');
      const id = randomUUID();
      await q('INSERT INTO plays (id, game_id, version_id, user_id, guest_id) VALUES ($1,$2,$3,$4,$5)', [id, g.id, versionId, actor?.id ?? null, actor ? null : guestId]);
      return { playId: id, tracked: true };
    },
    async finishPlay(actor: Actor | null, guestId: string | null, playId: string, body: unknown) {
      const b = parse(z.object({ outcome: z.enum(['won', 'lost']), score: z.number().int().min(0).max(10_000_000), durationMs: z.number().int().min(0) }), body, 'play result');
      if (!UUID.test(playId)) throw new AppError('NOT_FOUND', 'Play not found');
      const { rows } = await q<{ user_id: string | null; guest_id: string | null; ended_at: Date | null; started_at: Date }>('SELECT user_id, guest_id, ended_at, started_at FROM plays WHERE id = $1', [playId]);
      const p = rows[0];
      if (!p || (p.user_id ? p.user_id !== actor?.id : p.guest_id !== guestId)) throw new AppError('NOT_FOUND', 'Play not found');
      if (p.ended_at) throw new AppError('CONFLICT', 'This play was already recorded');
      // Duration is bounded by wall-clock time since the start (no inflated engagement).
      const maxMs = Math.max(0, now() - p.started_at.getTime());
      await q('UPDATE plays SET ended_at = now(), outcome = $2, score = $3, duration_ms = $4 WHERE id = $1', [playId, b.outcome, b.score, Math.min(b.durationMs, maxMs)]);
      return { recorded: true };
    },

    // ---- Community -----------------------------------------------------------------------------
    async rate(actorIn: Actor | null, gameId: string, body: unknown) {
      const actor = requireActor(actorIn);
      const { stars } = parse(z.object({ stars: z.number().int().min(1).max(5) }), body, 'rating');
      const g = await gameBy(gameId); if (!g || !(await canView(g, actor)).ok) throw new AppError('NOT_FOUND', 'Game not found');
      if (g.owner_id === actor.id) throw new AppError('FORBIDDEN', 'You cannot rate your own game');
      const played = await q('SELECT 1 FROM plays WHERE user_id = $1 AND game_id = $2 LIMIT 1', [actor.id, g.id]);
      if (!played.rows.length) throw new AppError('FORBIDDEN', 'Play the game before rating it');
      await q('INSERT INTO ratings (user_id, game_id, stars) VALUES ($1,$2,$3) ON CONFLICT (user_id, game_id) DO UPDATE SET stars = $3, updated_at = now()', [actor.id, g.id, stars]);
      return { stars };
    },
    async comment(actorIn: Actor | null, gameId: string, body: unknown) {
      const actor = requireActor(actorIn);
      const { text } = parse(z.object({ text: z.string().trim().min(1).max(1000) }), body, 'comment');
      const g = await gameBy(gameId); if (!g || !(await canView(g, actor)).ok) throw new AppError('NOT_FOUND', 'Game not found');
      const id = randomUUID();
      await q('INSERT INTO comments (id, game_id, user_id, body) VALUES ($1,$2,$3,$4)', [id, g.id, actor.id, text]);
      return { id };
    },
    async deleteComment(actorIn: Actor | null, commentId: string) {
      const actor = requireActor(actorIn);
      if (!UUID.test(commentId)) throw new AppError('NOT_FOUND', 'Comment not found');
      const { rows } = await q<{ user_id: string; owner_id: string | null }>('SELECT c.user_id, g.owner_id FROM comments c JOIN games g ON g.id = c.game_id WHERE c.id = $1', [commentId]);
      if (!rows[0]) throw new AppError('NOT_FOUND', 'Comment not found');
      if (rows[0].user_id !== actor.id && !isStaff(actor)) throw new AppError('FORBIDDEN', 'You can only delete your own comments');
      await q('DELETE FROM comments WHERE id = $1', [commentId]);
      if (rows[0].user_id !== actor.id) await audit(actor, 'comment.delete', 'comment', commentId);
      return { deleted: true };
    },
    async toggleFavourite(actorIn: Actor | null, gameId: string, on: boolean) {
      const actor = requireActor(actorIn);
      const g = await gameBy(gameId); if (!g || !(await canView(g, actor)).ok) throw new AppError('NOT_FOUND', 'Game not found');
      if (on) await q('INSERT INTO favourites (user_id, game_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [actor.id, g.id]);
      else await q('DELETE FROM favourites WHERE user_id = $1 AND game_id = $2', [actor.id, g.id]);
      return { favourite: on };
    },
    async toggleFollow(actorIn: Actor | null, handle: string, on: boolean) {
      const actor = requireActor(actorIn);
      const { rows } = await q<{ id: string }>('SELECT id FROM users WHERE lower(handle) = lower($1)', [handle]);
      if (!rows[0]) throw new AppError('NOT_FOUND', 'Creator not found');
      if (rows[0].id === actor.id) throw new AppError('VALIDATION_FAILED', 'You cannot follow yourself');
      if (on) await q('INSERT INTO follows (follower_id, creator_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [actor.id, rows[0].id]);
      else await q('DELETE FROM follows WHERE follower_id = $1 AND creator_id = $2', [actor.id, rows[0].id]);
      return { following: on };
    },
    async createCollection(actorIn: Actor | null, body: unknown) {
      const actor = requireActor(actorIn);
      const b = parse(z.object({ title: z.string().trim().min(1).max(80), public: z.boolean().default(true) }), body, 'collection');
      await quota('SELECT count(*)::int AS n FROM collections WHERE owner_id = $1', actor.id, QUOTAS.collections, 'collections');
      const id = randomUUID();
      await q('INSERT INTO collections (id, owner_id, title, public) VALUES ($1,$2,$3,$4)', [id, actor.id, b.title, b.public]);
      return { id, title: b.title, public: b.public };
    },
    async collectionItem(actorIn: Actor | null, collectionId: string, gameId: string, on: boolean) {
      const actor = requireActor(actorIn);
      if (!UUID.test(collectionId)) throw new AppError('NOT_FOUND', 'Collection not found');
      const c = await q<{ owner_id: string }>('SELECT owner_id FROM collections WHERE id = $1', [collectionId]);
      if (!c.rows[0]) throw new AppError('NOT_FOUND', 'Collection not found');
      if (c.rows[0].owner_id !== actor.id) throw new AppError('FORBIDDEN', 'Not your collection');
      const g = await gameBy(gameId); if (!g || !(await canView(g, actor)).ok) throw new AppError('NOT_FOUND', 'Game not found');
      if (on) await q('INSERT INTO collection_items (collection_id, game_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [collectionId, g.id]);
      else await q('DELETE FROM collection_items WHERE collection_id = $1 AND game_id = $2', [collectionId, g.id]);
      return { ok: true };
    },
    async report(actorIn: Actor | null, body: unknown) {
      const actor = requireActor(actorIn);
      const b = parse(z.object({ targetType: z.enum(['game', 'comment', 'user']), targetId: z.string().regex(UUID), reason: z.enum(REPORT_REASONS), details: z.string().trim().max(1000).default('') }), body, 'report');
      const table = { game: 'games', comment: 'comments', user: 'users' }[b.targetType];
      if (!(await q(`SELECT 1 FROM ${table} WHERE id = $1`, [b.targetId])).rows.length) throw new AppError('NOT_FOUND', 'Reported item not found');
      const dup = await q("SELECT 1 FROM reports WHERE reporter_id = $1 AND target_id = $2 AND status = 'open'", [actor.id, b.targetId]);
      if (dup.rows.length) throw new AppError('CONFLICT', 'You already reported this; moderators will review it');
      const id = randomUUID();
      await q('INSERT INTO reports (id, reporter_id, target_type, target_id, reason, details) VALUES ($1,$2,$3,$4,$5,$6)', [id, actor.id, b.targetType, b.targetId, b.reason, b.details]);
      return { id, status: 'open' };
    },

    // ---- Profiles ----------------------------------------------------------------------------
    async facts(userId: string): Promise<ActivityFacts> {
      const r = (await q<ActivityFacts & { archetypes: string[] }>(`SELECT
        (SELECT count(*)::int FROM plays WHERE user_id = $1) AS plays,
        (SELECT count(*)::int FROM plays WHERE user_id = $1 AND outcome = 'won') AS wins,
        (SELECT count(DISTINCT game_id)::int FROM plays WHERE user_id = $1) AS "distinctGames",
        (SELECT coalesce(array_agg(DISTINCT g.archetype), '{}') FROM plays p JOIN games g ON g.id = p.game_id WHERE p.user_id = $1) AS archetypes,
        (SELECT count(*)::int FROM scores WHERE user_id = $1) AS "verifiedScores",
        (SELECT count(*)::int FROM games WHERE owner_id = $1 AND visibility = 'public') AS "publicGames",
        (SELECT count(*)::int FROM games WHERE owner_id = $1 AND remix_of_game IS NOT NULL AND visibility = 'public') AS remixes,
        (SELECT count(*)::int FROM ratings WHERE user_id = $1) AS ratings,
        (SELECT count(*)::int FROM comments WHERE user_id = $1) AS comments,
        (SELECT count(*)::int FROM follows WHERE creator_id = $1) AS followers`, [userId])).rows[0]!;
      return r;
    },
    async me(actorIn: Actor | null) {
      const actor = requireActor(actorIn);
      const facts = await this.facts(actor.id);
      const recent = (await q<{ id: string; started_at: Date; outcome: string | null; score: number | null; duration_ms: number | null; slug: string; title: string; archetype: string }>(`SELECT p.id, p.started_at, p.outcome, p.score, p.duration_ms, g.slug, g.title, g.archetype FROM plays p JOIN games g ON g.id = p.game_id WHERE p.user_id = $1 ORDER BY p.started_at DESC LIMIT 30`, [actor.id])).rows
        .map((r) => ({ id: r.id, startedAt: r.started_at.toISOString(), outcome: r.outcome, score: r.score, durationSec: r.duration_ms === null ? null : Math.round(r.duration_ms / 1000), game: { slug: r.slug, title: r.title, archetype: r.archetype } }));
      const favourites = await cards(`g.id IN (SELECT game_id FROM favourites WHERE user_id = $1) AND g.visibility <> 'removed'`, 'g.title', [actor.id], 50);
      const following = (await q<{ handle: string; display_name: string; games: number }>(`SELECT u.handle, u.display_name, (SELECT count(*)::int FROM games g WHERE g.owner_id = u.id AND ${discoverable}) AS games FROM follows f JOIN users u ON u.id = f.creator_id WHERE f.follower_id = $1 ORDER BY u.display_name`, [actor.id])).rows.map((r) => ({ handle: r.handle, displayName: r.display_name, games: r.games }));
      const scores = (await q<{ id: string; score: number; outcome: string; created_at: Date; challenge_id: string; game: string }>('SELECT id, score, outcome, created_at, challenge_id, game FROM scores WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30', [actor.id])).rows.map((r) => ({ id: r.id, score: r.score, outcome: r.outcome, createdAt: r.created_at.toISOString(), challengeId: r.challenge_id, game: r.game }));
      const collections = (await q<{ id: string; title: string; public: boolean; n: number }>('SELECT c.id, c.title, c.public, (SELECT count(*)::int FROM collection_items i WHERE i.collection_id = c.id) AS n FROM collections c WHERE c.owner_id = $1 ORDER BY c.created_at', [actor.id])).rows;
      const cosmetics = (await q<{ title: string; created_at: Date }>("SELECT p.title, e.created_at FROM entitlements e JOIN products p ON p.id = e.product_id WHERE e.user_id = $1 AND p.kind = 'cosmetic'", [actor.id])).rows.map((r) => ({ title: r.title, acquiredAt: r.created_at.toISOString() }));
      const bio = (await q<{ bio: string; created_at: Date }>('SELECT bio, created_at FROM users WHERE id = $1', [actor.id])).rows[0]!;
      return { profile: { ...actor, bio: bio.bio, joinedAt: bio.created_at.toISOString() }, achievements: ACHIEVEMENTS.map((a) => ({ id: a.id, label: a.label, description: a.description, earned: a.earned(facts) })), facts, recent, favourites, following, scores, collections, cosmetics };
    },
    async updateProfile(actorIn: Actor | null, body: unknown) {
      const actor = requireActor(actorIn);
      const b = parse(z.object({ bio: z.string().trim().max(280).optional(), displayName: z.string().trim().min(1).max(40).optional() }), body, 'profile');
      await q('UPDATE users SET bio = coalesce($2, bio), display_name = coalesce($3, display_name) WHERE id = $1', [actor.id, b.bio ?? null, b.displayName ?? null]);
      return (await loadActor(actor.id))!;
    },
    async profile(handle: string, actor: Actor | null) {
      const { rows } = await q<{ id: string; display_name: string; handle: string; bio: string; created_at: Date; status: string }>('SELECT id, display_name, handle, bio, created_at, status FROM users WHERE lower(handle) = lower($1)', [handle]);
      const u = rows[0];
      if (!u) throw new AppError('NOT_FOUND', 'Profile not found');
      const games = await cards(`g.owner_id = $1 AND ${discoverable}`, 'g.published_at DESC', [u.id], 50);
      const remixedBy = (await q<{ n: number }>(`SELECT count(*)::int AS n FROM games r JOIN games src ON src.id = r.remix_of_game WHERE src.owner_id = $1 AND r.owner_id IS DISTINCT FROM $1 AND r.visibility = 'public'`, [u.id])).rows[0]!.n;
      const stats = (await q<{ followers: number; following: number; plays: number; rating: number | null; ratings: number }>(`SELECT
        (SELECT count(*)::int FROM follows WHERE creator_id = $1) AS followers, (SELECT count(*)::int FROM follows WHERE follower_id = $1) AS following,
        (SELECT count(*)::int FROM plays p JOIN games g ON g.id = p.game_id WHERE g.owner_id = $1) AS plays,
        (SELECT round(avg(r.stars)::numeric, 2)::float FROM ratings r JOIN games g ON g.id = r.game_id WHERE g.owner_id = $1) AS rating,
        (SELECT count(*)::int FROM ratings r JOIN games g ON g.id = r.game_id WHERE g.owner_id = $1) AS ratings`, [u.id])).rows[0]!;
      const collections = (await q<{ id: string; title: string }>('SELECT id, title FROM collections WHERE owner_id = $1 AND public ORDER BY created_at', [u.id])).rows;
      const portfolio = await Promise.all(collections.map(async (c) => ({ ...c, games: await cards(`g.id IN (SELECT game_id FROM collection_items WHERE collection_id = $1) AND ${discoverable}`, 'g.title', [c.id], 50) })));
      const following = actor ? (await q('SELECT 1 FROM follows WHERE follower_id = $1 AND creator_id = $2', [actor.id, u.id])).rows.length > 0 : false;
      return { handle: u.handle, displayName: u.display_name, bio: u.bio, joinedAt: u.created_at.toISOString(), suspended: u.status === 'suspended', games, remixes: games.filter((g) => g.remixOf), remixedBy, stats, portfolio, following, isMe: actor?.id === u.id };
    },

    // ---- Creator dashboard -------------------------------------------------------------------
    async dashboard(actorIn: Actor | null) {
      const actor = requireActor(actorIn);
      const games = await cards(`g.owner_id = $1 AND g.visibility <> 'removed'`, 'g.updated_at DESC', [actor.id], 100);
      const ids = games.map((g) => g.id);
      const perGame = ids.length ? (await q<{ game_id: string; started: number; finished: number; wins: number; avg_ms: number | null; players: number; returning: number; comments: number; versions: number }>(`
        SELECT g.id AS game_id,
          (SELECT count(*)::int FROM plays p WHERE p.game_id = g.id) AS started,
          (SELECT count(ended_at)::int FROM plays p WHERE p.game_id = g.id) AS finished,
          (SELECT count(*)::int FROM plays p WHERE p.game_id = g.id AND outcome = 'won') AS wins,
          (SELECT round(avg(duration_ms))::float FROM plays p WHERE p.game_id = g.id) AS avg_ms,
          (SELECT count(DISTINCT coalesce(user_id::text, guest_id))::int FROM plays p WHERE p.game_id = g.id) AS players,
          (SELECT count(*)::int FROM (SELECT coalesce(user_id::text, guest_id) AS who FROM plays p WHERE p.game_id = g.id GROUP BY 1 HAVING count(DISTINCT date_trunc('day', started_at)) >= 2) r) AS returning,
          (SELECT count(*)::int FROM comments c WHERE c.game_id = g.id) AS comments,
          (SELECT count(*)::int FROM publications v WHERE v.game_id = g.id) AS versions
        FROM games g WHERE g.id = ANY($1)`, [ids])).rows : [];
      const daily = ids.length ? (await q<{ game_id: string; day: string; n: number }>(`SELECT game_id, to_char(date_trunc('day', started_at), 'YYYY-MM-DD') AS day, count(*)::int AS n FROM plays WHERE game_id = ANY($1) AND started_at > now() - interval '14 days' GROUP BY 1, 2 ORDER BY 2`, [ids])).rows : [];
      const drafts = (await q<{ id: string; title: string; updated_at: Date }>('SELECT id, title, updated_at FROM drafts WHERE owner_id = $1 ORDER BY updated_at DESC', [actor.id])).rows.map((d) => ({ id: d.id, title: d.title, updatedAt: d.updated_at.toISOString() }));
      const earnings = (await q<{ kind: string; mode: string; n: number; gross: number; creator: number; platform: number; lamports: string | null }>("SELECT kind, mode, count(*)::int AS n, sum(amount_cents)::int AS gross, sum(creator_cents)::int AS creator, sum(platform_cents)::int AS platform, sum(lamports)::text AS lamports FROM orders WHERE creator_id = $1 GROUP BY kind, mode", [actor.id])).rows;
      const followers = (await q<{ n: number }>('SELECT count(*)::int AS n FROM follows WHERE creator_id = $1', [actor.id])).rows[0]!.n;
      return {
        followers, drafts, paymentsMode: o.paymentsMode,
        earnings: { mode: o.paymentsMode, note: o.paymentsMode === 'test' ? 'TEST MODE — simulated orders, no money moved.' : o.paymentsMode === 'devnet' ? 'DEVNET — demonstration payments verified on Solana devnet. Devnet SOL has no monetary value.' : 'Payments are disabled. No earnings can accrue.', byKind: earnings },
        games: games.map((g) => {
          const m = perGame.find((x) => x.game_id === g.id)!;
          return { ...g, analytics: {
            sessionsStarted: m.started, sessionsFinished: m.finished, completionRate: m.started ? Math.round((m.finished / m.started) * 1000) / 10 : null, winRate: m.finished ? Math.round((m.wins / m.finished) * 1000) / 10 : null,
            avgSessionSec: m.avg_ms === null ? null : Math.round(m.avg_ms / 1000), uniquePlayers: m.players, returningPlayers: m.returning, retentionRate: m.players ? Math.round((m.returning / m.players) * 1000) / 10 : null,
            comments: m.comments, versions: m.versions, daily: daily.filter((d) => d.game_id === g.id).map((d) => ({ day: d.day, plays: d.n })),
          } };
        }),
      };
    },
    async saveDraft(actorIn: Actor | null, id: string, body: unknown) {
      const actor = requireActor(actorIn);
      if (!/^[a-z0-9]{6,40}$/i.test(id)) throw new AppError('VALIDATION_FAILED', 'Invalid draft id');
      const b = parse(z.object({ title: z.string().trim().min(1).max(80), spec: z.record(z.string(), z.unknown()), project: z.object({ parent: z.string().max(100).nullable().optional(), parentTitle: z.string().max(200).optional(), gameId: z.string().max(100).optional(), gameSlug: z.string().max(150).optional(), publishedId: z.string().max(100).optional(), guided: z.literal('liquidity').optional() }).default({}) }), body, 'draft');
      const count = (await q<{ n: number }>('SELECT count(*)::int AS n FROM drafts WHERE owner_id = $1', [actor.id])).rows[0]!.n;
      if (count >= 200 && !(await q('SELECT 1 FROM drafts WHERE owner_id = $1 AND id = $2', [actor.id, id])).rowCount) throw new AppError('STORAGE_LIMIT', 'Draft limit reached (200)');
      await q('INSERT INTO drafts (id, owner_id, title, spec, project) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (owner_id, id) DO UPDATE SET title = $3, spec = $4, project = $5, updated_at = now()', [id, actor.id, b.title, JSON.stringify(b.spec), JSON.stringify(b.project)]);
      return { id, saved: true };
    },
    async drafts(actorIn: Actor | null) {
      const actor = requireActor(actorIn);
      return (await q<{ id: string; title: string; spec: unknown; project: Record<string, unknown>; updated_at: Date }>('SELECT id, title, spec, project, updated_at FROM drafts WHERE owner_id = $1 ORDER BY updated_at DESC', [actor.id])).rows.map((d) => ({ id: d.id, title: d.title, spec: d.spec, project: d.project, updatedAt: d.updated_at.toISOString() }));
    },
    async deleteDraft(actorIn: Actor | null, id: string) { const actor = requireActor(actorIn); await q('DELETE FROM drafts WHERE owner_id = $1 AND id = $2', [actor.id, id]); return { deleted: true }; },

    // ---- Moderation & administration ------------------------------------------------------------
    async queue(actorIn: Actor | null) {
      const actor = requireActor(actorIn);
      if (!isStaff(actor)) throw new AppError('FORBIDDEN', 'Moderators only');
      const reports = (await q<{ id: string; target_type: string; target_id: string; reason: string; details: string; created_at: Date; reporter: string | null }>(`SELECT r.id, r.target_type, r.target_id, r.reason, r.details, r.created_at, u.handle AS reporter FROM reports r LEFT JOIN users u ON u.id = r.reporter_id WHERE r.status = 'open' ORDER BY r.created_at`)).rows;
      const enriched = await Promise.all(reports.map(async (r) => {
        let target: Record<string, unknown> = {};
        if (r.target_type === 'game') target = (await q('SELECT slug, title, moderation, visibility FROM games WHERE id = $1', [r.target_id])).rows[0] ?? {};
        if (r.target_type === 'comment') target = (await q('SELECT c.body, c.hidden, g.slug FROM comments c JOIN games g ON g.id = c.game_id WHERE c.id = $1', [r.target_id])).rows[0] ?? {};
        if (r.target_type === 'user') target = (await q('SELECT handle, display_name, status FROM users WHERE id = $1', [r.target_id])).rows[0] ?? {};
        return { id: r.id, targetType: r.target_type, targetId: r.target_id, reason: r.reason, details: r.details, createdAt: r.created_at.toISOString(), reporter: r.reporter, target };
      }));
      const log = (await q<{ action: string; target_type: string; target_id: string; created_at: Date; actor: string | null; details: unknown }>('SELECT a.action, a.target_type, a.target_id, a.created_at, u.handle AS actor, a.details FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.id DESC LIMIT 50')).rows.map((r) => ({ ...r, created_at: r.created_at.toISOString() }));
      const counts = (await q<{ users: number; games: number; plays: number; open: number }>(`SELECT (SELECT count(*)::int FROM users) AS users, (SELECT count(*)::int FROM games WHERE visibility = 'public') AS games, (SELECT count(*)::int FROM plays) AS plays, (SELECT count(*)::int FROM reports WHERE status = 'open') AS open`)).rows[0]!;
      return { reports: enriched, log, counts, role: actor.role };
    },
    async resolveReport(actorIn: Actor | null, reportId: string, body: unknown) {
      const actor = requireActor(actorIn);
      if (!isStaff(actor)) throw new AppError('FORBIDDEN', 'Moderators only');
      const b = parse(z.object({ action: z.enum(['dismiss', 'hide_game', 'hide_comment', 'suspend_user']), note: z.string().trim().max(500).default('') }), body, 'resolution');
      if (!UUID.test(reportId)) throw new AppError('NOT_FOUND', 'Report not found');
      const r = (await q<{ target_type: string; target_id: string; status: string }>('SELECT target_type, target_id, status FROM reports WHERE id = $1', [reportId])).rows[0];
      if (!r) throw new AppError('NOT_FOUND', 'Report not found');
      if (r.status !== 'open') throw new AppError('CONFLICT', 'Report already resolved');
      const expect = { hide_game: 'game', hide_comment: 'comment', suspend_user: 'user', dismiss: r.target_type }[b.action];
      if (expect !== r.target_type) throw new AppError('VALIDATION_FAILED', `Action ${b.action} does not apply to a ${r.target_type}`);
      if (b.action === 'suspend_user') await this.setUserStatus(actor, r.target_id, 'suspended');
      if (b.action === 'hide_game') await this.moderateGame(actor, r.target_id, 'hidden');
      if (b.action === 'hide_comment') { await q('UPDATE comments SET hidden = true WHERE id = $1', [r.target_id]); await audit(actor, 'comment.hide', 'comment', r.target_id); }
      await q("UPDATE reports SET status = $2, resolved_by = $3, resolved_at = now(), resolution = $4 WHERE id = $1", [reportId, b.action === 'dismiss' ? 'dismissed' : 'actioned', actor.id, b.note || b.action]);
      // Close other open reports about the same target with the same outcome.
      await q("UPDATE reports SET status = $2, resolved_by = $3, resolved_at = now(), resolution = 'resolved with duplicate' WHERE target_id = $1 AND status = 'open'", [r.target_id, b.action === 'dismiss' ? 'dismissed' : 'actioned', actor.id]);
      await audit(actor, `report.${b.action}`, 'report', reportId, { note: b.note });
      return { resolved: true };
    },
    async moderateGame(actorIn: Actor | null, gameId: string, state: 'ok' | 'hidden') {
      const actor = requireActor(actorIn);
      if (!isStaff(actor)) throw new AppError('FORBIDDEN', 'Moderators only');
      const u = await q('UPDATE games SET moderation = $2, updated_at = now() WHERE id = $1', [gameId, state]);
      if (!u.rowCount) throw new AppError('NOT_FOUND', 'Game not found');
      await audit(actor, state === 'hidden' ? 'game.hide' : 'game.unhide', 'game', gameId);
      return { moderation: state };
    },
    async curate(actorIn: Actor | null, gameId: string, body: unknown) {
      const actor = requireActor(actorIn);
      if (actor.role !== 'admin') throw new AppError('FORBIDDEN', 'Administrators only');
      const b = parse(z.object({ featured: z.boolean().optional(), editorPick: z.boolean().optional() }), body, 'curation');
      const u = await q('UPDATE games SET featured = coalesce($2, featured), editor_pick = coalesce($3, editor_pick) WHERE id = $1', [gameId, b.featured ?? null, b.editorPick ?? null]);
      if (!u.rowCount) throw new AppError('NOT_FOUND', 'Game not found');
      await audit(actor, 'game.curate', 'game', gameId, b);
      return b;
    },
    async setUserStatus(actorIn: Actor | null, userId: string, status: 'active' | 'suspended') {
      const actor = requireActor(actorIn);
      if (!isStaff(actor)) throw new AppError('FORBIDDEN', 'Moderators only');
      const target = (await q<{ role: string }>('SELECT role FROM users WHERE id = $1', [userId])).rows[0];
      if (!target) throw new AppError('NOT_FOUND', 'User not found');
      if (target.role !== 'player' && actor.role !== 'admin') throw new AppError('FORBIDDEN', 'Only administrators can suspend staff');
      if (userId === actor.id) throw new AppError('VALIDATION_FAILED', 'You cannot change your own status');
      await q('UPDATE users SET status = $2 WHERE id = $1', [userId, status]);
      if (status === 'suspended') await q('DELETE FROM sessions WHERE user_id = $1', [userId]);
      await audit(actor, `user.${status === 'suspended' ? 'suspend' : 'reinstate'}`, 'user', userId);
      return { status };
    },
    async setRole(actorIn: Actor | null, handle: string, body: unknown) {
      const actor = requireActor(actorIn);
      if (actor.role !== 'admin') throw new AppError('FORBIDDEN', 'Administrators only');
      const { role } = parse(z.object({ role: z.enum(['player', 'moderator', 'admin']) }), body, 'role');
      const u = await q<{ id: string }>('UPDATE users SET role = $2 WHERE lower(handle) = lower($1) RETURNING id', [handle, role]);
      if (!u.rows[0]) throw new AppError('NOT_FOUND', 'User not found');
      await audit(actor, 'user.role', 'user', u.rows[0].id, { role });
      return { role };
    },

    // ---- Account deletion ------------------------------------------------------------------------
    async deleteAccount(actorIn: Actor | null, body: unknown) {
      const actor = requireActor(actorIn);
      const { password, confirm } = parse(z.object({ password: z.string().max(200), confirm: z.literal('DELETE') }), body, 'deletion request');
      const u = (await q<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [actor.id])).rows[0]!;
      if (!(await verifyPassword(password, u.password_hash))) throw new AppError('UNAUTHENTICATED', 'Password is incorrect');
      void confirm;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // Owned games leave public view; versions stay immutable but lose their owner link.
        await client.query("UPDATE games SET visibility = 'removed', owner_id = NULL, updated_at = now() WHERE owner_id = $1", [actor.id]);
        await client.query("UPDATE scores SET user_id = NULL, player_name = 'Deleted player' WHERE user_id = $1", [actor.id]);
        await client.query('UPDATE publications SET owner_id = NULL WHERE owner_id = $1', [actor.id]);
        await client.query("INSERT INTO audit_log (actor_id, action, target_type, target_id, details) VALUES (NULL, 'user.delete', 'user', $1, '{}')", [actor.id]);
        // Cascades remove sessions, ratings, comments, favourites, follows, collections, drafts, entitlements; plays lose user_id.
        await client.query('DELETE FROM users WHERE id = $1', [actor.id]);
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
      return { deleted: true };
    },

    // ---- Marketplace ---------------------------------------------------------------------------
    async products() {
      return (await q<{ id: string; kind: string; title: string; description: string; price_cents: number; handle: string; display_name: string; slug: string | null }>(`SELECT p.id, p.kind, p.title, p.description, p.price_cents, u.handle, u.display_name, g.slug FROM products p JOIN users u ON u.id = p.creator_id LEFT JOIN games g ON g.id = p.game_id WHERE p.active AND (g.id IS NULL OR g.moderation = 'ok') ORDER BY p.created_at DESC LIMIT 100`)).rows
        .map((r) => ({ id: r.id, kind: r.kind, title: r.title, description: r.description, priceCents: r.price_cents, creator: { handle: r.handle, displayName: r.display_name }, gameSlug: r.slug, split: split(r.kind as SaleKind, r.price_cents) }));
    },
    async createProduct(actorIn: Actor | null, body: unknown) {
      const actor = requireActor(actorIn);
      if (o.paymentsMode === 'disabled') throw new AppError('FORBIDDEN', 'The marketplace is disabled until payment, legal and security requirements are met');
      const b = parse(z.object({ kind: z.enum(['paid_game', 'premium_template', 'cosmetic']), title: z.string().trim().min(1).max(80), description: z.string().trim().max(500).default(''), priceCents: z.number().int().min(50).max(100_000), gameId: z.string().regex(UUID).optional() }), body, 'product');
      if (b.kind !== 'cosmetic') {
        const g = b.gameId ? await gameBy(b.gameId) : null;
        if (!g || g.owner_id !== actor.id) throw new AppError('FORBIDDEN', 'Paid games and premium templates must be your own game');
        await q('UPDATE games SET price_cents = $2 WHERE id = $1', [g.id, b.priceCents]);
      }
      const id = randomUUID();
      await q('INSERT INTO products (id, creator_id, kind, title, description, price_cents, game_id) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, actor.id, b.kind, b.title, b.description, b.priceCents, b.kind === 'cosmetic' ? null : b.gameId]);
      await audit(actor, 'product.create', 'product', id, { kind: b.kind, priceCents: b.priceCents });
      return { id, split: split(b.kind, b.priceCents) };
    },
    async purchase(actorIn: Actor | null, productId: string) {
      const actor = requireActor(actorIn);
      if (o.paymentsMode === 'disabled') throw new AppError('FORBIDDEN', 'Payments are disabled');
      if (o.paymentsMode === 'devnet') throw new AppError('FORBIDDEN', 'This server uses devnet payments: pay with a connected Solana wallet');
      if (!UUID.test(productId)) throw new AppError('NOT_FOUND', 'Product not found');
      const p = (await q<{ id: string; creator_id: string; kind: SaleKind; price_cents: number; active: boolean }>('SELECT id, creator_id, kind, price_cents, active FROM products WHERE id = $1', [productId])).rows[0];
      if (!p || !p.active) throw new AppError('NOT_FOUND', 'Product not found');
      if (p.creator_id === actor.id) throw new AppError('VALIDATION_FAILED', 'You cannot buy your own product');
      if ((await q('SELECT 1 FROM entitlements WHERE user_id = $1 AND product_id = $2', [actor.id, p.id])).rows.length) throw new AppError('CONFLICT', 'You already own this');
      const s = split(p.kind, p.price_cents), id = randomUUID();
      await q("INSERT INTO orders (id, buyer_id, creator_id, product_id, kind, amount_cents, creator_cents, platform_cents, mode) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'test')", [id, actor.id, p.creator_id, p.id, p.kind, p.price_cents, s.creatorCents, s.platformCents]);
      await q('INSERT INTO entitlements (user_id, product_id, order_id) VALUES ($1,$2,$3)', [actor.id, p.id, id]);
      return { orderId: id, mode: 'test', amountCents: p.price_cents, ...s, note: 'TEST MODE — no money was charged.' };
    },
    async tip(actorIn: Actor | null, handle: string, body: unknown) {
      const actor = requireActor(actorIn);
      if (o.paymentsMode === 'disabled') throw new AppError('FORBIDDEN', 'Payments are disabled');
      if (o.paymentsMode === 'devnet') throw new AppError('FORBIDDEN', 'This server uses devnet payments: tip with a connected Solana wallet');
      const { amountCents } = parse(z.object({ amountCents: z.number().int().min(100).max(10_000) }), body, 'tip');
      const c = (await q<{ id: string }>('SELECT id FROM users WHERE lower(handle) = lower($1)', [handle])).rows[0];
      if (!c) throw new AppError('NOT_FOUND', 'Creator not found');
      if (c.id === actor.id) throw new AppError('VALIDATION_FAILED', 'You cannot tip yourself');
      const s = split('tip', amountCents), id = randomUUID();
      await q("INSERT INTO orders (id, buyer_id, creator_id, kind, amount_cents, creator_cents, platform_cents, mode) VALUES ($1,$2,$3,'tip',$4,$5,$6,'test')", [id, actor.id, c.id, amountCents, s.creatorCents, s.platformCents]);
      return { orderId: id, mode: 'test', amountCents, ...s, note: 'TEST MODE — no money was charged.' };
    },
    guestId: () => randomBytes(16).toString('base64url'),
    hashToken: (t: string) => createHash('sha256').update(t).digest('hex'),
  };
}
export type CommunityService = ReturnType<typeof createCommunityService>;
