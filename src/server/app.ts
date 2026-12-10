import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { AppError } from '../platform/errors.ts';
import { assertSameOrigin, clientKey, createRouter, parseCookies, readJson, sendError, sendJson } from '../platform/http.ts';
import type { Logger } from '../platform/logger.ts';
import { createRateLimiter } from '../platform/rate-limit.ts';
import type { Env } from '../platform/env.ts';
import type { Repository } from '../persistence/types.ts';
import { clearedSessionCookie, createAuthService, SESSION_COOKIE, sessionCookie, type PublicUser } from '../auth/service.ts';
import { createPublishingService } from '../publishing/service.ts';
import * as z from 'zod';
import { parseMarketQuery, type SnapshotService } from '../market/service.ts';
import type { MarketEngine } from '../market/engine.ts';
import type { Ingestion } from '../market/ingestion/ingestion.ts';
import type { CoinGeckoSource } from '../market/ingestion/source.ts';
import type { CaptureService } from '../market/captures.ts';
import type { CompetitionService } from '../competition/service.ts';
import type { Actor, CommunityService } from '../community/service.ts';
import { GAME_IDS, gameRegistry } from '../game/registry.ts';
import { builtinObject, builtinObjects } from '../market/sdk/builtins.ts';
import { ATTRIBUTION, RWA_CATEGORIES, SUGGESTED_COINS, datasets, metricCatalog } from '../market/sdk/catalog.ts';
import { TRANSFORM_LIMITS, modeOptionsSchema, parseMarketObject, type ModeOptions } from '../market/sdk/schema.ts';
import { validateSpec } from '../spec/schema.ts';
import { createStaticAssets } from './static.ts';
import type { SolanaService } from '../solana/service.ts';
import { createMetrics, startAlerts } from '../platform/metrics.ts';
import { enableProductionHeaders } from '../platform/http.ts';
import { timingSafeEqual, createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';

export interface AppDeps {
  env: Env;
  root: string;
  log: Logger;
  repo: Repository;
  market: { ingestion: Ingestion; source: CoinGeckoSource | null; engine: MarketEngine; snapshots: SnapshotService; captures: CaptureService; competition: CompetitionService };
  solana: { slot(): Promise<{ slot: number; asOf: string }> };
  /** Distribution platform (PostgreSQL only); null with the JSON file store. */
  community?: CommunityService | null;
  /** Optional Solana layer (PostgreSQL only). */
  chain?: SolanaService | null;
}

interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  requestId: string;
  log: Logger;
  client: string;
  user(): Promise<PublicUser | null>;
  actor(): Promise<Actor | null>;
}

/** Composition root for HTTP: wires domain services to routes. Contains no business rules. */
/** Specs may carry a cover image (≤ ~115 KB) plus a rules graph. */
const SPEC_BODY_LIMIT = 320 * 1024;

