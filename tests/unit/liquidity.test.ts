import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarketEngine } from '../../src/market/engine.ts';
import { createRecorder } from '../../src/market/ingestion/recorder.ts';
import { liquiditySpec, liquidityComparison, DEMO_SEED } from '../../src/spec/liquidity.ts';
import { checkSpec } from '../../src/spec/schema.ts';
import { buildLayout, type ArcadeParams } from '../../src/game/games/arcade.ts';
import { projects } from '../../src/client/studio/project.ts';

const engine = createMarketEngine({ source: null, recorder: createRecorder({ now: Date.now, retentionMs: 864e5 }) });

test('one-snapshot comparison matches engine output for each rule and preserves every other input', async () => {
  for (const scenario of ['storm', 'normal', 'quiet'] as const) {
    const mode = { mode: 'sandbox' as const, scenario, seed: DEMO_SEED };
    const source = await engine.resolveSpec(liquiditySpec(), mode);
    const before = structuredClone(source);
    for (const rule of ['original', 'reversed'] as const) {
      assert.equal(checkSpec(liquiditySpec('Creator', rule)).ok, true);
      const projected = liquidityComparison(source, rule);
      const resolved = await engine.resolveSpec(liquiditySpec('Creator', rule), mode);
      assert.deepEqual(projected.params, resolved.params);
      for (const key of ['speed', 'intensity', 'events']) assert.equal(projected.params[key], source.params[key]);
      assert.equal(projected.resolvedAt, source.resolvedAt);
      assert.deepEqual(projected.bindings.map((b) => b.reading), source.bindings.map((b) => b.reading));
    }
    assert.deepEqual(source, before);
    const a = liquidityComparison(source, 'original');
    const b = liquidityComparison(source, 'reversed');
    const layout = (params: Record<string, number | null>) => buildLayout(DEMO_SEED, params as unknown as ArcadeParams, 'sprint');
    assert.notDeepEqual(layout(a.params), layout(b.params));
    assert.deepEqual(layout(a.params), layout(a.params));
  }
});

test('comparison refuses missing liquidity rather than inventing a value', async () => {
  const source = await engine.resolveSpec(liquiditySpec(), { mode: 'sandbox', scenario: 'storm', seed: 7 });
  source.bindings.find((b) => b.target === 'density')!.reading.normalized = null;
  assert.throws(() => liquidityComparison(source, 'reversed'), /unavailable/);
});

test('duplicating a published project creates an independent game rather than releasing to the original', () => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  const original = { ...projects.create(liquiditySpec()), publishedId: 'version-1', gameId: 'game-1', gameSlug: 'original-game' };
  projects.save(original);
  const copy = projects.duplicate(original.id)!;
  assert.notEqual(copy.id, original.id);
  assert.equal(copy.gameId, undefined);
  assert.equal(copy.gameSlug, undefined);
  assert.equal(copy.publishedId, undefined);
  assert.equal(projects.get(original.id)!.gameId, 'game-1');
});
