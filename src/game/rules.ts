import type { MetricId } from '../market/metrics.ts';
import type { MarketSnapshot } from '../market/types.ts';
import { clamp } from './random.ts';

export interface Rule {
  target: string;
  asset: string;
  metric: MetricId;
  /** Input range of the raw market value. */
  min: number;
  max: number;
  /** Output range mapped onto the game parameter. */
  low: number;
  high: number;
}

/** 0–100 position of value inside [min,max]; null when anything is missing or invalid. */
export function normalize(value: number | null | undefined, min: number, max: number): number | null {
  if (![value, min, max].every((v) => typeof v === 'number' && Number.isFinite(v)) || max <= min) return null;
  return clamp(((value as number) - min) / (max - min) * 100, 0, 100);
}

/** Missing observations stay null — never silently converted to zero. */
export function marketValue(snapshot: Pick<MarketSnapshot, 'rows'> | null | undefined, rule: Pick<Rule, 'asset' | 'metric'>): number | null {
  const row = snapshot?.rows?.find((x) => x.id === rule.asset);
  const value = row?.[rule.metric];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export interface Resolution { raw: number | null; value: number | null; output: number | null }

export function resolve(rule: Rule, snapshot: Pick<MarketSnapshot, 'rows'> | null | undefined): Resolution {
  const raw = marketValue(snapshot, rule);
  const value = normalize(raw, rule.min, rule.max);
  return { raw, value, output: value === null ? null : rule.low + (rule.high - rule.low) * value / 100 };
}

/**
 * v0.2 snapshot resolution for inline rules (kept for the legacy /api/market path and as the
 * reference the Market Object engine is tested against). Market Object rules resolve to null here;
 * use the engine (/api/market/resolve) for those.
 */
export function gameParameters(spec: { rules: readonly (Rule | { target: string })[] }, snapshot: Pick<MarketSnapshot, 'rows'> | null | undefined): Record<string, number | null> {
  const result: Record<string, number | null> = {};
  for (const r of spec.rules) {
    if (!('asset' in r)) { result[r.target] = null; continue; }
    const v = resolve(r, snapshot);
    result[r.target] = v.output === null ? null : Math.round(v.output * 100) / 100;
  }
  return result;
}

export function completeParameters(params: Record<string, number | null>): params is Record<string, number> {
  return Object.values(params).every((v) => v !== null);
}
