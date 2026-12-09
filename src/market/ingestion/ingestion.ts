import { AppError } from '../../platform/errors.ts';
import type { Logger } from '../../platform/logger.ts';
import { silentLogger } from '../../platform/logger.ts';
import { BASE_URL, KEY_HEADER, classifyFailure, type Plan } from '../provider/coingecko.ts';

export type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{
  ok: boolean; status: number; headers?: { get(name: string): string | null }; json(): Promise<unknown>;
}>;

export interface IngestionOptions {
  key?: string | undefined;
  plan?: Plan;
  fetcher?: FetchLike;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Successful upstream calls (= credits, per CoinGecko docs) allowed per UTC day / month. */
  dailyBudget?: number;
  monthlyCredits?: number;
  /** Upstream attempts per rolling minute (CoinGecko counts failures toward the rate limit too). */
  ratePerMinute?: number;
  /** Longest a request may queue for a rate-limit slot before failing. */
  maxQueueMs?: number;
  backoffMs?: number;
  maxBackoffMs?: number;
  /** Pause after the provider rejects the key; avoids hammering with a bad credential. */
  authBackoffMs?: number;
  timeoutMs?: number;
  /** Hard ceiling on how long any provider response is kept (CoinGecko API terms §6.1.1: refresh ≤ 24 h). */
  retentionMs?: number;
  maxEntries?: number;
  log?: Logger;
}

export interface Cached<T> { value: T; retrievedAt: number; cached: boolean; servedAfterFailure: boolean }

export interface RequestSpec<T> {
  /** Cache/de-dup key. Equal keys share one upstream call. */
  key: string;
  /** Endpoint family for per-family backoff. */
  group: string;
  path: string;
  /** Maximum acceptable age of a cached response; 0 = always fetch (still de-duplicated). */
  ttlMs: number;
  /** How old a last-good response may be when the provider fails (0 = never serve). */
  lastGoodMs?: number;
  map: (json: unknown, retrievedAt: number) => T;
}

/**
 * Central upstream gateway. All CoinGecko traffic passes through here:
 * cache → single-flight → backoff → budget → rate limit → fetch → validate → cache.
 * Credentials live only in this closure and are never returned or logged.
 */
