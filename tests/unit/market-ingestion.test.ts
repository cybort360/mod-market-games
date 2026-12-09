import test from 'node:test';
import assert from 'node:assert/strict';
import { createIngestion } from '../../src/market/ingestion/ingestion.ts';
import { createCoinGeckoSource, bucketDays } from '../../src/market/ingestion/source.ts';
import { createRecorder } from '../../src/market/ingestion/recorder.ts';
import { createMarketEngine } from '../../src/market/engine.ts';
import { mapCoinMarkets, mapMarketChart, mapPoolList, mapPoolOhlcv, classifyFailure, aggregatePoolSample } from '../../src/market/provider/coingecko.ts';
import { builtinObjects, builtinObject } from '../../src/market/sdk/builtins.ts';
import type { AppError } from '../../src/platform/errors.ts';
import { createLogger } from '../../src/platform/logger.ts';
import { NOW, TODAY, POOL_A, POOL_B, chart, coin, mockFetcher } from './cg-mock.ts';

const KEY = 'CG-test-secret-key';
const setup = (over: Parameters<typeof mockFetcher>[0] = {}, opts: Partial<Parameters<typeof createIngestion>[0]> = {}) => {
  let t = NOW;
  const clock = { now: () => t, advance: (ms: number) => { t += ms; } };
  const m = mockFetcher(over);
  const ingestion = createIngestion({ key: KEY, plan: 'demo', fetcher: m.fetcher, now: clock.now, sleep: async (ms) => clock.advance(ms), ...opts });
  const source = createCoinGeckoSource(ingestion, { batchWindowMs: 1, now: clock.now });
  const recorder = createRecorder({ now: clock.now });
  const engine = createMarketEngine({ source, recorder, now: clock.now });
  return { ingestion, source, engine, recorder, log: m.log, clock };
};

test('provider mappers: documented fields, null for missing/non-numeric, never zero', () => {
  const [c] = [...mapCoinMarkets([{ id: 'x', symbol: 'x', current_price: 10, high_24h: 12, low_24h: 8, total_volume: 'abc', market_cap: null }]).values()];
  assert.equal(c!.values.range_24h_proxy, 40);
  assert.equal(c!.values.volume_24h, null);
  assert.equal(c!.values.market_cap, null);
  assert.equal(c!.values.change_7d, null);
  const [p] = mapPoolList({ data: [{ attributes: { address: 'abc', name: 'A/B', reserve_in_usd: '1000' } }] });
  assert.equal(p!.values.reserve_usd, 1000);
  assert.equal(p!.values.price_change_h24, null);
  assert.equal(p!.values.transactions_h24, null);
  assert.deepEqual(aggregatePoolSample([]).sum_reserve_usd, null);
});

test('provider mappers: malformed payloads are rejected as UPSTREAM_INVALID', () => {
  for (const [fn, bad] of [[mapCoinMarkets, { not: 'array' }], [mapCoinMarkets, [{ symbol: 'no id' }]], [mapMarketChart, { prices: 'x' }], [mapPoolList, { data: [{ attributes: {} }] }], [mapPoolOhlcv, { data: {} }]] as const)
    assert.throws(() => (fn as (x: unknown, t?: number) => unknown)(bad, NOW), (e: AppError) => e.code === 'UPSTREAM_INVALID');
});

test('market_chart: trailing intraday point dropped; OHLCV current day dropped and sorted ascending', () => {
  const s = mapMarketChart(chart(5));
  assert.equal(s.price.length, 6);
  assert.ok(s.price.every(([t]) => t % 86_400_000 === 0));
  const o = mapPoolOhlcv({ data: { attributes: { ohlcv_list: [[TODAY / 1000, 1, 1, 1, 9, 9], [TODAY / 1000 - 86400, 1, 1, 1, 2, 5], [TODAY / 1000 - 172800, 1, 1, 1, 1, 4]] } } }, NOW);
  assert.deepEqual(o.close.map((p) => p[1]), [1, 2]);
});

