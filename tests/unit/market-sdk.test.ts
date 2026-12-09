import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../src/market/sdk/math.ts';
import { analyzeTransform, parseMarketObject, sourceKey, type TransformNode, type SourceRef } from '../../src/market/sdk/schema.ts';
import { evaluateTransform, readObject, type Fetched, type Provenance } from '../../src/market/sdk/evaluate.ts';
import { builtinObjects, builtinObject } from '../../src/market/sdk/builtins.ts';
import { compileLegacyRule } from '../../src/market/sdk/legacy.ts';
import { metricCatalog, datasets } from '../../src/market/sdk/catalog.ts';
import { createMarketEngine } from '../../src/market/engine.ts';
import { createRecorder } from '../../src/market/ingestion/recorder.ts';
import { gameParameters } from '../../src/game/rules.ts';
import { gameSnapshot, demoSnapshot } from '../../src/market/index.ts';
import { templates } from '../../src/spec/templates.ts';
import { AppError } from '../../src/platform/errors.ts';

const DAY = 86_400_000;
const series = (vals: number[]): M.Point[] => vals.map((v, i) => [i * DAY, v] as const);
const prov: Provenance = { provider: 'coingecko', endpoint: 'test', mode: 'live', dataTimestamp: null, retrievedAt: null, cached: false, servedAfterFailure: false, notes: [] };
const coinRef: SourceRef = { dataset: 'coin', assetId: 'solana' };
const histRef: SourceRef = { dataset: 'coin-history', assetId: 'solana', days: 5 };
const data = (entries: [SourceRef, Fetched][]) => new Map(entries.map(([r, f]) => [sourceKey(r), f]));
const scalars = (values: Record<string, number | null>, p: Partial<Provenance> = {}): Fetched => ({ ok: true, datum: { kind: 'scalar', values, provenance: { ...prov, ...p } } });
const hist = (s: Record<string, M.Point[]>): Fetched => ({ ok: true, datum: { kind: 'series', series: s, provenance: prov } });
const evalS = (n: TransformNode, d: Map<string, Fetched>) => { const v = evaluateTransform(n, d); return v.kind === 'scalar' ? v.v : NaN; };
const metric = (source: SourceRef, m: string): TransformNode => ({ op: 'metric', source, metric: m });

test('math: SMA, EMA, returns and percent change are exact and deterministic', () => {
  const p = series([1, 2, 3, 4, 5]);
  assert.deepEqual(M.sma(p, 2).map((x) => x[1]), [1.5, 2.5, 3.5, 4.5]);
  assert.deepEqual(M.sma(p, 2).map((x) => x[0]), [1, 2, 3, 4].map((i) => i * DAY));
  const e = M.ema(p, 3); // seed = 2, alpha = 0.5 → 3, 4
  assert.deepEqual(e.map((x) => x[1]), [2, 3, 4]);
  assert.deepEqual(M.returns(series([100, 110]), 'simple')!.map((x) => Number(x[1].toFixed(12))), [0.1]);
  assert.equal(M.returns(series([1, 0]), 'log'), null);
  assert.equal(M.pctChange(series([50, 60, 75])), 50);
  assert.equal(M.pctChange(series([50, 60, 75]), 1), 25);
  assert.equal(M.pctChange(series([50]), 1), null);
  assert.equal(M.pctChange(series([0, 5])), null);
  assert.deepEqual(M.sma(p, 9), []);
});

test('realized volatility: closed-form check, daily-spacing and length requirements', () => {
  const a = Math.log(1.1);
  const r = M.realizedVolatility(series([100, 110, 100, 110, 100]), 4, 365);
  // returns a,−a,a,−a → mean 0, sample variance 4a²/3
  assert.ok(Math.abs(r.value! - a * Math.sqrt(4 / 3) * Math.sqrt(365) * 100) < 1e-9);
  assert.equal(M.realizedVolatility(series([100, 101]), 4).value, null);
  const hourly: M.Point[] = [100, 101, 102, 103, 104].map((v, i) => [i * 3_600_000, v]);
  assert.match(M.realizedVolatility(hourly, 4).reason!, /not daily/);
  assert.equal(M.realizedVolatility(series([100, 100, 100, 100, 100]), 4).value, 0);
});