export function createApp(deps: AppDeps): http.Server {
  const { env, log, repo } = deps;
  const auth = createAuthService(repo, { sessionTtlMs: env.sessionTtlMs });
  const publishing = createPublishingService(repo, { allowAnonymous: env.allowAnonymousPublish });
  const { market } = deps;
  const community = deps.community ?? null;
  const needCommunity = () => { if (!community) throw new AppError('SERVICE_UNAVAILABLE', 'Community features require PostgreSQL (set DATABASE_URL)'); return community; };
  const socialLimit = createRateLimiter({ limit: 60, windowMs: 60_000, name: 'Community action' });
  const commentLimit = createRateLimiter({ limit: 10, windowMs: 60_000, name: 'Comment' });
  const reportLimit = createRateLimiter({ limit: 5, windowMs: 60_000, name: 'Report' });
  const playLimit = createRateLimiter({ limit: 120, windowMs: 60_000, name: 'Play tracking' });
  const GUEST = 'mod_guest';
  const guestCookie = (id: string) => `${GUEST}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 365}${secureCookie ? '; Secure' : ''}`;
  const challengeLimit = createRateLimiter({ limit: 30, windowMs: 60_000, name: 'Challenge creation' });
  const scoreLimit = createRateLimiter({ limit: 20, windowMs: 60_000, name: 'Score submission' });
  const parseMode = (input: unknown): ModeOptions => {
    const raw: Record<string, unknown> = input && typeof input === 'object' ? { ...(input as Record<string, unknown>) } : { mode: 'sandbox' };
    if (raw.mode === 'demo' || raw.mode === undefined) raw.mode = 'sandbox';
    for (const k of ['seed']) if (typeof raw[k] === 'string') raw[k] = Number(raw[k]);
    const r = modeOptionsSchema.safeParse(raw);
    if (!r.success) throw new AppError('VALIDATION_FAILED', 'Invalid data mode', { details: r.error.issues.map((i) => ({ path: ['mode', ...i.path].join('.'), message: i.message })) });
    return r.data;
  };
  const modeFromQuery = (q: URLSearchParams) => parseMode(Object.fromEntries([...q].filter(([k]) => ['mode', 'asOf', 'scenario', 'seed'].includes(k))));
  const meterProvider = (mode: ModeOptions, client: string) => { if (mode.mode !== 'sandbox') marketLimit.consume(client); };
  const bodyWith = <T extends z.ZodRawShape>(shape: T, body: unknown) => {
    const r = z.object(shape).safeParse(body);
    if (!r.success) throw new AppError('VALIDATION_FAILED', 'Invalid request body', { details: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    return r.data;
  };
  if (env.isProduction) enableProductionHeaders();
  const metrics = createMetrics();
  const apiLimit = createRateLimiter({ limit: env.apiRatePerMinute, windowMs: 60_000, name: 'API request', maxKeys: 50_000 });
  const assets = createStaticAssets(deps.root, { cache: env.isProduction });
  const publishLimit = createRateLimiter({ limit: 20, windowMs: 60_000, name: 'Publish' });
  const authLimit = createRateLimiter({ limit: 10, windowMs: 60_000, name: 'Sign-in' });
  const accountLimit = createRateLimiter({ limit: 20, windowMs: 15 * 60_000, name: 'Sign-in for this account' });
  const marketLimit = createRateLimiter({ limit: 120, windowMs: 60_000, name: 'Market data' });
  const secureCookie = env.isProduction;
  const router = createRouter<Ctx>();

  /** Liveness: the process is serving requests. Readiness: storage reachable and client bundle present. */
  router.get('/api/health/live', ({ res }) => sendJson(res, 200, { status: 'ok' }));
  router.get('/api/health/ready', async ({ res }) => {
    const bundle = existsSync(path.join(deps.root, 'dist/client/main.js'));
    let db = true;
    try { await repo.health(); } catch { db = false; }
    sendJson(res, db && bundle ? 200 : 503, { status: db && bundle ? 'ready' : 'not_ready', storage: repo.kind, checks: { storage: db, clientBundle: bundle } });
  });
  /** Prometheus metrics. Requires `Authorization: Bearer $METRICS_TOKEN`; disabled (404) when no token is configured. */
  const tokenHash = env.metricsToken ? createHash('sha256').update(env.metricsToken).digest() : null;
  router.get('/api/metrics', async ({ req, res }) => {
    if (!tokenHash) throw new AppError('NOT_FOUND', 'Not found');
    const given = createHash('sha256').update(String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')).digest();
    if (!timingSafeEqual(given, tokenHash)) throw new AppError('UNAUTHENTICATED', 'Metrics token required');
    const st = market.ingestion.status();
    const body = metrics.render({ upstream_daily_used: st.budget.dailyUsed, upstream_daily_limit: st.budget.dailyLimit, upstream_monthly_used: st.budget.monthlyUsed, upstream_monthly_limit: st.budget.monthlyLimit, upstream_backoff_groups: st.backoff.length, upstream_cache_entries: st.cache.entries, rate_limiter_keys: apiLimit.size() });
    res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
  });
  router.get('/api/health', async ({ res }) => {
    try {
      await repo.health();
      sendJson(res, 200, { status: 'ok', storage: repo.kind });
    } catch {
      sendJson(res, 503, { status: 'degraded', storage: repo.kind });
    }
  });
  router.get('/api/config', async ({ res }) =>
    sendJson(res, 200, { community: !!community, solana: !!deps.chain, paymentsMode: community?.paymentsMode ?? 'disabled', liveConfigured: market.engine.liveConfigured, historicalAvailable: market.engine.liveConfigured, historyMaxDays: env.coingecko.historyMaxDays, anonymousPublishing: env.allowAnonymousPublish, storage: repo.kind }));
  router.get('/api/market', async ({ res, url, client }) => {
    const q = parseMarketQuery(url.searchParams);
    if (q.mode === 'live') marketLimit.consume(client);
    sendJson(res, 200, await market.snapshots.snapshot(q));
  });
  router.get('/api/market/status', async ({ res }) =>
    sendJson(res, 200, { ...market.ingestion.status(), batching: market.source?.stats() ?? null }));
  router.get('/api/market/catalog', async ({ res }) =>
    sendJson(res, 200, {
      datasets: Object.values(datasets), metrics: metricCatalog, objects: builtinObjects, attribution: ATTRIBUTION, limits: TRANSFORM_LIMITS,
      suggestions: { coins: SUGGESTED_COINS, categories: RWA_CATEGORIES },
      modes: { live: market.engine.liveConfigured, historical: market.engine.liveConfigured, sandbox: true, historyMaxDays: env.coingecko.historyMaxDays },
    }, { 'Cache-Control': 'public, max-age=60' }));
  router.get('/api/market/objects/:id', async ({ res, url, client }, p) => {
    const obj = builtinObject(p.id!);
    if (!obj) throw new AppError('NOT_FOUND', 'Market Object not found');
    const mode = modeFromQuery(url.searchParams);
    meterProvider(mode, client);
    const [reading] = await market.engine.evaluate([obj], mode, { trace: true });
    sendJson(res, 200, { object: obj, reading });
  });
  router.post('/api/market/evaluate', async ({ req, res, client }) => {
    assertSameOrigin(req);
    const body = bodyWith({ object: z.unknown(), mode: z.unknown().optional() }, await readJson(req, 32 * 1024));
    const obj = parseMarketObject(body.object);
    const mode = parseMode(body.mode);
    meterProvider(mode, client);
    const [reading] = await market.engine.evaluate([obj], mode, { trace: true });
    sendJson(res, 200, { object: obj, reading });
  });
  /** Historical replay timeline: one resolved parameter set per day. Transient (never stored). */
  router.post('/api/market/timeline', async ({ req, res, client }) => {
    assertSameOrigin(req);
    marketLimit.consume(client);
    const body = bodyWith({ spec: z.unknown(), end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), days: z.number().int().min(1).max(365) }, await readJson(req, SPEC_BODY_LIMIT));
    const spec = validateSpec(body.spec);
    sendJson(res, 200, await market.engine.resolveTimeline(spec, { end: body.end, days: body.days }));
  });
  router.post('/api/market/resolve', async ({ req, res, client }) => {
    assertSameOrigin(req);
    const body = bodyWith({ spec: z.unknown(), mode: z.unknown().optional() }, await readJson(req, SPEC_BODY_LIMIT));
    const mode = parseMode(body.mode);
    meterProvider(mode, client);
    sendJson(res, 200, await market.engine.resolveSpec(validateSpec(body.spec), mode));
  });
  router.post('/api/challenges', async ({ req, res, client }) => {
    assertSameOrigin(req);
    challengeLimit.consume(client);
    const body = bodyWith({ spec: z.unknown(), mode: z.unknown().optional(), play: z.object({ difficulty: z.string().max(20), options: z.record(z.string(), z.string().max(40)) }).optional() }, await readJson(req, SPEC_BODY_LIMIT));
    const mode = parseMode(body.mode);
    const spec = validateSpec(body.spec);
    const def = gameRegistry[spec.game];
    const play = body.play ?? { difficulty: 'normal', options: {} };
    if (!def.difficulties.some((d) => d.id === play.difficulty)) throw new AppError('VALIDATION_FAILED', 'Unknown difficulty');
    for (const [k, v] of Object.entries(play.options)) if (!def.options.find((x) => x.id === k)?.choices.some((c) => c.id === v)) throw new AppError('VALIDATION_FAILED', `Unknown option ${k}=${v}`);
    meterProvider(mode, client);
    sendJson(res, 201, await market.captures.create(spec, mode, play));
  });
  router.get('/api/challenges/:id/scores', async ({ res }, p) => sendJson(res, 200, await market.competition.leaderboard(p.id!)));
  router.post('/api/challenges/:id/scores', async ({ req, res, client, user }, p) => {
    assertSameOrigin(req);
    scoreLimit.consume(client);
    sendJson(res, 201, await market.competition.submit(p.id!, await readJson(req, 512 * 1024), await user()));
  });
  router.get('/api/daily/:game', async ({ res, client }, p) => {
    if (!(GAME_IDS as readonly string[]).includes(p.game!)) throw new AppError('NOT_FOUND', 'Unknown game');
    challengeLimit.consume(client);
    sendJson(res, 200, await market.competition.daily(p.game as (typeof GAME_IDS)[number]));
  });
  router.get('/api/progress', async ({ res, user }) => {
    const u = await user();
    sendJson(res, 200, { user: u, games: u ? await market.competition.progress(u) : null });
  });
  router.get('/api/game-types', async ({ res }) =>
    sendJson(res, 200, GAME_IDS.map((id) => { const d = gameRegistry[id]; return { id, title: d.title, rulesVersion: d.rulesVersion, parameters: d.parameters, difficulties: d.difficulties, options: d.options, tutorial: d.tutorial }; }), { 'Cache-Control': 'public, max-age=60' }));
  router.get('/api/challenges/:id', async ({ res }, p) => sendJson(res, 200, await market.captures.get(p.id!)));
  router.get('/api/solana', async ({ res, client }) => {
    marketLimit.consume(client);
    sendJson(res, 200, await deps.solana.slot());
  });

  router.get('/api/publications', async ({ res, url }) => sendJson(res, 200, await publishing.list(Number(url.searchParams.get('limit')) || 100)));
  router.get('/api/publications/:id', async ({ res, url, actor }, p) => {
    const v = await publishing.get(p.id!);
    if (community && v.gameId) await community.assertVersionAccess(v.gameId, await actor(), url.searchParams.get('preview'));
    sendJson(res, 200, v);
  });
  router.post('/api/publications', async ({ req, res, client, user }) => {
    assertSameOrigin(req);
    publishLimit.consume(client);
    const body = await readJson(req, SPEC_BODY_LIMIT);
    sendJson(res, 201, await publishing.publish(body, await user()));
  });

  router.get('/api/auth/me', async ({ res, user, actor }) => { const u = await user(); const a = u && community ? await actor() : null; sendJson(res, 200, { user: u, ...(a ? { handle: a.handle, role: a.role } : {}) }); });
  router.post('/api/auth/register', async ({ req, res, client }) => {
    assertSameOrigin(req);
    authLimit.consume(client);
    const body = await readJson(req, 4096);
    const s = await auth.register(body);
    if (community) await community.onSignIn(s.user.id, String((body as { email?: string }).email ?? ''));
    sendJson(res, 201, { user: s.user }, { 'Set-Cookie': sessionCookie(s.token, s.expiresAt, secureCookie) });
  });
  router.post('/api/auth/login', async ({ req, res, client }) => {
    assertSameOrigin(req);
    authLimit.consume(client);
    const body = await readJson(req, 4096);
    // Per-account limit as well as per-client: slows distributed guessing against one email.
    accountLimit.consume(String((body as { email?: unknown }).email ?? '').trim().toLowerCase().slice(0, 254));
    const s = await auth.login(body);
    if (community) {
      try { await community.onSignIn(s.user.id, String((body as { email?: string }).email ?? '').trim()); }
      catch (e) { await auth.logout(s.token); throw e; }
    }
    sendJson(res, 200, { user: s.user }, { 'Set-Cookie': sessionCookie(s.token, s.expiresAt, secureCookie) });
  });
  router.post('/api/auth/security', async (c) => {
    assertSameOrigin(c.req); authLimit.consume(c.client);
    const u = await c.user();
    if (!u) throw new AppError('UNAUTHENTICATED', 'Sign in to update account security');
    if (community) await c.actor();
    const s = await auth.updateSecurity(u.id, await readJson(c.req, 4096));
    sendJson(c.res, 200, { user: s.user, recoveryCode: s.recoveryCode }, { 'Set-Cookie': sessionCookie(s.token, s.expiresAt, secureCookie) });
  });
  router.post('/api/auth/recover', async (c) => {
    assertSameOrigin(c.req); authLimit.consume(c.client);
    const body = await readJson(c.req, 4096);
    accountLimit.consume(String((body as { email?: unknown }).email ?? '').trim().toLowerCase().slice(0, 254));
    const s = await auth.recover(body);
    if (community) {
      try { await community.onSignIn(s.user.id, ''); }
      catch (e) { await auth.logout(s.token); throw e; }
    }
    sendJson(c.res, 200, { user: s.user }, { 'Set-Cookie': sessionCookie(s.token, s.expiresAt, secureCookie) });
  });
  router.post('/api/auth/logout', async ({ req, res }) => {
    assertSameOrigin(req);
    await auth.logout(parseCookies(req.headers.cookie)[SESSION_COOKIE]);
    sendJson(res, 200, { user: null }, { 'Set-Cookie': clearedSessionCookie(secureCookie) });
  });

  // ---- Distribution platform ------------------------------------------------------------
  const write = (req: IncomingMessage) => assertSameOrigin(req);
  const actorKey = async (c: Ctx) => (await c.user())?.id ?? c.client;
  router.get('/api/discover', async (c) => sendJson(c.res, 200, await needCommunity().discover(await c.actor())));
  router.get('/api/games', async (c) => sendJson(c.res, 200, await needCommunity().search(c.url.searchParams)));
  router.post('/api/games', async (c) => { write(c.req); publishLimit.consume(await actorKey(c)); sendJson(c.res, 201, await needCommunity().createGame(await c.actor(), await readJson(c.req, SPEC_BODY_LIMIT))); });
  router.get('/api/games/:id', async (c, p) => sendJson(c.res, 200, await needCommunity().details(p.id!, await c.actor(), c.url.searchParams.get('preview'))));
  router.post('/api/games/:id/versions', async (c, p) => { write(c.req); publishLimit.consume(await actorKey(c)); sendJson(c.res, 201, await needCommunity().releaseVersion(await c.actor(), p.id!, await readJson(c.req, SPEC_BODY_LIMIT))); });
  router.post('/api/games/:id/settings', async (c, p) => { write(c.req); socialLimit.consume(await actorKey(c)); sendJson(c.res, 200, await needCommunity().updateGame(await c.actor(), p.id!, await readJson(c.req))); });
  router.post('/api/games/:id/rating', async (c, p) => { write(c.req); socialLimit.consume(await actorKey(c)); sendJson(c.res, 200, await needCommunity().rate(await c.actor(), p.id!, await readJson(c.req))); });
  router.post('/api/games/:id/comments', async (c, p) => { write(c.req); commentLimit.consume(await actorKey(c)); sendJson(c.res, 201, await needCommunity().comment(await c.actor(), p.id!, await readJson(c.req, 4096))); });
  router.post('/api/comments/:id/delete', async (c, p) => { write(c.req); sendJson(c.res, 200, await needCommunity().deleteComment(await c.actor(), p.id!)); });
  router.post('/api/games/:id/favourite', async (c, p) => { write(c.req); socialLimit.consume(await actorKey(c)); const b = await readJson(c.req) as { on?: unknown }; sendJson(c.res, 200, await needCommunity().toggleFavourite(await c.actor(), p.id!, b.on !== false)); });
  router.post('/api/users/:handle/follow', async (c, p) => { write(c.req); socialLimit.consume(await actorKey(c)); const b = await readJson(c.req) as { on?: unknown }; sendJson(c.res, 200, await needCommunity().toggleFollow(await c.actor(), p.handle!, b.on !== false)); });
  router.get('/api/users/:handle', async (c, p) => sendJson(c.res, 200, await needCommunity().profile(p.handle!, await c.actor())));
  router.post('/api/collections', async (c) => { write(c.req); socialLimit.consume(await actorKey(c)); sendJson(c.res, 201, await needCommunity().createCollection(await c.actor(), await readJson(c.req))); });
  router.post('/api/collections/:id/items', async (c, p) => { write(c.req); socialLimit.consume(await actorKey(c)); const b = await readJson(c.req) as { gameId?: unknown; on?: unknown }; sendJson(c.res, 200, await needCommunity().collectionItem(await c.actor(), p.id!, String(b.gameId ?? ''), b.on !== false)); });
  router.post('/api/reports', async (c) => { write(c.req); reportLimit.consume(await actorKey(c)); sendJson(c.res, 201, await needCommunity().report(await c.actor(), await readJson(c.req, 4096))); });
  router.get('/api/me/profile', async (c) => sendJson(c.res, 200, await needCommunity().me(await c.actor())));
  router.post('/api/me/profile', async (c) => { write(c.req); socialLimit.consume(await actorKey(c)); sendJson(c.res, 200, await needCommunity().updateProfile(await c.actor(), await readJson(c.req, 4096))); });
  router.post('/api/me/delete', async (c) => {
    write(c.req); authLimit.consume(c.client);
    const r = await needCommunity().deleteAccount(await c.actor(), await readJson(c.req, 4096));
    sendJson(c.res, 200, r, { 'Set-Cookie': clearedSessionCookie(secureCookie) });
  });
  router.get('/api/dashboard', async (c) => sendJson(c.res, 200, await needCommunity().dashboard(await c.actor())));
  router.get('/api/drafts', async (c) => sendJson(c.res, 200, await needCommunity().drafts(await c.actor())));
  router.post('/api/drafts/:id', async (c, p) => { write(c.req); socialLimit.consume(await actorKey(c)); sendJson(c.res, 200, await needCommunity().saveDraft(await c.actor(), p.id!, await readJson(c.req, SPEC_BODY_LIMIT))); });
  router.post('/api/drafts/:id/delete', async (c, p) => { write(c.req); sendJson(c.res, 200, await needCommunity().deleteDraft(await c.actor(), p.id!)); });
  router.get('/api/admin/queue', async (c) => sendJson(c.res, 200, await needCommunity().queue(await c.actor())));
  router.post('/api/admin/reports/:id/resolve', async (c, p) => { write(c.req); sendJson(c.res, 200, await needCommunity().resolveReport(await c.actor(), p.id!, await readJson(c.req))); });
  router.post('/api/admin/games/:id/moderation', async (c, p) => { write(c.req); const b = await readJson(c.req) as { state?: unknown }; if (b.state !== 'ok' && b.state !== 'hidden') throw new AppError('VALIDATION_FAILED', 'state must be ok or hidden'); sendJson(c.res, 200, await needCommunity().moderateGame(await c.actor(), p.id!, b.state)); });
  router.post('/api/admin/games/:id/curate', async (c, p) => { write(c.req); sendJson(c.res, 200, await needCommunity().curate(await c.actor(), p.id!, await readJson(c.req))); });
  router.post('/api/admin/users/:id/status', async (c, p) => { write(c.req); const b = await readJson(c.req) as { status?: unknown }; if (b.status !== 'active' && b.status !== 'suspended') throw new AppError('VALIDATION_FAILED', 'status must be active or suspended'); sendJson(c.res, 200, await needCommunity().setUserStatus(await c.actor(), p.id!, b.status)); });
  router.post('/api/admin/users/:handle/role', async (c, p) => { write(c.req); sendJson(c.res, 200, await needCommunity().setRole(await c.actor(), p.handle!, await readJson(c.req))); });
  router.get('/api/shop/products', async (c) => sendJson(c.res, 200, { paymentsMode: needCommunity().paymentsMode, products: await needCommunity().products() }));
  router.post('/api/shop/products', async (c) => { write(c.req); socialLimit.consume(await actorKey(c)); sendJson(c.res, 201, await needCommunity().createProduct(await c.actor(), await readJson(c.req, 4096))); });
  router.post('/api/shop/products/:id/purchase', async (c, p) => { write(c.req); socialLimit.consume(await actorKey(c)); sendJson(c.res, 201, await needCommunity().purchase(await c.actor(), p.id!)); });
  router.post('/api/users/:handle/tip', async (c, p) => { write(c.req); socialLimit.consume(await actorKey(c)); sendJson(c.res, 201, await needCommunity().tip(await c.actor(), p.handle!, await readJson(c.req))); });
  // ---- Optional Solana layer -------------------------------------------------------------
  const chainSvc = deps.chain ?? null;
  const needChain = () => { if (!chainSvc) throw new AppError('SERVICE_UNAVAILABLE', 'Solana features require PostgreSQL (set DATABASE_URL)'); return chainSvc; };
  const walletLimit = createRateLimiter({ limit: 30, windowMs: 60_000, name: 'Wallet sign-in' });
  const chainLimit = createRateLimiter({ limit: 60, windowMs: 60_000, name: 'On-chain action' });
  const requestOrigin = (req: IncomingMessage) => `${secureCookie ? 'https' : 'http'}://${req.headers.host ?? 'localhost'}`;
  router.get('/api/solana/status', async (c) => sendJson(c.res, 200, needChain().status()));
  router.get('/api/solana/attestor', async (c) => sendJson(c.res, 200, { publicKey: needChain().attestorPublicKey, algorithm: 'ed25519', encoding: 'base58 public key; base64 signature over the canonical JSON payload' }));
  router.get('/api/solana/blockhash', async (c) => { chainLimit.consume(c.client); sendJson(c.res, 200, await needChain().blockhash()); });
  router.post('/api/wallet/challenge', async (c) => { write(c.req); walletLimit.consume(c.client); sendJson(c.res, 201, await needChain().challenge(await c.actor(), await readJson(c.req, 2048), requestOrigin(c.req))); });
  router.post('/api/wallet/link', async (c) => { write(c.req); walletLimit.consume(c.client); sendJson(c.res, 200, await needChain().link(await c.actor(), await readJson(c.req, 2048))); });
  router.post('/api/wallet/unlink', async (c) => { write(c.req); sendJson(c.res, 200, await needChain().unlink(await c.actor())); });
  router.get('/api/wallet/me', async (c) => { const a = await c.actor(); if (!a) throw new AppError('UNAUTHENTICATED', 'Sign in first'); sendJson(c.res, 200, { wallet: await needChain().identity({ userId: a.id }) }); });
  router.get('/api/users/:handle/wallet', async (c, p) => sendJson(c.res, 200, { wallet: await needChain().identity({ handle: p.handle! }) }));
  router.post('/api/wallet/login', async (c) => {
    write(c.req); authLimit.consume(c.client);
    const userId = await needChain().login(await readJson(c.req, 2048));
    const s = await auth.sessionFor(userId);
    sendJson(c.res, 200, { user: s.user }, { 'Set-Cookie': sessionCookie(s.token, s.expiresAt, secureCookie) });
  });
  router.get('/api/games/:id/onchain', async (c, p) => { const ch = needChain(); sendJson(c.res, 200, { links: await ch.chainLinks(p.id!), provenance: await ch.provenanceFor(p.id!) }); });
  router.post('/api/games/:id/chain-links', async (c, p) => { write(c.req); chainLimit.consume(await actorKey(c)); sendJson(c.res, 201, await needChain().addChainLink(await c.actor(), p.id!, await readJson(c.req, 2048))); });
  router.post('/api/versions/:id/provenance', async (c, p) => { write(c.req); sendJson(c.res, 200, await needChain().provenanceRequest(await c.actor(), p.id!)); });
  router.post('/api/versions/:id/provenance/confirm', async (c, p) => { write(c.req); chainLimit.consume(await actorKey(c)); sendJson(c.res, 200, await needChain().provenanceConfirm(await c.actor(), p.id!, await readJson(c.req, 2048))); });
  router.post('/api/scores/:id/attest', async (c, p) => { write(c.req); chainLimit.consume(await actorKey(c)); sendJson(c.res, 200, await needChain().attest(await c.actor(), p.id!)); });
  router.post('/api/attestations/:id/anchor', async (c, p) => { write(c.req); chainLimit.consume(await actorKey(c)); sendJson(c.res, 200, await needChain().anchorAttestation(await c.actor(), p.id!, await readJson(c.req, 2048))); });
  router.post('/api/payments/intents', async (c) => { write(c.req); chainLimit.consume(await actorKey(c)); sendJson(c.res, 201, await needChain().createIntent(await c.actor(), await readJson(c.req, 2048))); });
  router.post('/api/payments/intents/:id/confirm', async (c, p) => {
    write(c.req); chainLimit.consume(await actorKey(c));
    const r = await needChain().confirmIntent(await c.actor(), p.id!, await readJson(c.req, 2048));
    sendJson(c.res, r.status === 'pending' ? 202 : 200, r);
  });
  router.post('/api/payments/intents/:id/cancel', async (c, p) => { write(c.req); sendJson(c.res, 200, await needChain().cancelIntent(await c.actor(), p.id!)); });
  router.post('/api/plays', async (c) => {
    write(c.req); playLimit.consume(c.client);
    const cm = needCommunity(), a = await c.actor();
    let guest = parseCookies(c.req.headers.cookie)[GUEST];
    const headers: Record<string, string> = {};
    if (!a && (!guest || !/^[\w-]{16,40}$/.test(guest))) { guest = cm.guestId(); headers['Set-Cookie'] = guestCookie(guest); }
    const b = await readJson(c.req) as { versionId?: unknown; preview?: unknown };
    sendJson(c.res, 201, await cm.startPlay(a, a ? null : guest ?? null, String(b.versionId ?? ''), typeof b.preview === 'string' ? b.preview : null), headers);
  });
  router.post('/api/plays/:id/finish', async (c, p) => { write(c.req); playLimit.consume(c.client); sendJson(c.res, 200, await needCommunity().finishPlay(await c.actor(), parseCookies(c.req.headers.cookie)[GUEST] ?? null, p.id!, await readJson(c.req))); });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const started = performance.now();
    const requestId = randomUUID();
    res.setHeader('X-Request-Id', requestId);
    const url = new URL(req.url ?? '/', 'http://localhost');
    const reqLog = log.child({ requestId });
    let cachedUser: Promise<PublicUser | null> | undefined;
    let routeLabel = 'unmatched';
    // eslint-disable-next-line prefer-const
    let ctx: Ctx;
    ctx = {
      req, res, url, requestId, log: reqLog,
      client: clientKey(req, env.trustProxy),
      user: () => (cachedUser ??= auth.authenticate(parseCookies(req.headers.cookie)[SESSION_COOKIE]).then(async (u) => {
        // Suspended accounts lose access immediately, even with a live session.
        if (u && community) { const a = await community.loadActor(u.id); if (!a || a.status !== 'active') return null; }
        return u;
      })),
      actor: async () => { const u = await ctx.user(); return u && community ? community.loadActor(u.id) : null; },
    };
    try {
      const method = req.method ?? 'GET';
      const route = router.match(method, url.pathname);
      routeLabel = route?.pattern ?? (url.pathname.startsWith('/api/') ? 'unmatched' : 'static');
      // Request-flood guard: per-client budget for API calls (health probes exempt).
      if (url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/health')) apiLimit.consume(ctx.client);
      if (route) await route.handler(ctx, route.params);
      else if (url.pathname.startsWith('/api/')) throw new AppError('NOT_FOUND', 'Not found');
      else {
        if (method !== 'GET' && method !== 'HEAD') throw new AppError('METHOD_NOT_ALLOWED', 'Method not allowed');
        const asset = assets.resolve(url.pathname);
        if (!asset) throw new AppError('NOT_FOUND', 'Not found');
        await assets.send(res, asset, method === 'HEAD', req);
      }
    } catch (e) {
      if (!(e instanceof AppError) || e.status >= 500) reqLog.error('request.failed', { error: e, method: req.method, path: url.pathname });
      if (!res.headersSent) sendError(res, e, requestId);
      else res.destroy();
    } finally {
      const ms = performance.now() - started;
      metrics.observe(routeLabel, req.method ?? 'GET', res.statusCode, ms);
      if (res.statusCode === 429) metrics.inc('rate_limited_total');
      const level = res.statusCode >= 500 ? 'warn' : 'info';
      reqLog[level]('request', { method: req.method, path: url.pathname, status: res.statusCode, ms: Math.round(performance.now() - started) });
    }
  }

  const server = http.createServer((req, res) => void handle(req, res));
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 5_000;
  server.maxRequestsPerSocket = 1000;
  server.maxHeadersCount = 100;
  // Maintenance every 10 minutes (and once at start): expired sessions, provider cache, raw capture values,
  // used/expired wallet challenges and stale payment intents. unref'd so it never keeps the process alive.
  const maintain = () => {
    auth.pruneSessions().catch((e) => log.warn('sessions.prune.failed', { error: e }));
    market.source?.sweep();
    market.captures.purge().then((n) => n && log.info('captures.raw.purged', { rows: n }), (e) => log.warn('captures.purge.failed', { error: e }));
    chainSvc?.maintenance().then((r) => (r.challenges || r.intents) && log.info('solana.maintenance', r), (e) => log.warn('solana.maintenance.failed', { error: e }));
  };
  const sweep = setInterval(maintain, 600_000);
  sweep.unref();
  setTimeout(maintain, 5_000).unref();
  const alerts = startAlerts({
    metrics, log: log.child({ component: 'alerts' }), webhook: env.alertWebhookUrl,
    probes: async () => {
      let dbOk = true;
      try { await repo.health(); } catch { dbOk = false; }
      const st = market.ingestion.status();
      return { dbOk, upstreamBudgetUsed: st.configured ? Math.max(st.budget.dailyUsed / st.budget.dailyLimit, st.budget.monthlyUsed / st.budget.monthlyLimit) : null, upstreamBackoff: st.backoff.length > 0 };
    },
  });
  server.on('close', () => { clearInterval(sweep); alerts.stop(); });
  return server;
}
