// Ported 1:1 from the v0.2 tests/engine.test.js regression baseline (plus registry checks).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, resolve, gameParameters, gameRegistry, GAME_IDS } from '../../src/game/index.ts';
import { templates } from '../../src/spec/templates.ts';
import { validateSpec } from '../../src/spec/schema.ts';
import { demoSnapshot, gameSnapshot } from '../../src/market/index.ts';

// Legacy v0.2 inline-rule spec (the flagship templates now bind Market Objects instead).
const legacyCity = { ...templates[0]!, rules: [
  { target: 'production', asset: 'solana-pools', metric: 'volume', min: 0, max: 1e7, low: 60, high: 200 },
  { target: 'storm', asset: 'solana', metric: 'range', min: 0, max: 20, low: 0, high: 100 },
] } as unknown as typeof templates[0];

test('normalization clamps and rejects invalid data', () => {
  assert.equal(normalize(50, 0, 100), 50);
  assert.equal(normalize(200, 0, 100), 100);
  assert.equal(normalize(-1, 0, 100), 0);
  assert.equal(normalize(null, 0, 100), null);
  assert.equal(normalize(2, 3, 3), null);
});

test('market conditions affect actual game parameters', () => {
  const snap = (sc: 'normal' | 'storm') => gameSnapshot(demoSnapshot('coins', sc), demoSnapshot('pools', sc));
  const normal = gameParameters(legacyCity, snap('normal'));
  const storm = gameParameters(legacyCity, snap('storm'));
  assert.ok(storm.storm! > normal.storm!);
  assert.ok(storm.production! >= normal.production!);
  assert.equal(gameParameters(legacyCity, snap('normal')).storm, normal.storm);
});

test('missing market observations are not converted to zero', () => assert.equal(resolve(legacyCity.rules[0] as Parameters<typeof resolve>[0], { rows: [] }).output, null));

test('game snapshot aggregates only supplied Solana pool sample', () => {
  const row = (volume: number | null, liquidity: number | null) => ({ id: 'p', name: 'p', price: null, change: null, range: null, marketCap: null, volume, liquidity });
  const s = gameSnapshot(demoSnapshot(), { rows: [row(10, 20), row(15, null)] });
  const r = s.rows.at(-1)!;
  assert.equal(r.volume, 25);
  assert.equal(r.liquidity, 20);
  assert.equal(s.poolSampleSize, 2);
});

test('all templates valid and foreign product rejected', () => {
  for (const s of templates) assert.deepEqual(validateSpec(s), s);
  assert.throws(() => validateSpec({ ...templates[0], type: 'foundry' }));
});

test('invalid rule range and duplicate targets rejected', () => {
  const a = structuredClone(legacyCity) as unknown as { rules: { max?: number; min?: number; target: string }[] };
  const inline = a.rules.findIndex((r) => r.min !== undefined);
  assert.ok(inline >= 0, 'template has an inline metric rule');
  a.rules[inline]!.max = a.rules[inline]!.min;
  assert.throws(() => validateSpec(a));
  a.rules[inline]!.max = 1e9;
  a.rules[(inline + 1) % a.rules.length]!.target = a.rules[inline]!.target;
  assert.throws(() => validateSpec(a));
});

test('every registered game exposes parameters, a seed and a working init/step', () => {
  for (const id of GAME_IDS) {
    const def = gameRegistry[id];
    assert.equal(def.id, id);
    const params = Object.fromEntries(def.parameters.map((p) => [p.id, (p.min + p.max) / 2]));
    const s = def.init({ params, seed: 1, difficulty: 'normal', options: {} });
    assert.equal(def.status(s).phase, 'playing');
    assert.equal(typeof def.score(s).total, 'number');
    assert.ok(def.tutorial.length >= 3 && def.difficulties.length === 3 && def.objectives(s).length >= 2);
    assert.ok(def.parameters.some((p) => p.required));
  }
});