test('error classification follows documented status/error codes', () => {
  assert.equal(classifyFailure(401, { status: { error_code: 10002 } }).code, 'PROVIDER_REJECTED');
  assert.equal(classifyFailure(401, { status: { error_code: 10011 } }).code, 'PROVIDER_REJECTED');
  assert.equal(classifyFailure(403, { status: { error_code: 10005 } }).code, 'PLAN_RESTRICTED');
  assert.equal(classifyFailure(429, {}, 30).retryAfterSeconds, 30);
  assert.equal(classifyFailure(400, { status: { error_code: 10014 } }).code, 'UPSTREAM_INVALID');
  assert.equal(classifyFailure(503, null).code, 'UPSTREAM_UNAVAILABLE');
});

test('1,000 concurrent players evaluating every built-in object ⇒ one upstream call per distinct source', async () => {
  const { engine, log, ingestion } = setup();
  await Promise.all(Array.from({ length: 1000 }, () => engine.evaluate(builtinObjects, { mode: 'live' })));
  const paths = log.urls.map((u) => new URL(u).pathname + (new URL(u).pathname.endsWith('market_chart') ? `?days=${new URL(u).searchParams.get('days')}` : ''));
  // coins batched into one call; history bucketed; categories once; trending + new once each.
  assert.equal(log.urls.filter((u) => u.includes('/coins/markets')).length, 1, paths.join('\n'));
  assert.equal(log.urls.filter((u) => u.includes('/coins/categories')).length, 1);
  assert.equal(log.urls.filter((u) => u.includes('trending_pools')).length, 1);
  assert.equal(log.urls.filter((u) => u.includes('new_pools')).length, 1);
  const histories = log.urls.filter((u) => u.includes('/market_chart'));
  assert.equal(new Set(histories).size, histories.length, 'no duplicate history calls');
  assert.ok(log.urls.length <= 8, `total upstream calls ${log.urls.length}`);
  const ids = new URL(log.urls.find((u) => u.includes('/coins/markets'))!).searchParams.get('ids')!.split(',');
  assert.deepEqual(ids, [...ids].sort());
  assert.ok(ingestion.status().stats.deduplicated + ingestion.status().stats.cacheHits > 0 || log.urls.length <= 8);
  // Within the refresh interval, further players hit cache only.
  const before = log.urls.length;
  await engine.evaluate(builtinObjects, { mode: 'live' });
  assert.equal(log.urls.length, before);
});

test('credentials: sent only as the documented header, never in URLs, responses or logs', async () => {
  const lines: string[] = [];
  const m = mockFetcher();
  const ing = createIngestion({ key: KEY, plan: 'demo', fetcher: m.fetcher, now: () => NOW, log: createLogger({ level: 'debug', write: (l) => lines.push(l) }) });
  const engine = createMarketEngine({ source: createCoinGeckoSource(ing, { batchWindowMs: 1, now: () => NOW }), recorder: createRecorder({ now: () => NOW }), now: () => NOW });
  const r = await engine.evaluate([builtinObject('mo.solana.change-24h')!], { mode: 'live' });
  assert.equal(m.log.headers[0]!['x-cg-demo-api-key'], KEY);
  assert.ok(m.log.urls.every((u) => u.startsWith('https://api.coingecko.com/api/v3/') && !u.includes(KEY)));
  assert.ok(!JSON.stringify(r).includes(KEY));
  assert.ok(!JSON.stringify(ing.status()).includes(KEY));
  assert.ok(!lines.join('').includes(KEY));
  const pro = mockFetcher();
  await createIngestion({ key: KEY, plan: 'pro', fetcher: pro.fetcher }).request({ key: 'k', group: 'g', path: '/coins/categories', ttlMs: 0, map: (x) => x });
  assert.ok(pro.log.urls[0]!.startsWith('https://pro-api.coingecko.com/api/v3/'));
  assert.equal(pro.log.headers[0]!['x-cg-pro-api-key'], KEY);
});

