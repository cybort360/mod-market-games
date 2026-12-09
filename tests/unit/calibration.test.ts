// Log-scale normalization and calibration guards for the Solana pool Market Objects.
// The reference magnitudes are real values observed with the authenticated API on 2026-12-03
// (`npm run coingecko:check` and a 5-window trending/new pool sample); they are test inputs, not fixtures shown to users.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeScaled01 } from '../../src/market/sdk/math.ts';
import { builtinObject } from '../../src/market/sdk/builtins.ts';
import { parseMarketObject } from '../../src/market/sdk/schema.ts';
import type { AppError } from '../../src/platform/errors.ts';

test('log-scale normalization: decades are equal steps; clamps; rejects non-positive ranges', () => {
  assert.equal(normalizeScaled01(1e3, 1e2, 1e4, 'log'), 0.5);
  assert.equal(normalizeScaled01(1e6, 1e2, 1e4, 'log'), 1);
  assert.equal(normalizeScaled01(0, 1e2, 1e4, 'log'), 0);
  assert.equal(normalizeScaled01(5, 0, 10, 'log'), null, 'log range needs min > 0');
  assert.equal(normalizeScaled01(5, 0, 10), 0.5, 'linear stays the default');
  const base = builtinObject('mo.solana-trending.liquidity')!;
  assert.throws(() => parseMarketObject({ ...base, id: 'x.bad-log', input: { min: 0, max: 10, scale: 'log' } }), (e: AppError) => /min > 0/.test(JSON.stringify(e.details ?? e.message)));
});

test('calibration: real 2026-12-03 Solana pool magnitudes land mid-range (no saturation) and stay ordered', () => {
  const at = (id: string, raw: number) => { const o = builtinObject(id)!; return 100 * normalizeScaled01(raw, o.input.min, o.input.max, o.input.scale)!; };
  const observed: [string, number[]][] = [
    ['mo.solana-trending.liquidity', [13_622_584, 13_649_231, 15_036_716, 15_685_978, 15_766_182]],
    ['mo.solana-trending.volume-24h', [50_989_355, 54_918_840, 58_725_262, 124_075_274]],
    ['mo.solana-trending.transactions-24h', [572_459, 752_810, 844_251, 932_829]],
    ['mo.solana-new-pools.volume-24h', [9_805, 10_779, 19_956]],
  ];
  for (const [id, values] of observed) {
    for (const v of values) {
      const out = at(id, v);
      assert.ok(out > 20 && out < 80, `${id}: ${v} → ${out.toFixed(1)} should be inside 20–80`);
    }
    // A 10× quieter or busier market must still move the output (headroom on both sides).
    const mid = values[0]!;
    assert.ok(at(id, mid / 10) < at(id, mid) - 15 && at(id, mid * 10) > at(id, mid) + 15, `${id} responds to a 10× change`);
  }
});
