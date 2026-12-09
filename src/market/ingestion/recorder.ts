import type { Point } from '../sdk/math.ts';

/**
 * Observation log for live scalar metrics. Each fresh live retrieval appends one point per
 * metric; points older than `retentionMs` (≤ 24 h, per CoinGecko caching terms) are dropped.
 * This is how MOD derives liquidity/activity *changes* the API only reports as current values.
 */
export function createRecorder(o: { now: () => number; retentionMs?: number; maxPoints?: number }) {
  const retention = Math.min(o.retentionMs ?? 86_400_000, 86_400_000);
  const maxPoints = o.maxPoints ?? 1_440;
  const series = new Map<string, Point[]>();
  const prune = (pts: Point[]) => { const cut = o.now() - retention; while (pts.length && pts[0]![0] < cut) pts.shift(); while (pts.length > maxPoints) pts.shift(); };
  return {
    record(sourceKey: string, values: Record<string, number | null>, at: number) {
      for (const [metric, v] of Object.entries(values)) {
        if (v === null || !Number.isFinite(v)) continue;
        const k = `${sourceKey}#${metric}`;
        const pts = series.get(k) ?? [];
        if (pts.length && pts.at(-1)![0] >= at) continue; // same retrieval already recorded
        pts.push([at, v]);
        prune(pts);
        series.set(k, pts);
      }
    },
    read(sourceKey: string, metric: string, hours: number): Point[] {
      const pts = series.get(`${sourceKey}#${metric}`) ?? [];
      prune(pts);
      const cut = o.now() - hours * 3_600_000;
      return pts.filter((p) => p[0] >= cut);
    },
    size: () => series.size,
  };
}
export type Recorder = ReturnType<typeof createRecorder>;
