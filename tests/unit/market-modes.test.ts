import test from 'node:test';
import assert from 'node:assert/strict';
import { createIngestion } from '../../src/market/ingestion/ingestion.ts';
import { createCoinGeckoSource } from '../../src/market/ingestion/source.ts';
import { createRecorder } from '../../src/market/ingestion/recorder.ts';
import { createMarketEngine } from '../../src/market/engine.ts';
import { createCaptureService, inputHash } from '../../src/market/captures.ts';
import { createHistoricalProvider } from '../../src/market/modes/historical.ts';
import { createSandboxProvider } from '../../src/market/modes/sandbox.ts';
import { builtinObject, builtinObjects } from '../../src/market/sdk/builtins.ts';
import { createFileRepository } from '../../src/persistence/file.ts';
import { templates } from '../../src/spec/templates.ts';
import type { AppError } from '../../src/platform/errors.ts';
import { NOW, POOL_A, mockFetcher } from './cg-mock.ts';

const DAY = 86_400_000;
function live(now = () => NOW, over = {}) {
  const m = mockFetcher(over);
  const ing = createIngestion({ key: 'k-123456789', plan: 'demo', fetcher: m.fetcher, now });
  const source = createCoinGeckoSource(ing, { batchWindowMs: 1, now });
  const recorder = createRecorder({ now });
  return { engine: createMarketEngine({ source, recorder, now }), source, log: m.log };
}

test('live mode: genuine-shaped responses with data and retrieval timestamps and attribution sources', async () => {
  const { engine } = live();
  const [chg, vol, rwa, liq] = await engine.evaluate(['mo.solana.change-24h', 'mo.solana.realized-vol-30d', 'mo.rwa.market-cap-change-24h', 'mo.solana-trending.liquidity'].map((id) => builtinObject(id)!), { mode: 'live' });
  assert.equal(chg!.status, 'ok');
  assert.equal(chg!.raw, 2);
  assert.equal(chg!.dataTimestamp, new Date(NOW - 30_000).toISOString());
  assert.equal(chg!.ageSeconds, 30);
  assert.equal(chg!.sources[0]!.provider, 'coingecko');
  assert.equal(vol!.status, 'ok');
  assert.ok(vol!.raw! > 0);
  assert.equal(rwa!.raw, 1.25);
  assert.equal(liq!.raw, 3000000.5);
  assert.equal(liq!.sources[0]!.provider, 'geckoterminal');
});

test('live mode: liquidity change derives only from MOD-recorded observations', async () => {
  let t = NOW;
  let reserve = 1_000_000;
  const { engine } = live(() => t, { 'trending_pools$': () => ({ body: { data: [{ attributes: { address: POOL_A, name: 'A', reserve_in_usd: String(reserve), volume_usd: { h1: '1', h24: '24' } } }] } }) });
  const obj = builtinObject('mo.solana-trending.liquidity-change-6h')!;
  const [first] = await engine.evaluate([obj], { mode: 'live' });
  assert.equal(first!.status, 'unavailable', 'one observation is not a change');
  t += 61_000; reserve = 1_100_000;
  const [second] = await engine.evaluate([obj], { mode: 'live' });
  assert.equal(second!.status, 'ok');
  assert.ok(Math.abs(second!.raw! - 10) < 1e-9);
  assert.equal(second!.sources[0]!.provider, 'mod-recorder');
});

test('historical mode: as-of values computed from daily history; live-only datasets reported missing', async () => {
  const { source, log } = live();
  const asOf = new Date(NOW - 40 * DAY).toISOString().slice(0, 10);
  const engine = createMarketEngine({ source, recorder: createRecorder({ now: () => NOW }), now: () => NOW });
  const ids = ['mo.solana.change-24h', 'mo.solana.realized-vol-30d', 'mo.solana-vs-bitcoin.7d', 'mo.rwa.market-cap-change-24h', 'mo.solana.range-proxy-24h', 'mo.solana-trending.liquidity'];
  const rs = await engine.evaluate(ids.map((id) => builtinObject(id)!), { mode: 'historical', asOf });
  const by = Object.fromEntries(rs.map((r, i) => [ids[i], r]));
  assert.equal(by['mo.solana.change-24h']!.status, 'ok');
  assert.equal(by['mo.solana.change-24h']!.dataTimestamp, asOf + 'T00:00:00.000Z');
  assert.equal(by['mo.solana.realized-vol-30d']!.status, 'ok');
  assert.equal(by['mo.solana-vs-bitcoin.7d']!.status, 'ok');
  // Live-only data resolves historically ONLY through its declared, labelled proxy…
  for (const id of ['mo.rwa.market-cap-change-24h', 'mo.solana-trending.liquidity', 'mo.solana.range-proxy-24h']) {
    assert.equal(by[id]!.status, 'ok', id);
    assert.ok(by[id]!.proxy, `${id} is labelled as a proxy`);
    assert.match(by[id]!.reasons[0]!, /^historical proxy: /);
  }
  assert.equal(by['mo.solana.change-24h']!.proxy, undefined, 'real history is never labelled a proxy');
  // …and without one it is reported missing, never approximated.
  const bare = ['mo.rwa.market-cap-change-24h', 'mo.solana-trending.liquidity', 'mo.solana.range-proxy-24h'].map((id) => { const { historicalProxy: _p, ...o } = builtinObject(id)!; return o as typeof builtinObjects[number]; });
  const rsBare = await engine.evaluate(bare, { mode: 'historical', asOf });
  assert.ok(rsBare.every((r) => r.status === 'unavailable' && !r.proxy));
  assert.match(rsBare[0]!.reasons.join(' '), /no historical data/);
  assert.ok(log.urls.some((u) => u.includes('/market_chart/range') && u.includes('interval=daily')));
  assert.ok(log.urls.filter((u) => u.includes('/market_chart/range') && u.includes('/solana/')).length === 1, 'one range call per coin shared by all objects');
});