test('provider outage: exponential backoff per endpoint family, no upstream calls while backing off', async () => {
  let fail = true;
  const { source, log, clock, ingestion } = setup({ '/coins/categories$': () => (fail ? { status: 503, body: {} } : { body: [] }) }, { backoffMs: 1000 });
  await assert.rejects(source.categories(0, 0), /503/);
  await assert.rejects(source.categories(0, 0), /backing off/);
  assert.equal(log.urls.length, 1);
  clock.advance(1001);
  await assert.rejects(source.categories(0, 0), /503/);
  clock.advance(1500); // second backoff = 2000 ms
  await assert.rejects(source.categories(0, 0), /backing off/);
  assert.equal(log.urls.length, 2);
  // Another endpoint family is unaffected.
  await source.coin('solana', 0, 0);
  assert.equal(ingestion.status().backoff[0]!.group, 'coins/categories');
  clock.advance(5000);
  fail = false;
  await source.categories(0, 0);
  assert.equal(ingestion.status().backoff.length, 0);
});

test('429 honours Retry-After; rejected key pauses all families; plan restriction surfaces clearly', async () => {
  const a = setup({ '/coins/categories$': () => ({ status: 429, body: {}, headers: { 'retry-after': '42' } }) });
  await assert.rejects(a.source.categories(0, 0), /429/);
  const st = a.ingestion.status().backoff[0]!;
  assert.equal(Date.parse(st.retryAt) - NOW, 42_000);
  const b = setup({ '/coins/categories$': () => ({ status: 401, body: { status: { error_code: 10011, error_message: 'x' } } }) });
  await assert.rejects(b.source.categories(0, 0), (e: AppError) => e.code === 'PROVIDER_REJECTED');
  await assert.rejects(b.source.coin('solana', 0, 0), (e: AppError) => e.code === 'PROVIDER_REJECTED' && /backing off/.test(e.message));
  const c = setup({ '/ohlcv/day$': () => ({ status: 403, body: { status: { error_code: 10005 } } }) });
  await assert.rejects(c.source.poolHistory(POOL_A, 10, { ttlMs: 0, lastGoodMs: 0 }), (e: AppError) => e.code === 'PLAN_RESTRICTED');
});

test('graceful failure: last-good response served only within the allowed age, flagged as such', async () => {
  let fail = false;
  const { source, clock } = setup({ '/coins/categories$': () => (fail ? { status: 500, body: {} } : { body: [{ id: 'real-world-assets-rwa', market_cap: 1, market_cap_change_24h: 1, volume_24h: 1 }] }) }, { backoffMs: 1 });
  await source.categories(0, 0);
  fail = true;
  clock.advance(60_000);
  assert.equal((await source.categories(0, 0)).cached, true, 'within the 300 s category TTL: plain cache hit');
  clock.advance(340_000);
  const served = await source.categories(0, 600_000);
  assert.equal(served.servedAfterFailure, true);
  clock.advance(300_000);
  await assert.rejects(source.categories(0, 600_000), /500|backing off/);
});

test('malformed 200 responses fail (and still count a credit, as documented)', async () => {
  const { source, ingestion } = setup({ '/coins/categories$': () => ({ body: { unexpected: true } }) });
  await assert.rejects(source.categories(0, 0), (e: AppError) => e.code === 'UPSTREAM_INVALID');
  assert.equal(ingestion.status().budget.dailyUsed, 1);
  const failing = setup({ '/coins/categories$': () => ({ status: 500, body: {} }) });
  await assert.rejects(failing.source.categories(0, 0));
  assert.equal(failing.ingestion.status().budget.dailyUsed, 0, 'failed requests consume no credits');
});

