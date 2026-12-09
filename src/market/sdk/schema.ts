import * as z from 'zod';
import { AppError } from '../../platform/errors.ts';
import { DATASETS, POOL_SAMPLES, RECORDABLE, datasets, metricInfo, type Dataset, type ValueKind } from './catalog.ts';

// ---- Source references ------------------------------------------------------------
const coinId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/, 'must be a CoinGecko id (lowercase, digits, hyphens)');
const poolAddress = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'must be a Solana base58 address');
const network = z.literal('solana').default('solana');

const scalarRef = z.discriminatedUnion('dataset', [
  z.object({ dataset: z.literal('coin'), assetId: coinId }),
  z.object({ dataset: z.literal('category'), assetId: coinId }),
  z.object({ dataset: z.literal('pool'), network, assetId: poolAddress }),
  z.object({ dataset: z.literal('pool-sample'), network, assetId: z.enum(POOL_SAMPLES) }),
]);

export const sourceRefSchema = z.discriminatedUnion('dataset', [
  ...scalarRef.options,
  z.object({ dataset: z.literal('coin-history'), assetId: coinId, days: z.number().int().min(2).max(365) }),
  z.object({ dataset: z.literal('pool-history'), network, assetId: poolAddress, days: z.number().int().min(2).max(180) }),
  z.object({ dataset: z.literal('recorded'), of: scalarRef, metric: z.string().max(64), hours: z.number().int().min(1).max(24) }),
]);
export type SourceRef = z.infer<typeof sourceRefSchema>;

/** Stable key used for request de-duplication and caching. */
export function sourceKey(ref: SourceRef): string {
  switch (ref.dataset) {
    case 'recorded': return `recorded:${sourceKey(ref.of)}:${ref.metric}:${ref.hours}`;
    case 'coin-history': case 'pool-history': return `${ref.dataset}:${ref.assetId}:${ref.days}`;
    default: return `${ref.dataset}:${ref.assetId}`;
  }
}

// ---- Transform language -----------------------------------------------------------
// A small, declarative, non-Turing-complete expression tree. No user code is executed.
export type TransformNode =
  | { op: 'metric'; source: SourceRef; metric: string }
  | { op: 'const'; value: number }
  | { op: 'last'; input: TransformNode }
  | { op: 'sma'; input: TransformNode; periods: number }
  | { op: 'ema'; input: TransformNode; periods: number }
  | { op: 'returns'; input: TransformNode; method: 'log' | 'simple' }
  | { op: 'pctChange'; input: TransformNode; periods?: number | undefined }
  | { op: 'realizedVolatility'; input: TransformNode; periods: number; annualizationDays: number }
  | { op: 'normalize'; input: TransformNode; min: number; max: number; scale?: 'linear' | 'log' }
  | { op: 'invert'; input: TransformNode; min: number; max: number }
  | { op: 'clamp'; input: TransformNode; min: number; max: number }
  | { op: 'scale'; input: TransformNode; factor: number; offset: number }
  | { op: 'threshold'; input: TransformNode; steps: { min: number; value: number }[]; below: number }
  | { op: 'weighted'; inputs: { input: TransformNode; weight: number }[]; missing: 'reject' | 'renormalize' }
  | { op: 'relative'; a: TransformNode; b: TransformNode; method: 'difference' | 'ratio' | 'percentDifference' };

const num = z.number().min(-1e15).max(1e15);
const periods = z.number().int().min(1).max(365);
export const transformSchema: z.ZodType<TransformNode> = z.lazy(() =>
  z.discriminatedUnion('op', [
    z.object({ op: z.literal('metric'), source: sourceRefSchema, metric: z.string().min(1).max(64) }),
    z.object({ op: z.literal('const'), value: num }),
    z.object({ op: z.literal('last'), input: transformSchema }),
    z.object({ op: z.literal('sma'), input: transformSchema, periods }),
    z.object({ op: z.literal('ema'), input: transformSchema, periods }),
    z.object({ op: z.literal('returns'), input: transformSchema, method: z.enum(['log', 'simple']).default('log') }),
    z.object({ op: z.literal('pctChange'), input: transformSchema, periods: periods.optional() }),
    z.object({ op: z.literal('realizedVolatility'), input: transformSchema, periods: z.number().int().min(2).max(364), annualizationDays: z.number().int().min(1).max(366).default(365) }),
    z.object({ op: z.literal('normalize'), input: transformSchema, min: num, max: num, scale: z.enum(['linear', 'log']).optional() }),
    z.object({ op: z.literal('invert'), input: transformSchema, min: num, max: num }),
    z.object({ op: z.literal('clamp'), input: transformSchema, min: num, max: num }),
    z.object({ op: z.literal('scale'), input: transformSchema, factor: num, offset: num.default(0) }),
    z.object({ op: z.literal('threshold'), input: transformSchema, steps: z.array(z.object({ min: num, value: num })).min(1).max(16), below: num }),
    z.object({ op: z.literal('weighted'), inputs: z.array(z.object({ input: transformSchema, weight: z.number().positive().max(1000) })).min(1).max(8), missing: z.enum(['reject', 'renormalize']).default('reject') }),
    z.object({ op: z.literal('relative'), a: transformSchema, b: transformSchema, method: z.enum(['difference', 'ratio', 'percentDifference']) }),
  ]) as z.ZodType<TransformNode>,
);

