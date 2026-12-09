import { gameRegistry } from '../game/registry.ts';
import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../platform/errors.ts';
import type { CaptureRecord, Repository } from '../persistence/types.ts';
import type { GameSpec } from '../spec/schema.ts';
import type { MarketEngine } from './engine.ts';
import type { ModeOptions } from './sdk/schema.ts';

/** Canonical JSON (sorted keys) so equal inputs always hash equally. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
/** `rulesVersion` is the game-rules version at lock time; it is part of the input hash, so a challenge cannot silently change rules. */
export interface PlaySettings { difficulty: string; options: Record<string, string>; rulesVersion?: number }
export const inputHash = (x: { mode: ModeOptions; spec: GameSpec; params: Record<string, number>; play?: PlaySettings }) => createHash('sha256').update(canonical(x)).digest('hex');
/** Challenge layout seed: derived from the input hash, so equal inputs ⇒ equal seed for every player. */
export const challengeSeed = (hash: string) => parseInt(hash.slice(0, 8), 16) >>> 0;

export interface CaptureView {
  id: string;
  createdAt: string;
  mode: ModeOptions;
  spec: GameSpec;
  params: Record<string, number>;
  readings: unknown[];
  raw: Record<string, number | null> | null;
  rawExpiresAt: string | null;
  rawRetained: boolean;
  inputHash: string;
  play: PlaySettings;
  seed: number;
}

/**
 * Challenge captures: resolve a spec once, freeze the game inputs, and hand every player the
 * identical parameters. Provider raw values are retained only for `retentionMs` (≤ 24 h by
 * default, after CoinGecko API terms §6.1); derived inputs remain so the challenge stays playable.
 */
export function createCaptureService(repo: Repository, engine: MarketEngine, o: { retentionMs: number; now?: () => number; persistProviderData?: boolean }) {
  const now = o.now ?? Date.now;
  const view = (c: CaptureRecord): CaptureView => ({ id: c.id, createdAt: c.createdAt, mode: c.modeOptions as ModeOptions, spec: c.spec, params: c.params, readings: c.readings, raw: c.raw, rawExpiresAt: c.rawExpiresAt, rawRetained: c.raw !== null, inputHash: c.inputHash, play: c.play, seed: challengeSeed(c.inputHash) });
  return {
    async create(spec: GameSpec, mode: ModeOptions, play: PlaySettings = { difficulty: 'normal', options: {} }): Promise<CaptureView> {
      // Licensing gate: a locked challenge stores provider-derived parameters and an input hash permanently.
      if (mode.mode !== 'sandbox' && o.persistProviderData === false)
        throw new AppError('FORBIDDEN', 'Live and historical challenges are disabled on this server until CoinGecko data-licensing rights for stored derived data are confirmed (MARKET_DATA_LICENSE). Sandbox challenges work.');
      const res = await engine.resolveSpec(spec, mode);
      const missing = res.bindings.filter((b) => b.value === null);
      if (missing.length) throw new AppError('DATA_UNAVAILABLE', `Cannot lock a challenge: ${missing.map((b) => `${b.target} (${b.reading.reasons[0] ?? 'unavailable'})`).join('; ')}`);
      const params = res.params as Record<string, number>;
      const raw: Record<string, number | null> = {};
      const readings = res.bindings.map((b) => {
        raw[b.target] = b.reading.raw;
        const { raw: _r, trace: _t, ...rest } = b.reading;
        return { target: b.target, kind: b.kind, low: b.low, high: b.high, value: b.value, reading: rest };
      });
      play = { difficulty: play.difficulty, options: play.options, rulesVersion: gameRegistry[spec.game].rulesVersion };
      const providerData = mode.mode !== 'sandbox';
      const createdAt = new Date(now());
      const record: CaptureRecord = {
        id: randomUUID(), createdAt: createdAt.toISOString(), mode: mode.mode, modeOptions: mode as unknown as Record<string, unknown>, spec, params, readings, raw,
        rawExpiresAt: providerData ? new Date(createdAt.getTime() + o.retentionMs).toISOString() : null,
        inputHash: inputHash({ mode, spec, params, play }), play,
      };
      return view(await repo.captures.create(record));
    },
    async get(id: string): Promise<CaptureView> {
      const c = await repo.captures.get(id);
      if (!c) throw new AppError('NOT_FOUND', 'Challenge not found');
      // Enforce retention on read as well as in the periodic sweep.
      if (c.raw && c.rawExpiresAt && Date.parse(c.rawExpiresAt) <= now()) return view({ ...c, raw: null });
      return view(c);
    },
    purge: () => repo.captures.purgeExpiredRaw(new Date(now())),
  };
}
export type CaptureService = ReturnType<typeof createCaptureService>;