test('transforms: normalize, invert, clamp, scale, threshold, weighted, relative', () => {
  const d = data([[coinRef, scalars({ change_24h: 5, change_7d: -10, price: 100, volume_24h: null })], [{ dataset: 'coin', assetId: 'bitcoin' }, scalars({ change_7d: 2, price: 50 })]]);
  const c24 = metric(coinRef, 'change_24h');
  assert.equal(evalS({ op: 'normalize', input: c24, min: -20, max: 20 }, d), 0.625);
  assert.equal(evalS({ op: 'normalize', input: c24, min: 10, max: 20 }, d), 0);
  assert.equal(evalS({ op: 'invert', input: { op: 'normalize', input: c24, min: -20, max: 20 }, min: 0, max: 1 }, d), 0.375);
  assert.equal(evalS({ op: 'clamp', input: c24, min: 0, max: 3 }, d), 3);
  assert.equal(evalS({ op: 'scale', input: c24, factor: 2, offset: 1 }, d), 11);
  const steps = [{ min: 0, value: 1 }, { min: 4, value: 2 }, { min: 10, value: 3 }];
  assert.equal(evalS({ op: 'threshold', input: c24, steps, below: 0 }, d), 2);
  assert.equal(evalS({ op: 'threshold', input: metric(coinRef, 'change_7d'), steps, below: -1 }, d), -1);
  const btc = { dataset: 'coin' as const, assetId: 'bitcoin' };
  assert.equal(evalS({ op: 'relative', a: metric(coinRef, 'change_7d'), b: metric(btc, 'change_7d'), method: 'difference' }, d), -12);
  assert.equal(evalS({ op: 'relative', a: metric(coinRef, 'price'), b: metric(btc, 'price'), method: 'ratio' }, d), 2);
  assert.equal(evalS({ op: 'relative', a: metric(coinRef, 'price'), b: metric(btc, 'price'), method: 'percentDifference' }, d), 100);
  const w = (missing: 'reject' | 'renormalize'): TransformNode => ({ op: 'weighted', missing, inputs: [{ input: { op: 'const', value: 1 }, weight: 3 }, { input: { op: 'const', value: 0 }, weight: 1 }, { input: metric(coinRef, 'volume_24h'), weight: 4 }] });
  assert.equal(evalS(w('reject'), d), null);
  assert.equal(evalS(w('renormalize'), d), 0.75);
});

test('series transforms on history: last, sma, pctChange chain', () => {
  const d = data([[histRef, hist({ price: series([10, 20, 30, 40, 50]) })]]);
  const p = metric(histRef, 'price');
  assert.equal(evalS({ op: 'last', input: p }, d), 50);
  assert.equal(evalS({ op: 'last', input: { op: 'sma', input: p, periods: 5 } }, d), 30);
  assert.equal(evalS({ op: 'pctChange', input: p, periods: 4 }, d), 400);
  assert.equal(evalS({ op: 'pctChange', input: { op: 'returns', input: p, method: 'simple' } }, d), -75);
});

test('static analysis rejects kind mismatches, unknown metrics, oversize trees', () => {
  assert.match(analyzeTransform({ op: 'last', input: metric(coinRef, 'price') }).issues[0]!.message, /requires a series/);
  assert.match(analyzeTransform({ op: 'normalize', input: metric(histRef, 'price'), min: 0, max: 1 }).issues[0]!.message, /requires a scalar/);
  assert.match(analyzeTransform(metric(coinRef, 'liquidity')).issues[0]!.message, /not a coin metric/);
  let deep: TransformNode = metric(coinRef, 'price');
  for (let i = 0; i < 10; i++) deep = { op: 'scale', input: deep, factor: 1, offset: 0 };
  assert.ok(analyzeTransform(deep).issues.some((i) => /nesting/.test(i.message)));
  assert.throws(() => parseMarketObject({ ...builtinObjects[0], transform: metric(histRef, 'price') }), /must produce a scalar/);
  assert.throws(() => parseMarketObject({ ...builtinObjects[0], input: { min: 5, max: 5 } }), (e: AppError) => e.details!.some((d) => d.path === 'input.max'));
  assert.throws(() => parseMarketObject({ ...builtinObjects[0], transform: { op: 'eval', code: 'process.exit()' } }), AppError);
});

test('every built-in Market Object is valid and references only catalogued metrics', () => {
  assert.ok(builtinObjects.length >= 15);
  assert.equal(new Set(builtinObjects.map((o) => o.id)).size, builtinObjects.length);
  for (const o of builtinObjects) {
    assert.deepEqual(analyzeTransform(o.transform).issues, [], o.id);
    assert.ok(o.methodology.length > 10 && o.stalenessSeconds > 0 && o.refreshSeconds >= 30);
  }
  for (const m of metricCatalog) assert.ok(datasets[m.dataset], m.id);
  // The high-low proxy is never labelled as volatility; realized volatility is separate.
  assert.match(builtinObject('mo.solana.range-proxy-24h')!.methodology, /NOT realized volatility/);
  assert.equal(builtinObject('mo.solana.realized-vol-30d')!.transform.op, 'realizedVolatility');
});

test('reading: missing metric → unavailable with reason; never zero', () => {
  const obj = builtinObject('mo.solana.change-24h')!;
  const r = readObject(obj, data([[coinRef, scalars({ change_24h: null })]]), { mode: 'live', now: Date.now() });
  assert.equal(r.status, 'unavailable');
  assert.equal(r.output, null);
  assert.match(r.reasons.join(' '), /not reported/);
  const f = readObject(obj, data([[coinRef, { ok: false, code: 'UPSTREAM_UNAVAILABLE', message: 'CoinGecko responded 503' }]]), { mode: 'live', now: Date.now() });
  assert.equal(f.status, 'unavailable');
  assert.match(f.reasons.join(' '), /503/);
});

