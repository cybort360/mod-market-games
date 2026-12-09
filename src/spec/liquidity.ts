import { templates } from './templates.ts';
import type { GameSpec } from './schema.ts';
import type { Resolution } from '../market/engine.ts';

export const DEMO_SEED = 7;
export type LiquidityRule = 'original' | 'reversed';

export function liquiditySpec(author = 'MOD Studio', rule: LiquidityRule = 'original'): GameSpec {
  const spec = structuredClone(templates.find((t) => t.game === 'arcade')!);
  spec.title = 'Liquidity Drift';
  spec.author = author;
  spec.description = 'Fly a course shaped by Solana pool liquidity. Change the liquidity rule, test the course, then publish your version.';
  return { ...spec, rules: spec.rules.map((r) => r.target === 'density' ? { target: 'density', object: 'mo.solana-trending.liquidity', low: rule === 'original' ? 90 : 20, high: rule === 'original' ? 20 : 90 } : r) };
}

/** Reuse one resolved snapshot. Only the density mapping changes, using the engine's normalized reading and rounding. */
export function liquidityComparison(source: Resolution, rule: LiquidityRule): Resolution {
  const binding = source.bindings.find((b) => b.target === 'density');
  if (!binding || binding.objectId !== 'mo.solana-trending.liquidity' || binding.reading.normalized === null || binding.value === null)
    throw new Error('Solana pool liquidity is unavailable. Choose another source or retry.');
  const low = rule === 'original' ? 90 : 20;
  const high = rule === 'original' ? 20 : 90;
  const value = Math.round((low + (high - low) * binding.reading.normalized) * 100) / 100;
  return { ...source, params: { ...source.params, density: value }, bindings: source.bindings.map((b) => b.target === 'density' ? { ...b, low, high, value } : b) };
}