test('budgets: daily and monthly credit limits are enforced and reset on period change', async () => {
  const { ingestion, clock } = setup({}, { dailyBudget: 2, monthlyCredits: 3 });
  const req = (k: string) => ingestion.request({ key: k, group: 'g', path: '/coins/categories', ttlMs: 0, map: (x) => x });
  await req('a'); await req('b');
  await assert.rejects(req('c'), (e: AppError) => e.code === 'BUDGET_EXHAUSTED' && /Daily/.test(e.message));
  clock.advance(86_400_000);
  await req('d');
  await assert.rejects(req('e'), (e: AppError) => e.code === 'BUDGET_EXHAUSTED' && /Monthly/.test(e.message));
  assert.equal(ingestion.status().stats.budgetRejections, 2);
  clock.advance(31 * 86_400_000);
  await req('f');
});

test('exhausted budget during play: affected readings are unavailable, nothing synthetic is substituted', async () => {
  const { engine } = setup({}, { dailyBudget: 0 });
  const [r] = await engine.evaluate([builtinObject('mo.solana.change-24h')!], { mode: 'live' });
  assert.equal(r!.status, 'unavailable');
  assert.match(r!.reasons.join(' '), /budget exhausted/i);
  assert.equal(r!.sources.length, 0);
});

test('rate limiter queues within maxQueueMs and fails fast beyond it', async () => {
  const { ingestion } = setup({}, { ratePerMinute: 2, maxQueueMs: 120_000 });
  const req = (k: string) => ingestion.request({ key: k, group: 'g', path: '/coins/categories', ttlMs: 0, map: (x) => x });
  await req('a'); await req('b');
  await req('c'); // waits (fake clock) for the window to roll
  assert.equal(ingestion.status().stats.rateLimitWaits, 1);
  const strict = setup({}, { ratePerMinute: 1, maxQueueMs: 1000 });
  const r2 = (k: string) => strict.ingestion.request({ key: k, group: 'g', path: '/coins/categories', ttlMs: 0, map: (x) => x });
  await r2('a');
  await assert.rejects(r2('b'), (e: AppError) => e.code === 'RATE_LIMITED');
});

test('retention: nothing is served from cache beyond the retention window (≤ 24 h)', async () => {
  const { source, log, clock, ingestion } = setup({}, { retentionMs: 3_600_000 });
  await source.categories(10 * 3_600_000, 0);
  clock.advance(3_600_001);
  await source.categories(10 * 3_600_000, 0);
  assert.equal(log.urls.length, 2);
  ingestion.sweep();
  assert.equal(createIngestion({ key: 'x', retentionMs: 999 * 3_600_000 }).status().cache.retentionHours, 24, 'capped at 24 h');
});

test('batching: unknown coin ids resolve to missing, chunks respect the 250-id limit', async () => {
  const { source, log } = setup();
  const ids = Array.from({ length: 260 }, (_, i) => `coin-${i}`);
  const got = await Promise.all([...ids, 'unknown-coin'].map((id) => source.coin(id, 0, 0)));
  assert.equal(got.at(-1)!.value, null);
  const calls = log.urls.filter((u) => u.includes('/coins/markets'));
  assert.equal(calls.length, 2);
  assert.ok(calls.every((u) => new URL(u).searchParams.get('ids')!.split(',').length <= 250));
  const pools = await Promise.all([POOL_A, POOL_B].map((a) => source.pool(a, 0, 0)));
  assert.equal(pools[1]!.value, null, 'pool not returned by provider ⇒ missing');
  assert.equal(log.urls.filter((u) => u.includes('/pools/multi/')).length, 1);
});

test('history bucketing shares one call across window lengths', () => {
  assert.equal(bucketDays(7), 8);
  assert.equal(bucketDays(8), 31);
  assert.equal(bucketDays(30), 31);
  assert.equal(bucketDays(365), 366);
  assert.equal(coin('a', 1).id, 'a');
});
