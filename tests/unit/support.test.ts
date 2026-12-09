// Static data-mode support: the UI only offers modes a game can actually resolve.
import test from 'node:test';
import assert from 'node:assert/strict';
import { modeBlockers, objectModes } from '../../src/market/sdk/support.ts';
import { builtinObject } from '../../src/market/sdk/builtins.ts';
import { templates } from '../../src/spec/templates.ts';
import { createMarketEngine } from '../../src/market/engine.ts';
import { createRecorder } from '../../src/market/ingestion/recorder.ts';
import { createIngestion } from '../../src/market/ingestion/ingestion.ts';
import { createCoinGeckoSource } from '../../src/market/ingestion/source.ts';
import { NOW, mockFetcher } from './cg-mock.ts';

test('object modes: pool samples and categories reach historical mode only through declared proxies; recorded data stays live-only', () => {
  assert.deepEqual(objectModes(builtinObject('mo.solana-trending.liquidity')!), ['live', 'historical', 'sandbox'], 'via SOL market-cap proxy');
  assert.deepEqual(objectModes(builtinObject('mo.category.layer-1.change-24h')!), ['live', 'historical', 'sandbox'], 'via ETH proxy');
  const { historicalProxy: _p, ...noProxy } = builtinObject('mo.solana-trending.liquidity')!;
  assert.deepEqual(objectModes(noProxy as never), ['live', 'sandbox'], 'without the proxy the primary data is live-only');
  assert.deepEqual(objectModes(builtinObject('mo.solana-trending.liquidity-change-6h')!), ['live', 'sandbox'], 'MOD-recorded data has no history');
  assert.deepEqual(objectModes(builtinObject('mo.solana.realized-vol-30d')!), ['live', 'historical', 'sandbox']);
  assert.deepEqual(objectModes(builtinObject('mo.solana-vs-bitcoin.7d')!), ['live', 'historical', 'sandbox']);
  // A renormalizing composite is available if any component is.
  assert.ok(objectModes(builtinObject('mo.market.heat')!).includes('historical'));
});

test('mode blockers: flagships run in every mode; a live-only binding blocks historical by name', () => {
  for (const t of templates) assert.deepEqual(modeBlockers(t, 'historical'), [], t.title);
  // Bind intensity to MOD-recorded data, which has no history and no proxy.
  const recorded = { ...templates[1]!, rules: templates[1]!.rules.map((r) => (r.target === 'intensity' ? { target: 'intensity', object: 'mo.solana-trending.liquidity-change-6h', low: 10, high: 90 } : r)) } as typeof templates[1];
  assert.deepEqual(modeBlockers(recorded, 'historical').map((b) => b.target), ['intensity']);
  for (const t of templates) {
    assert.deepEqual(modeBlockers(t, 'live'), [], `${t.title} live`);
    assert.deepEqual(modeBlockers(t, 'sandbox'), [], `${t.title} sandbox`);
  }
  const history = { ...templates[1]!, rules: [{ target: 'density', object: 'mo.solana.realized-vol-30d', low: 20, high: 90 }] } as typeof templates[1];
  assert.deepEqual(modeBlockers(history, 'historical'), []);
});

test('static analysis agrees with the engine: blocked targets are exactly the unavailable historical readings', async () => {
  // Documentation-shaped mock provider: exactly the statically blocked bindings come back unavailable.
  const now = () => NOW;
  const ing = createIngestion({ key: 'k-123456789', plan: 'demo', fetcher: mockFetcher().fetcher, now });
  const engine = createMarketEngine({ source: createCoinGeckoSource(ing, { batchWindowMs: 1, now }), recorder: createRecorder({ now }), now });
  const recorded = { ...templates[1]!, rules: templates[1]!.rules.map((r) => (r.target === 'intensity' ? { target: 'intensity', object: 'mo.solana-trending.liquidity-change-6h', low: 10, high: 90 } : r)) } as typeof templates[1];
  for (const t of [...templates, recorded]) {
    const res = await engine.resolveSpec(t, { mode: 'historical', asOf: '2026-11-20' } as never);
    const noHistory = res.bindings.filter((b) => b.value === null).map((b) => b.target).sort();
    assert.deepEqual(noHistory, modeBlockers(t, 'historical').map((b) => b.target).sort(), t.title);
  }
});