test('historical mode: date validation and computed changes match the source series', async () => {
  const { source } = live();
  assert.throws(() => createHistoricalProvider(source, { asOf: new Date(NOW).toISOString().slice(0, 10), now: () => NOW }), /before today/);
  assert.throws(() => createHistoricalProvider(source, { asOf: '2020-01-01', now: () => NOW }), /within the last/);
  const asOf = new Date(NOW - 10 * DAY).toISOString().slice(0, 10);
  const h = createHistoricalProvider(source, { asOf, now: () => NOW });
  const d = await h.fetch({ dataset: 'coin', assetId: 'solana' }, { ttlMs: 0, lastGoodMs: 0 });
  assert.equal(d.kind, 'scalar');
  const hist = await h.fetch({ dataset: 'coin-history', assetId: 'solana', days: 8 }, { ttlMs: 0, lastGoodMs: 0 });
  assert.equal(hist.kind, 'series');
  if (d.kind === 'scalar' && hist.kind === 'series') {
    const p = hist.series.price!;
    assert.equal(p.at(-1)![0], Date.parse(asOf + 'T00:00:00Z'));
    assert.ok(Math.abs(d.values.change_7d! - (p.at(-1)![1] / p.at(-8)![1] - 1) * 100) < 1e-9);
    assert.equal(d.values.change_1h, null);
  }
});

test('sandbox mode: deterministic, seedable, clearly synthetic, covers every dataset', async () => {
  const a = createSandboxProvider({ scenario: 'normal', seed: 1 });
  const b = createSandboxProvider({ scenario: 'normal', seed: 1 });
  const c = createSandboxProvider({ scenario: 'normal', seed: 2 });
  const ref = { dataset: 'coin-history' as const, assetId: 'solana', days: 31 };
  const [x, y, z] = await Promise.all([a, b, c].map((p) => p.fetch(ref, { ttlMs: 0, lastGoodMs: 0 })));
  assert.deepEqual(x, y);
  assert.notDeepEqual(x, z);
  assert.match(x!.provenance.notes[0]!, /not market data/);
  const engine = createMarketEngine({ source: null, recorder: createRecorder({ now: () => NOW }) });
  const rs = await engine.evaluate(builtinObjects, { mode: 'sandbox', scenario: 'storm', seed: 42 });
  assert.ok(rs.every((r) => r.status === 'ok'), rs.filter((r) => r.status !== 'ok').map((r) => `${r.objectId}: ${r.reasons}`).join('\n'));
  assert.ok(rs.every((r) => r.sources.every((s) => s.provider === 'sandbox' && s.retrievedAt === null)));
});

test('captures: identical inputs for every player, stable hash, raw values purged after retention', async () => {
  let t = NOW;
  const { engine } = live(() => t);
  const repo = createFileRepository(null);
  const caps = createCaptureService(repo, engine, { retentionMs: 3_600_000, now: () => t });
  const spec = { ...templates[0]!, rules: [{ target: 'production', object: 'mo.solana-trending.volume-24h', low: 60, high: 200 }, { target: 'storm', object: 'mo.solana.change-24h', low: 0, high: 100 }] };
  const c = await caps.create(spec, { mode: 'live' });
  assert.equal(c.inputHash, inputHash({ mode: c.mode, spec: c.spec, params: c.params, play: c.play }));
  assert.equal(c.rawRetained, true);
  assert.ok(c.readings.every((r) => !('raw' in (r as { reading: object }).reading)), 'raw values are kept out of permanent readings');
  const p1 = await caps.get(c.id), p2 = await caps.get(c.id);
  assert.deepEqual(p1.params, p2.params);
  t += 3_600_001;
  assert.equal((await caps.get(c.id)).raw, null, 'retention enforced on read');
  assert.equal(await caps.purge(), 1);
  assert.deepEqual((await caps.get(c.id)).params, c.params, 'locked game inputs survive purge');
  const sandbox = await caps.create(spec, { mode: 'sandbox', scenario: 'quiet', seed: 42 });
  assert.equal(sandbox.rawExpiresAt, null);
  const badSpec = { ...spec, rules: [{ target: 'production', asset: 'solana', metric: 'liquidity' as const, min: 0, max: 1, low: 60, high: 200 }, spec.rules[1]!] };
  await assert.rejects(caps.create(badSpec, { mode: 'sandbox', scenario: 'normal', seed: 42 }), (e: AppError) => e.code === 'DATA_UNAVAILABLE');
});
