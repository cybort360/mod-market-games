// Deterministic numeric primitives for Market Object transforms. Pure functions; no I/O.
export type Point = readonly [t: number, v: number];
const DAY_MS = 86_400_000;

const finite = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x);

export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/**
 * Position of x in [min,max] as 0..1 (clamped). With `scale: 'log'` the position is measured on log10,
 * for quantities that span orders of magnitude (pool liquidity, volume, transaction counts);
 * min must be > 0 and values ≤ 0 map to 0.
 */
export function normalizeScaled01(x: number | null, min: number, max: number, scale: 'linear' | 'log' = 'linear'): number | null {
  if (scale === 'linear') return normalize01(x, min, max);
  if (!finite(x) || !(min > 0) || !(max > min)) return null;
  if (x <= 0) return 0;
  return clamp((Math.log10(x) - Math.log10(min)) / (Math.log10(max) - Math.log10(min)), 0, 1);
}

/** Position of x in [min,max] as 0..1 (clamped). */
export function normalize01(x: number | null, min: number, max: number): number | null {
  if (!finite(x) || !(max > min)) return null;
  return clamp((x - min) / (max - min), 0, 1);
}

/** Simple moving average; output has length n − periods + 1 and keeps the timestamp of each window's last point. */
export function sma(points: readonly Point[], periods: number): Point[] {
  const out: Point[] = [];
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    sum += points[i]![1];
    if (i >= periods) sum -= points[i - periods]![1];
    if (i >= periods - 1) out.push([points[i]![0], sum / periods]);
  }
  return out;
}

/** Exponential moving average, alpha = 2/(periods+1), seeded with the SMA of the first `periods` points. */
export function ema(points: readonly Point[], periods: number): Point[] {
  if (points.length < periods) return [];
  const alpha = 2 / (periods + 1);
  let e = points.slice(0, periods).reduce((a, p) => a + p[1], 0) / periods;
  const out: Point[] = [[points[periods - 1]![0], e]];
  for (let i = periods; i < points.length; i++) {
    e = alpha * points[i]![1] + (1 - alpha) * e;
    out.push([points[i]![0], e]);
  }
  return out;
}

/** Period returns. Log returns require strictly positive values; otherwise returns null. */
export function returns(points: readonly Point[], method: 'log' | 'simple'): Point[] | null {
  const out: Point[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]![1], b = points[i]![1];
    if (method === 'log') {
      if (!(a > 0 && b > 0)) return null;
      out.push([points[i]![0], Math.log(b / a)]);
    } else {
      if (a === 0) return null;
      out.push([points[i]![0], b / a - 1]);
    }
  }
  return out;
}

/** Percentage change from the point `periods` before the last (default: first point) to the last. */
export function pctChange(points: readonly Point[], periods?: number): number | null {
  if (points.length < 2) return null;
  const lastIdx = points.length - 1;
  const fromIdx = periods === undefined ? 0 : lastIdx - periods;
  if (fromIdx < 0) return null;
  const from = points[fromIdx]![1], to = points[lastIdx]![1];
  if (from === 0) return null;
  return (to / from - 1) * 100;
}

export function sampleStdev(xs: readonly number[]): number | null {
  if (xs.length < 2) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1));
}

/** Median spacing between points in days (for daily-series checks). */
export function medianSpacingDays(points: readonly Point[]): number | null {
  if (points.length < 2) return null;
  const gaps = points.slice(1).map((p, i) => (p[0] - points[i]![0]) / DAY_MS).sort((a, b) => a - b);
  const m = gaps.length >> 1;
  return gaps.length % 2 ? gaps[m]! : (gaps[m - 1]! + gaps[m]!) / 2;
}

/**
 * Annualized close-to-close realized volatility, in percent:
 *   σ = stdev_sample(ln(Pᵢ/Pᵢ₋₁), last `periods` returns) × √annualizationDays × 100
 * Requires `periods + 1` strictly positive, daily-spaced observations.
 */
export function realizedVolatility(points: readonly Point[], periods: number, annualizationDays = 365): { value: number | null; reason?: string } {
  if (points.length < periods + 1) return { value: null, reason: `needs ${periods + 1} observations, have ${points.length}` };
  const window = points.slice(-(periods + 1));
  const spacing = medianSpacingDays(window);
  if (spacing === null || Math.abs(spacing - 1) > 0.1) return { value: null, reason: `observations are not daily (median spacing ${spacing?.toFixed(2)} days)` };
  const r = returns(window, 'log');
  if (!r) return { value: null, reason: 'non-positive prices' };
  const sd = sampleStdev(r.map((p) => p[1]));
  return { value: sd === null ? null : sd * Math.sqrt(annualizationDays) * 100 };
}

export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
