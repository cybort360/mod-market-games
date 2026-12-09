import { datasets, metricInfo, type Mode } from './catalog.ts';
import * as M from './math.ts';
import { analyzeTransform, sourceKey, type MarketObject, type SourceRef, type TransformNode } from './schema.ts';

export type Point = M.Point;

export interface Provenance {
  provider: 'coingecko' | 'geckoterminal' | 'mod-recorder' | 'sandbox';
  endpoint: string;
  mode: Mode;
  /** Provider-reported observation time (e.g. last_updated, last daily point). */
  dataTimestamp: string | null;
  /** When MOD retrieved it from the provider. */
  retrievedAt: string | null;
  cached: boolean;
  /** True when served from the last good response because the provider failed. */
  servedAfterFailure: boolean;
  notes: string[];
}

export type Datum =
  | { kind: 'scalar'; values: Record<string, number | null>; provenance: Provenance }
  | { kind: 'series'; series: Record<string, Point[]>; provenance: Provenance };

/** Outcome of fetching one source: a datum or a classified failure. */
export type Fetched = { ok: true; datum: Datum } | { ok: false; code: string; message: string };

export interface TraceStep { path: string; op: string; value: string }

export type ReadingStatus = 'ok' | 'stale' | 'unavailable';

export interface Reading {
  objectId: string;
  schemaVersion: number;
  mode: Mode;
  status: ReadingStatus;
  /** Raw transform result in `unit`. */
  raw: number | null;
  /** Position inside the input normalization range, 0..1. */
  normalized: number | null;
  /** Mapped into the object's output range. */
  output: number | null;
  unit: string;
  dataTimestamp: string | null;
  retrievedAt: string | null;
  ageSeconds: number | null;
  stale: boolean;
  /** Set when a declared historical proxy produced this reading (historical mode only). */
  proxy?: { label: string; methodology: string };
  reasons: string[];
  sources: (Provenance & { key: string; dataset: string; assetId: string })[];
  trace?: TraceStep[];
}

type Val = { kind: 'scalar'; v: number | null; why?: string } | { kind: 'series'; points: Point[] | null; why?: string };

const fmtVal = (v: Val) => (v.kind === 'scalar' ? (v.v === null ? `missing${v.why ? ` (${v.why})` : ''}` : String(Number(v.v.toPrecision(10)))) : v.points === null ? `missing${v.why ? ` (${v.why})` : ''}` : `series[${v.points.length}]${v.points.length ? ` last=${Number(v.points.at(-1)![1].toPrecision(8))}` : ''}`);

