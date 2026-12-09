import { AppError } from '../platform/errors.ts';
import type { Logger } from '../platform/logger.ts';
import { silentLogger } from '../platform/logger.ts';
import type { GameSpec } from '../spec/schema.ts';
import { builtinObject } from './sdk/builtins.ts';
import { compileSpecMod } from '../spec/mod.ts';
import { readObject, requiredSources, type Fetched, type Reading } from './sdk/evaluate.ts';
import { compileLegacyRule } from './sdk/legacy.ts';
import { sourceKey, type MarketObject, type ModeOptions, type SourceRef } from './sdk/schema.ts';
import type { Recorder } from './ingestion/recorder.ts';
import type { CoinGeckoSource } from './ingestion/source.ts';
import { createHistoricalProvider } from './modes/historical.ts';
import { createLiveProvider } from './modes/live.ts';
import { createSandboxProvider } from './modes/sandbox.ts';
import type { DataProvider } from './modes/types.ts';

export interface Binding {
  target: string;
  kind: 'object' | 'inline';
  objectId: string;
  low: number;
  high: number;
  value: number | null;
  reading: Reading;
}

export interface Resolution {
  mode: ModeOptions;
  params: Record<string, number | null>;
  bindings: Binding[];
  resolvedAt: string;
}

/**
 * Evaluates Market Objects in a mode. All objects in one call share fetched sources
 * (one fetch per distinct source key), and all calls share the ingestion cache,
 * so N players ⇒ at most one upstream request per source per refresh interval.
 */