export const TRANSFORM_LIMITS = { maxDepth: 8, maxNodes: 40, maxSources: 12 } as const;

interface Issue { path: string; message: string }

/** Static analysis: value kinds, catalogue membership and size limits. */
export function analyzeTransform(root: TransformNode): { kind: ValueKind | null; issues: Issue[]; sources: SourceRef[] } {
  const issues: Issue[] = [];
  const sources = new Map<string, SourceRef>();
  let nodes = 0;
  const expect = (k: ValueKind | null, want: ValueKind, path: string, op: string) => {
    if (k && k !== want) issues.push({ path, message: `${op} requires a ${want} input, got ${k}` });
  };
  const walk = (n: TransformNode, path: string, depth: number): ValueKind | null => {
    nodes++;
    if (depth > TRANSFORM_LIMITS.maxDepth) { issues.push({ path, message: `nesting deeper than ${TRANSFORM_LIMITS.maxDepth}` }); return null; }
    const p = (s: string) => (path ? `${path}.${s}` : s);
    switch (n.op) {
      case 'metric': {
        const ds: Dataset = n.source.dataset;
        if (n.source.dataset === 'recorded') {
          const of = n.source.of;
          if (!RECORDABLE.includes(of.dataset)) issues.push({ path: p('source.of'), message: 'dataset cannot be recorded' });
          if (!metricInfo(of.dataset, n.source.metric)) issues.push({ path: p('source.metric'), message: `unknown metric for ${of.dataset}` });
          if (n.metric !== 'value') issues.push({ path: p('metric'), message: 'recorded series expose the metric "value"' });
        } else if (!metricInfo(ds, n.metric)) issues.push({ path: p('metric'), message: `"${n.metric}" is not a ${ds} metric` });
        sources.set(sourceKey(n.source), n.source);
        return datasets[ds].kind;
      }
      case 'const': return 'scalar';
      case 'last': expect(walk(n.input, p('input'), depth + 1), 'series', path, n.op); return 'scalar';
      case 'sma': case 'ema': case 'returns': expect(walk(n.input, p('input'), depth + 1), 'series', path, n.op); return 'series';
      case 'pctChange': case 'realizedVolatility': expect(walk(n.input, p('input'), depth + 1), 'series', path, n.op); return 'scalar';
      case 'normalize': case 'invert': case 'clamp': case 'scale': case 'threshold':
        if ((n.op === 'normalize' || n.op === 'clamp') && n.max <= n.min) issues.push({ path: p('max'), message: 'max must exceed min' });
        if (n.op === 'normalize' && n.scale === 'log' && !(n.min > 0)) issues.push({ path: p('min'), message: 'a log-scale range needs min > 0' });
        if (n.op === 'threshold' && n.steps.some((s, i) => i > 0 && s.min <= n.steps[i - 1]!.min)) issues.push({ path: p('steps'), message: 'step minimums must be strictly ascending' });
        expect(walk(n.input, p('input'), depth + 1), 'scalar', path, n.op);
        return 'scalar';
      case 'weighted': n.inputs.forEach((x, i) => expect(walk(x.input, p(`inputs.${i}.input`), depth + 1), 'scalar', path, n.op)); return 'scalar';
      case 'relative': {
        const a = walk(n.a, p('a'), depth + 1), b = walk(n.b, p('b'), depth + 1);
        expect(a, 'scalar', path, n.op); expect(b, 'scalar', path, n.op);
        return 'scalar';
      }
    }
  };
  const kind = walk(root, '', 0);
  if (nodes > TRANSFORM_LIMITS.maxNodes) issues.push({ path: '', message: `more than ${TRANSFORM_LIMITS.maxNodes} nodes` });
  if (sources.size > TRANSFORM_LIMITS.maxSources) issues.push({ path: '', message: `more than ${TRANSFORM_LIMITS.maxSources} distinct sources` });
  return { kind, issues, sources: [...sources.values()] };
}

// ---- Market Object ------------------------------------------------------------------
export const MARKET_OBJECT_SCHEMA_VERSION = 1 as const;