/** Pure evaluation of a transform tree against already-fetched data. */
export function evaluateTransform(root: TransformNode, data: ReadonlyMap<string, Fetched>, trace?: TraceStep[]): Val {
  const go = (n: TransformNode, path: string): Val => {
    const p = (s: string) => (path ? `${path}.${s}` : s);
    const r = step(n, p);
    trace?.push({ path: path || '(root)', op: n.op, value: fmtVal(r) });
    return r;
  };
  const scalar = (v: number | null, why?: string): Val => (v === null || !Number.isFinite(v) ? { kind: 'scalar', v: null, why: why ?? 'non-finite result' } : { kind: 'scalar', v });
  const S = (v: Val) => (v.kind === 'scalar' ? v.v : null);
  const P = (v: Val) => (v.kind === 'series' ? v.points : null);
  const step = (n: TransformNode, p: (s: string) => string): Val => {
    switch (n.op) {
      case 'metric': {
        const f = data.get(sourceKey(n.source));
        const kind = datasets[n.source.dataset].kind;
        if (!f) return kind === 'scalar' ? { kind, v: null, why: 'source not fetched' } : { kind, points: null, why: 'source not fetched' };
        if (!f.ok) return kind === 'scalar' ? { kind, v: null, why: f.message } : { kind, points: null, why: f.message };
        if (f.datum.kind === 'scalar') {
          const v = f.datum.values[n.metric];
          return v === null || v === undefined ? { kind: 'scalar', v: null, why: `${n.metric} not reported by provider` } : { kind: 'scalar', v };
        }
        const pts = f.datum.series[n.metric];
        return !pts || pts.length === 0 ? { kind: 'series', points: null, why: `${n.metric} series empty` } : { kind: 'series', points: pts };
      }
      case 'const': return scalar(n.value);
      case 'last': { const x = go(n.input, p('input')); const pts = P(x); return pts?.length ? scalar(pts.at(-1)![1]) : { kind: 'scalar', v: null, why: x.why ?? 'empty series' }; }
      case 'sma': case 'ema': {
        const x = go(n.input, p('input')); const pts = P(x);
        if (!pts) return { kind: 'series', points: null, why: x.why };
        const out = n.op === 'sma' ? M.sma(pts, n.periods) : M.ema(pts, n.periods);
        return out.length ? { kind: 'series', points: out } : { kind: 'series', points: null, why: `needs ${n.periods} observations, have ${pts.length}` };
      }
      case 'returns': {
        const x = go(n.input, p('input')); const pts = P(x);
        if (!pts) return { kind: 'series', points: null, why: x.why };
        const out = M.returns(pts, n.method);
        return out ? { kind: 'series', points: out } : { kind: 'series', points: null, why: 'non-positive values' };
      }
      case 'pctChange': { const x = go(n.input, p('input')); const pts = P(x); return pts ? scalar(M.pctChange(pts, n.periods), 'not enough observations') : { kind: 'scalar', v: null, why: x.why }; }
      case 'realizedVolatility': {
        const x = go(n.input, p('input')); const pts = P(x);
        if (!pts) return { kind: 'scalar', v: null, why: x.why };
        const r = M.realizedVolatility(pts, n.periods, n.annualizationDays);
        return scalar(r.value, r.reason);
      }
      case 'normalize': { const x = go(n.input, p('input')); return scalar(M.normalizeScaled01(S(x), n.min, n.max, n.scale ?? 'linear'), x.why); }
      case 'invert': { const x = go(n.input, p('input')); const v = S(x); return v === null ? { kind: 'scalar', v: null, why: x.why } : scalar(n.min + n.max - v); }
      case 'clamp': { const x = go(n.input, p('input')); const v = S(x); return v === null ? { kind: 'scalar', v: null, why: x.why } : scalar(M.clamp(v, n.min, n.max)); }
      case 'scale': { const x = go(n.input, p('input')); const v = S(x); return v === null ? { kind: 'scalar', v: null, why: x.why } : scalar(v * n.factor + n.offset); }
      case 'threshold': {
        const x = go(n.input, p('input')); const v = S(x);
        if (v === null) return { kind: 'scalar', v: null, why: x.why };
        let out = n.below;
        for (const s of n.steps) if (v >= s.min) out = s.value;
        return scalar(out);
      }
      case 'weighted': {
        let sum = 0, wsum = 0;
        const missing: string[] = [];
        n.inputs.forEach((c, i) => {
          const x = go(c.input, p(`inputs.${i}.input`)); const v = S(x);
          if (v === null) missing.push(`component ${i}: ${x.why ?? 'missing'}`);
          else { sum += v * c.weight; wsum += c.weight; }
        });
        if (missing.length && (n.missing === 'reject' || wsum === 0)) return { kind: 'scalar', v: null, why: missing.join('; ') };
        return scalar(sum / wsum);
      }
      case 'relative': {
        const a = S(go(n.a, p('a'))), b = S(go(n.b, p('b')));
        if (a === null || b === null) return { kind: 'scalar', v: null, why: 'comparison input missing' };
        if (n.method === 'difference') return scalar(a - b);
        if (b === 0) return { kind: 'scalar', v: null, why: 'division by zero' };
        return scalar(n.method === 'ratio' ? a / b : ((a - b) / Math.abs(b)) * 100);
      }
    }
  };
  return go(root, '');
}