test('reading: staleness threshold flags or rejects per policy; output mapping and inversion', () => {
  const now = Date.UTC(2026, 0, 1, 12);
  const old = new Date(now - 2000_000).toISOString();
  const base = builtinObject('mo.solana.change-24h')!;
  const d = data([[coinRef, scalars({ change_24h: 10 }, { dataTimestamp: old, retrievedAt: new Date(now).toISOString() })]]);
  const flagged = readObject(base, d, { mode: 'live', now });
  assert.equal(flagged.status, 'stale');
  assert.equal(flagged.ageSeconds, 2000);
  assert.equal(flagged.output, 75);
  const strict = readObject({ ...base, policy: { ...base.policy, onStale: 'reject' } }, d, { mode: 'live', now });
  assert.equal(strict.status, 'unavailable');
  const inverted = readObject({ ...base, output: { low: 100, high: 0 } }, d, { mode: 'live', now });
  assert.equal(inverted.output, 25);
  assert.equal(readObject(base, d, { mode: 'historical', now }).status, 'ok', 'staleness does not apply to historical data');
});

test('reading: last-good data after provider failure is labelled and bounded by policy', () => {
  const now = Date.UTC(2026, 0, 1, 12);
  const base = builtinObject('mo.solana.change-24h')!; // serve-last-good, 900 s
  const lastGood = (ageS: number) => data([[coinRef, scalars({ change_24h: 0 }, { servedAfterFailure: true, cached: true, retrievedAt: new Date(now - ageS * 1000).toISOString(), dataTimestamp: new Date(now - ageS * 1000).toISOString() })]]);
  const ok = readObject(base, lastGood(300), { mode: 'live', now });
  assert.equal(ok.status, 'stale');
  assert.match(ok.reasons.join(' '), /serving last good/);
  assert.equal(readObject(base, lastGood(1200), { mode: 'live', now }).status, 'unavailable');
  assert.equal(readObject({ ...base, policy: { ...base.policy, onProviderFailure: 'reject' } }, lastGood(10), { mode: 'live', now }).status, 'unavailable');
});

test('legacy inline rules compile to Market Objects with identical sandbox parameters to v0.2', async () => {
  const engine = createMarketEngine({ source: null, recorder: createRecorder({ now: Date.now }) });
  for (const scenario of ['normal', 'storm', 'quiet'] as const) {
    for (const spec of templates) {
      const expected = gameParameters(spec, gameSnapshot(demoSnapshot('coins', scenario), demoSnapshot('pools', scenario)));
      const got = await engine.resolveSpec(spec, { mode: 'sandbox', scenario, seed: 42 });
      for (const r of spec.rules) if ('asset' in r) assert.equal(got.params[r.target], expected[r.target], `${spec.title} ${scenario} ${r.target}`);
      assert.ok(Object.values(got.params).every((v) => v !== null), `${spec.title}: all bindings resolve in sandbox`);
    }
  }
  assert.match((compileLegacyRule({ target: 'x', asset: 'solana', metric: 'liquidity', min: 0, max: 1, low: 0, high: 1 }) as { error: string }).error, /not available/);
});

test('engine: Market Object rules map normalized value into the game range; sandbox is deterministic', async () => {
  const engine = createMarketEngine({ source: null, recorder: createRecorder({ now: Date.now }) });
  const spec = { ...templates[0]!, rules: [{ target: 'production', object: 'mo.solana-trending.volume-24h', low: 50, high: 150 }, { target: 'storm', object: 'mo.solana.realized-vol-30d', low: 0, high: 100 }] };
  const a = await engine.resolveSpec(spec, { mode: 'sandbox', scenario: 'storm', seed: 7 });
  const b = await engine.resolveSpec(spec, { mode: 'sandbox', scenario: 'storm', seed: 7 });
  assert.deepEqual(a.params, b.params);
  assert.ok(a.params.production! >= 50 && a.params.production! <= 150);
  const quiet = await engine.resolveSpec(spec, { mode: 'sandbox', scenario: 'quiet', seed: 7 });
  assert.ok(quiet.params.storm! < a.params.storm!, 'storm scenario has higher realized volatility');
  assert.ok(a.bindings.every((x) => x.reading.sources.every((s) => s.provider === 'sandbox')));
  await assert.rejects(engine.resolveSpec(spec, { mode: 'live' }), (e: AppError) => e.code === 'LIVE_DATA_NOT_CONFIGURED');
  await assert.rejects(engine.resolveSpec(spec, { mode: 'historical', asOf: '2026-06-01' }), (e: AppError) => e.code === 'LIVE_DATA_NOT_CONFIGURED');
});