export function createMarketEngine(deps: { source: CoinGeckoSource | null; recorder: Recorder; historyMaxDays?: number; now?: () => number; log?: Logger }) {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? silentLogger;
  const live = deps.source ? createLiveProvider(deps.source, deps.recorder) : null;

  function providerFor(mode: ModeOptions, range?: { start: string; end: string }): DataProvider {
    if (mode.mode === 'sandbox') return createSandboxProvider({ scenario: mode.scenario, seed: mode.seed });
    if (!deps.source || !live) throw new AppError('LIVE_DATA_NOT_CONFIGURED', mode.mode === 'live' ? 'Set CG_API_KEY on the server to use live data' : 'Historical scenarios are built from CoinGecko history; set CG_API_KEY on the server');
    if (mode.mode === 'live') return live;
    return createHistoricalProvider(deps.source, { asOf: mode.asOf, ...(range ? { rangeEnd: range.end, rangeStart: range.start } : {}), now, maxDays: deps.historyMaxDays });
  }

  async function evaluate(input: readonly MarketObject[], mode: ModeOptions, opts: { trace?: boolean; range?: { start: string; end: string } } = {}): Promise<Reading[]> {
    // Historical mode: objects whose primary data has no history evaluate their declared proxy instead.
    const proxied = input.map((o) => (mode.mode === 'historical' && o.historicalProxy ? { ...o, transform: o.historicalProxy.transform, input: o.historicalProxy.input } : o));
    const readings = await evaluateResolved(proxied, mode, opts);
    return readings.map((r, i) => {
      const hp = mode.mode === 'historical' ? input[i]!.historicalProxy : undefined;
      return hp ? { ...r, proxy: { label: hp.label, methodology: hp.methodology }, reasons: [`historical proxy: ${hp.label}`, ...r.reasons] } : r;
    });
  }

  async function evaluateResolved(objects: readonly MarketObject[], mode: ModeOptions, opts: { trace?: boolean; range?: { start: string; end: string } } = {}): Promise<Reading[]> {
    const provider = providerFor(mode, opts.range);
    const wanted = new Map<string, { ref: SourceRef; ttlMs: number; lastGoodMs: number }>();
    for (const o of objects) {
      const lastGood = o.policy.onProviderFailure === 'serve-last-good' ? o.policy.maxLastGoodSeconds * 1000 : 0;
      for (const ref of requiredSources(o)) {
        const k = sourceKey(ref), w = wanted.get(k);
        wanted.set(k, { ref, ttlMs: Math.min(w?.ttlMs ?? Infinity, o.refreshSeconds * 1000), lastGoodMs: Math.max(w?.lastGoodMs ?? 0, lastGood) });
      }
    }
    const data = new Map<string, Fetched>();
    await Promise.all([...wanted].map(async ([k, w]) => {
      try {
        data.set(k, { ok: true, datum: await provider.fetch(w.ref, { ttlMs: w.ttlMs, lastGoodMs: w.lastGoodMs }) });
      } catch (e) {
        const err = e instanceof AppError ? e : new AppError('INTERNAL', 'Market data error');
        if (!(e instanceof AppError)) log.error('market.engine.fetch-error', { key: k, error: e });
        data.set(k, { ok: false, code: err.code, message: err.message });
      }
    }));
    return objects.map((o) => readObject(o, data, { mode: mode.mode, now: now(), trace: opts.trace }));
  }

  async function resolveSpec(spec: GameSpec, mode: ModeOptions, internal: { range?: { start: string; end: string } } = {}): Promise<Resolution> {
    const lookup = (id: string) => builtinObject(id) ?? spec.objects?.find((o) => o.id === id);
    const compiled = spec.rules.map((r) => {
      if ('object' in r) {
        const object = lookup(r.object);
        return object ? { rule: r, kind: 'object' as const, object } : { rule: r, kind: 'object' as const, error: `Unknown Market Object ${r.object}` };
      }
      const c = compileLegacyRule(r, `rule.${r.target}`);
      return 'object' in c ? { rule: r, kind: 'inline' as const, object: c.object } : { rule: r, kind: 'inline' as const, error: c.error };
    });
    // Market Objects read by the rules graph are resolved too and exposed as `m:<id>` (object output).
    const graphIds = compileSpecMod(spec)?.marketInputs ?? [];
    const graphObjects = graphIds.map((id) => lookup(id)!).filter(Boolean);
    const objects = [...compiled.flatMap((c) => (c.object ? [c.object] : [])), ...graphObjects];
    const readings = await evaluate(objects, mode, internal.range ? { range: internal.range } : {});
    const params: Record<string, number | null> = {};
    const bindings = compiled.map((c): Binding => {
      const reading: Reading = c.object
        ? readings[objects.indexOf(c.object)]!
        : { objectId: `rule.${c.rule.target}`, schemaVersion: 1, mode: mode.mode, status: 'unavailable', raw: null, normalized: null, output: null, unit: '', dataTimestamp: null, retrievedAt: null, ageSeconds: null, stale: false, reasons: [c.error!], sources: [] };
      let value: number | null;
      if (c.kind === 'inline') value = reading.output;
      else value = reading.normalized === null ? null : c.rule.low + (c.rule.high - c.rule.low) * reading.normalized;
      value = value === null ? null : Math.round(value * 100) / 100;
      params[c.rule.target] = value;
      return { target: c.rule.target, kind: c.kind, objectId: reading.objectId, low: c.rule.low, high: c.rule.high, value, reading };
    });
    for (const [i, o] of graphObjects.entries()) {
      const reading = readings[objects.length - graphObjects.length + i]!;
      const value = reading.output === null ? null : Math.round(reading.output * 100) / 100;
      params[`m:${o.id}`] = value;
      bindings.push({ target: `m:${o.id}`, kind: 'object', objectId: o.id, low: o.output.low, high: o.output.high, value, reading });
    }
    return { mode, params, bindings, resolvedAt: new Date(now()).toISOString() };
  }

  /**
   * Historical replay: resolves a spec for each day of [end − days + 1, end] from one shared history fetch
   * per asset. Days whose required inputs are missing are reported, never filled in.
   */
  async function resolveTimeline(spec: GameSpec, o: { end: string; days: number }): Promise<{ start: string; end: string; days: { date: string; params: Record<string, number | null>; unavailable: string[] }[]; bindings: Binding[]; resolvedAt: string }> {
    const DAY = 86_400_000;
    if (!Number.isInteger(o.days) || o.days < 1 || o.days > 365) throw new AppError('VALIDATION_FAILED', 'days must be an integer from 1 to 365');
    const endMs = Date.parse(o.end + 'T00:00:00Z');
    if (!Number.isFinite(endMs)) throw new AppError('VALIDATION_FAILED', 'end must be a YYYY-MM-DD date');
    const maxDays = deps.historyMaxDays ?? 365;
    if (Math.floor(now() / DAY) * DAY - (endMs - (o.days - 1) * DAY) > maxDays * DAY) throw new AppError('VALIDATION_FAILED', `The replay window must start within the last ${maxDays} days`);
    const dates = Array.from({ length: o.days }, (_, i) => new Date(endMs - (o.days - 1 - i) * DAY).toISOString().slice(0, 10));
    const out: { date: string; params: Record<string, number | null>; unavailable: string[] }[] = [];
    let last: Resolution | null = null;
    for (const date of dates) {
      const r = await resolveSpec(spec, { mode: 'historical', asOf: date } as ModeOptions, { range: { start: dates[0]!, end: o.end } });
      out.push({ date, params: r.params, unavailable: r.bindings.filter((b) => b.value === null).map((b) => b.target) });
      last = r;
    }
    return { start: dates[0]!, end: o.end, days: out, bindings: last!.bindings, resolvedAt: new Date(now()).toISOString() };
  }

  return { evaluate, resolveSpec, resolveTimeline, liveConfigured: !!deps.source };
}
export type MarketEngine = ReturnType<typeof createMarketEngine>;