export function requiredSources(obj: Pick<MarketObject, 'transform'>): SourceRef[] {
  return analyzeTransform(obj.transform).sources;
}

/** Turns fetched data into a Reading, applying the object's normalization, output mapping and policies. */
export function readObject(obj: MarketObject, data: ReadonlyMap<string, Fetched>, ctx: { mode: Mode; now: number; trace?: boolean }): Reading {
  const trace: TraceStep[] | undefined = ctx.trace ? [] : undefined;
  const reasons: string[] = [];
  const refs = requiredSources(obj);
  const sources = refs.flatMap((r) => {
    const f = data.get(sourceKey(r));
    if (!f?.ok) { if (f) reasons.push(`${sourceKey(r)}: ${f.message}`); return []; }
    return [{ ...f.datum.provenance, key: sourceKey(r), dataset: r.dataset, assetId: r.dataset === 'recorded' ? r.of.assetId : r.assetId }];
  });
  const failedOver = sources.filter((s) => s.servedAfterFailure);
  const val = evaluateTransform(obj.transform, data, trace);
  let raw = val.kind === 'scalar' ? val.v : null;
  if (raw === null && val.why && !reasons.includes(val.why)) reasons.push(val.why);

  // Timestamps: the oldest provider observation governs staleness.
  const times = sources.map((s) => s.dataTimestamp ?? s.retrievedAt).filter((x): x is string => !!x).sort();
  const dataTimestamp = times[0] ?? null;
  const retrieved = sources.map((s) => s.retrievedAt).filter((x): x is string => !!x).sort();
  const ageSeconds = ctx.mode === 'live' && dataTimestamp ? Math.max(0, Math.round((ctx.now - Date.parse(dataTimestamp)) / 1000)) : null;
  const stale = ctx.mode === 'live' && ((ageSeconds !== null && ageSeconds > obj.stalenessSeconds) || failedOver.length > 0);

  if (failedOver.length) {
    const oldest = Math.max(...failedOver.map((s) => (s.retrievedAt ? (ctx.now - Date.parse(s.retrievedAt)) / 1000 : Infinity)));
    if (obj.policy.onProviderFailure === 'reject' || oldest > obj.policy.maxLastGoodSeconds) {
      reasons.push('provider failed and policy does not allow last-good data at this age');
      raw = null;
    } else reasons.push(`provider failed; serving last good response (${Math.round(oldest)}s old) per policy`);
  }
  if (raw !== null && stale && obj.policy.onStale === 'reject' && !failedOver.length) {
    reasons.push(`data is ${ageSeconds}s old, older than the ${obj.stalenessSeconds}s staleness threshold`);
    raw = null;
  } else if (raw !== null && stale && !failedOver.length) reasons.push(`stale: data is ${ageSeconds}s old (threshold ${obj.stalenessSeconds}s)`);

  const normalized = M.normalizeScaled01(raw, obj.input.min, obj.input.max, obj.input.scale);
  const output = normalized === null ? null : obj.output.low + (obj.output.high - obj.output.low) * normalized;
  const status: ReadingStatus = output === null ? 'unavailable' : stale ? 'stale' : 'ok';
  const r: Reading = {
    objectId: obj.id, schemaVersion: obj.schemaVersion, mode: ctx.mode, status,
    raw, normalized, output, unit: obj.metric.unit,
    dataTimestamp, retrievedAt: retrieved.at(-1) ?? null, ageSeconds, stale, reasons, sources,
  };
  if (trace) r.trace = trace;
  return r;
}

export function unitLabel(obj: MarketObject): string {
  const m = obj.transform.op === 'metric' ? metricInfo(obj.transform.source.dataset, obj.transform.metric) : undefined;
  return m?.unit ?? obj.metric.unit;
}