export const marketObjectSchema = z
  .object({
    schemaVersion: z.literal(MARKET_OBJECT_SCHEMA_VERSION),
    id: z.string().regex(/^[a-z0-9][a-z0-9.-]{2,63}$/, 'lowercase letters, digits, dots and hyphens (3–64)'),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(500).default(''),
    provider: z.enum(['coingecko', 'mod']),
    /** Primary financial asset identifier (provider id, pool address or category id). */
    asset: z.object({ id: z.string().min(1).max(100), kind: z.enum(['coin', 'category', 'pool', 'pool-sample', 'composite']) }),
    metric: z.object({ label: z.string().min(1).max(80), unit: z.enum(['USD', '%', 'count', 'ratio', 'score']) }),
    /** Period the raw value describes, e.g. "24h", "30d", "point-in-time". */
    window: z.string().min(1).max(40),
    refreshSeconds: z.number().int().min(30).max(86_400),
    methodology: z.string().trim().min(1).max(1000),
    transform: transformSchema,
    /** Input range mapped to 0..1. `scale: 'log'` measures position on log10 (min must be > 0). */
    input: z.object({ min: num, max: num, scale: z.enum(['linear', 'log']).default('linear') }),
    /**
     * Declared stand-in used ONLY in historical mode when the primary data has no history
     * (e.g. trending pools are point-in-time). Always surfaced to players as a labelled proxy.
     */
    historicalProxy: z.object({
      label: z.string().trim().min(1).max(120),
      methodology: z.string().trim().min(1).max(600),
      transform: transformSchema,
      input: z.object({ min: num, max: num, scale: z.enum(['linear', 'log']).default('linear') }),
    }).optional(),
    output: z.object({ low: num, high: num }),
    stalenessSeconds: z.number().int().min(30).max(7 * 86_400),
    policy: z.object({
      onMissing: z.literal('reject').default('reject'),
      onStale: z.enum(['reject', 'flag']).default('flag'),
      onProviderFailure: z.enum(['reject', 'serve-last-good']).default('reject'),
      maxLastGoodSeconds: z.number().int().min(0).max(86_400).default(0),
    }),
  })
  .superRefine((o, ctx) => {
    if (o.input.max <= o.input.min) ctx.addIssue({ code: 'custom', path: ['input', 'max'], message: 'input max must exceed min' });
    if (o.input.scale === 'log' && !(o.input.min > 0)) ctx.addIssue({ code: 'custom', path: ['input', 'min'], message: 'a log-scale input range needs min > 0' });
    if (o.historicalProxy) {
      const hp = o.historicalProxy;
      if (hp.input.max <= hp.input.min) ctx.addIssue({ code: 'custom', path: ['historicalProxy', 'input', 'max'], message: 'input max must exceed min' });
      if (hp.input.scale === 'log' && !(hp.input.min > 0)) ctx.addIssue({ code: 'custom', path: ['historicalProxy', 'input', 'min'], message: 'a log-scale input range needs min > 0' });
      const pa = analyzeTransform(hp.transform);
      if (pa.kind && pa.kind !== 'scalar') ctx.addIssue({ code: 'custom', path: ['historicalProxy', 'transform'], message: 'must produce a scalar' });
      for (const i of pa.issues) ctx.addIssue({ code: 'custom', path: ['historicalProxy', 'transform', ...(i.path ? i.path.split('.') : [])], message: i.message });
    }
    const a = analyzeTransform(o.transform);
    if (a.kind && a.kind !== 'scalar') ctx.addIssue({ code: 'custom', path: ['transform'], message: 'must produce a scalar (wrap series in last, pctChange or realizedVolatility)' });
    for (const i of a.issues) ctx.addIssue({ code: 'custom', path: ['transform', ...(i.path ? i.path.split('.') : [])], message: i.message });
  });
export type MarketObject = z.infer<typeof marketObjectSchema>;
export type MarketObjectInput = z.input<typeof marketObjectSchema>;

export function parseMarketObject(input: unknown): MarketObject {
  const r = marketObjectSchema.safeParse(input);
  if (r.success) return r.data;
  const details = r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
  throw new AppError('VALIDATION_FAILED', `Invalid Market Object: ${details[0]!.path} ${details[0]!.message}`.trim(), { details });
}

// ---- Modes ---------------------------------------------------------------------------
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD').refine((s) => !Number.isNaN(Date.parse(s + 'T00:00:00Z')), 'invalid date');
export const modeOptionsSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('live') }),
  z.object({ mode: z.literal('historical'), asOf: isoDay }),
  z.object({ mode: z.literal('sandbox'), scenario: z.enum(['normal', 'storm', 'quiet']).default('normal'), seed: z.number().int().min(0).max(2 ** 31).default(42) }),
]);
export type ModeOptions = z.infer<typeof modeOptionsSchema>;