export function createIngestion(o: IngestionOptions = {}) {
  const plan = o.plan ?? 'pro';
  const fetcher = o.fetcher ?? (fetch as unknown as FetchLike);
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const dailyBudget = o.dailyBudget ?? 500, monthlyCredits = o.monthlyCredits ?? 10_000;
  const ratePerMinute = o.ratePerMinute ?? 30, maxQueueMs = o.maxQueueMs ?? 5_000;
  const backoffMs = o.backoffMs ?? 5_000, maxBackoffMs = o.maxBackoffMs ?? 300_000, authBackoffMs = o.authBackoffMs ?? 300_000;
  const timeoutMs = o.timeoutMs ?? 10_000;
  const retentionMs = Math.min(o.retentionMs ?? 86_400_000, 86_400_000);
  const maxEntries = o.maxEntries ?? 5_000;
  const log = o.log ?? silentLogger;

  const cache = new Map<string, { value: unknown; retrievedAt: number }>();
  const pending = new Map<string, Promise<Cached<unknown>>>();
  const failures = new Map<string, { count: number; retryAt: number; code: string; message: string }>();
  const attempts: number[] = [];
  const usage = { day: '', dayUsed: 0, month: '', monthUsed: 0 };
  const stats = { requests: 0, cacheHits: 0, deduplicated: 0, upstreamCalls: 0, upstreamFailures: 0, servedAfterFailure: 0, rateLimitWaits: 0, budgetRejections: 0, evicted: 0 };

  const rollUsage = () => {
    const iso = new Date(now()).toISOString();
    if (usage.day !== iso.slice(0, 10)) { usage.day = iso.slice(0, 10); usage.dayUsed = 0; }
    if (usage.month !== iso.slice(0, 7)) { usage.month = iso.slice(0, 7); usage.monthUsed = 0; }
  };
  const sweep = () => {
    const t = now();
    for (const [k, e] of cache) if (t - e.retrievedAt > retentionMs) { cache.delete(k); stats.evicted++; }
    while (cache.size > maxEntries) { cache.delete(cache.keys().next().value!); stats.evicted++; }
  };
  const remember = (key: string, value: unknown, retrievedAt: number) => { cache.delete(key); cache.set(key, { value, retrievedAt }); if (cache.size > maxEntries) sweep(); };

  async function acquireSlot(): Promise<void> {
    for (;;) {
      const t = now();
      while (attempts.length && t - attempts[0]! >= 60_000) attempts.shift();
      if (attempts.length < ratePerMinute) { attempts.push(t); return; }
      const wait = attempts[0]! + 60_000 - t;
      if (wait > maxQueueMs) throw new AppError('RATE_LIMITED', 'Market data request queue is full; try again shortly', { retryAfterSeconds: Math.ceil(wait / 1000) });
      stats.rateLimitWaits++;
      await sleep(wait);
    }
  }

  function backoffFor(group: string) {
    const t = now();
    for (const k of ['*', group]) {
      const f = failures.get(k);
      if (f && t < f.retryAt) return f;
    }
    return null;
  }
  function recordFailure(group: string, e: AppError, retryAfterSeconds?: number) {
    const k = e.code === 'PROVIDER_REJECTED' ? '*' : group;
    const count = (failures.get(k)?.count ?? 0) + 1;
    const delay = e.code === 'PROVIDER_REJECTED' ? authBackoffMs : retryAfterSeconds ? retryAfterSeconds * 1000 : Math.min(maxBackoffMs, backoffMs * 2 ** (count - 1));
    failures.set(k, { count, retryAt: now() + delay, code: e.code, message: e.message });
    stats.upstreamFailures++;
    log.warn('market.ingestion.failure', { group, code: e.code, failures: count, retryInMs: delay });
  }

  async function upstream<T>(spec: RequestSpec<T>): Promise<Cached<T>> {
    const b = backoffFor(spec.group);
    if (b) throw new AppError(b.code === 'PROVIDER_REJECTED' ? 'PROVIDER_REJECTED' : 'UPSTREAM_UNAVAILABLE', `${b.message} — backing off`, { retryAfterSeconds: Math.ceil((b.retryAt - now()) / 1000) });
    rollUsage();
    if (usage.dayUsed >= dailyBudget || usage.monthUsed >= monthlyCredits) {
      stats.budgetRejections++;
      throw new AppError('BUDGET_EXHAUSTED', usage.monthUsed >= monthlyCredits ? 'Monthly CoinGecko credit budget exhausted' : 'Daily CoinGecko request budget exhausted', { retryAfterSeconds: 3600 });
    }
    await acquireSlot();
    stats.upstreamCalls++;
    const started = now();
    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await fetcher(BASE_URL[plan] + spec.path, { headers: { [KEY_HEADER[plan]]: o.key!, accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    } catch (cause) {
      const e = new AppError('UPSTREAM_UNAVAILABLE', 'CoinGecko request failed (network or timeout)', { cause });
      recordFailure(spec.group, e);
      throw e;
    }
    let body: unknown;
    try { body = await res.json(); } catch { body = undefined; }
    if (!res.ok) {
      const ra = Number(res.headers?.get('retry-after'));
      const e = classifyFailure(res.status, body, Number.isFinite(ra) && ra > 0 ? ra : undefined);
      recordFailure(spec.group, e, e.retryAfterSeconds);
      throw e;
    }
    // Documented: each HTTP 200 consumes one credit, regardless of payload validity.
    rollUsage();
    usage.dayUsed++; usage.monthUsed++;
    const retrievedAt = now();
    let value: T;
    try {
      if (body === undefined) throw new AppError('UPSTREAM_INVALID', 'CoinGecko returned a non-JSON body');
      value = spec.map(body, retrievedAt);
    } catch (e) {
      const err = e instanceof AppError ? e : new AppError('UPSTREAM_INVALID', 'Malformed CoinGecko response', { cause: e });
      recordFailure(spec.group, err);
      throw err;
    }
    failures.delete(spec.group);
    remember(spec.key, value, retrievedAt);
    log.debug('market.ingestion.fetch', { group: spec.group, ms: now() - started });
    return { value, retrievedAt, cached: false, servedAfterFailure: false };
  }

  return {
    configured: !!o.key,
    plan,
    async request<T>(spec: RequestSpec<T>): Promise<Cached<T>> {
      if (!o.key) throw new AppError('LIVE_DATA_NOT_CONFIGURED', 'Set CG_API_KEY on the server to use live data');
      stats.requests++;
      const hit = cache.get(spec.key);
      const t = now();
      if (hit && spec.ttlMs > 0 && t - hit.retrievedAt < spec.ttlMs && t - hit.retrievedAt <= retentionMs) {
        stats.cacheHits++;
        return { value: hit.value as T, retrievedAt: hit.retrievedAt, cached: true, servedAfterFailure: false };
      }
      let task = pending.get(spec.key) as Promise<Cached<T>> | undefined;
      if (task) stats.deduplicated++;
      else {
        task = upstream(spec);
        pending.set(spec.key, task as Promise<Cached<unknown>>);
        task.then(() => pending.delete(spec.key), () => pending.delete(spec.key));
      }
      try {
        return await task;
      } catch (e) {
        const lastGood = cache.get(spec.key);
        const allow = Math.min(spec.lastGoodMs ?? 0, retentionMs);
        if (lastGood && allow > 0 && now() - lastGood.retrievedAt <= allow && e instanceof AppError && e.code !== 'PROVIDER_REJECTED') {
          stats.servedAfterFailure++;
          return { value: lastGood.value as T, retrievedAt: lastGood.retrievedAt, cached: true, servedAfterFailure: true };
        }
        throw e;
      }
    },
    /** Read-only cache lookup (no upstream call). */
    peek<T>(key: string): { value: T; retrievedAt: number } | null {
      const e = cache.get(key);
      return e && now() - e.retrievedAt <= retentionMs ? { value: e.value as T, retrievedAt: e.retrievedAt } : null;
    },
    sweep,
    status() {
      rollUsage();
      const t = now();
      return {
        configured: !!o.key,
        plan,
        budget: { day: usage.day, dailyLimit: dailyBudget, dailyUsed: usage.dayUsed, month: usage.month, monthlyLimit: monthlyCredits, monthlyUsed: usage.monthUsed },
        rateLimit: { perMinute: ratePerMinute, usedLastMinute: attempts.filter((a) => t - a < 60_000).length },
        cache: { entries: cache.size, maxEntries, retentionHours: retentionMs / 3_600_000 },
        backoff: [...failures].filter(([, f]) => t < f.retryAt).map(([group, f]) => ({ group, code: f.code, failures: f.count, retryAt: new Date(f.retryAt).toISOString() })),
        stats: { ...stats },
      };
    },
  };
}
export type Ingestion = ReturnType<typeof createIngestion>;
