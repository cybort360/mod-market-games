import { MAX_TIMELINE_DAYS, type AnyGame, type GameParams, type GameStatus, type InitContext, type ScoreSummary } from './types.ts';

/** Everything needed to reproduce a run exactly. Saves, resumes and replays are all Sessions. */
export interface SessionRecord {
  game: string;
  rulesVersion: number;
  params: GameParams;
  seed: number;
  difficulty: string;
  options: Record<string, string>;
  actions: unknown[];
  /** Compiled creator rules from the spec (never supplied by an untrusted client on the server). */
  mod?: import('../graph/compile.ts').CompiledMod;
  /** Historical replay timeline (one completed parameter set per market day). */
  timeline?: import('./types.ts').MarketDay[];
}

/** Fills unbound optional parameters with their neutral design value; null when a required one is missing. */
export function completeParams(def: AnyGame, resolved: Readonly<Record<string, number | null | undefined>>): { params: Record<string, number> | null; missing: string[]; defaulted: string[] } {
  const params: Record<string, number> = {}, missing: string[] = [], defaulted: string[] = [];
  // Market Object inputs read by rules graphs travel alongside game parameters as `m:<id>`.
  for (const [k, v] of Object.entries(resolved)) if (k.startsWith('m:') && typeof v === 'number' && Number.isFinite(v)) params[k] = v;
  for (const p of def.parameters) {
    const v = resolved[p.id];
    if (typeof v === 'number' && Number.isFinite(v)) params[p.id] = Math.min(p.max, Math.max(p.min, v));
    else if (p.required) missing.push(p.id);
    else { params[p.id] = p.neutral; defaulted.push(p.id); }
  }
  return { params: missing.length ? null : params, missing, defaulted };
}

export function initContext(def: AnyGame, s: Pick<SessionRecord, 'params' | 'seed' | 'difficulty' | 'options' | 'mod' | 'timeline'>): InitContext {
  const difficulty = def.difficulties.some((d) => d.id === s.difficulty) ? s.difficulty : def.difficulties[1]?.id ?? def.difficulties[0]!.id;
  const options: Record<string, string> = {};
  for (const o of def.options) options[o.id] = o.choices.some((c) => c.id === s.options[o.id]) ? s.options[o.id]! : o.default;
  const timeline = s.timeline?.length ? s.timeline.slice(0, MAX_TIMELINE_DAYS) : undefined;
  return { params: s.params, seed: s.seed >>> 0, difficulty, options, ...(s.mod ? { mod: s.mod } : {}), ...(timeline ? { timeline } : {}) };
}

export interface ReplayResult { ok: boolean; error?: string; state?: unknown; status?: GameStatus; score?: ScoreSummary; actionsApplied: number }

/**
 * Re-executes a session from its seed. Used for resume (client) and score validation (server):
 * every action is parsed, validated against the current state, and applied in order.
 */
export function replay(def: AnyGame, s: SessionRecord): ReplayResult {
  if (s.game !== def.id) return { ok: false, error: 'game mismatch', actionsApplied: 0 };
  if (s.rulesVersion !== def.rulesVersion) return { ok: false, error: `rules version ${s.rulesVersion} is not the current ${def.rulesVersion}`, actionsApplied: 0 };
  if (!Array.isArray(s.actions) || s.actions.length > def.maxActions) return { ok: false, error: 'too many actions', actionsApplied: 0 };
  let state = def.init(initContext(def, s));
  for (let i = 0; i < s.actions.length; i++) {
    if (def.status(state).phase !== 'playing') return { ok: false, error: `action ${i} after the game ended`, actionsApplied: i };
    const a = def.parseAction(s.actions[i]);
    if (a === null) return { ok: false, error: `action ${i} is malformed`, actionsApplied: i };
    const why = def.validate(state, a);
    if (why) return { ok: false, error: `action ${i} rejected: ${why}`, actionsApplied: i };
    state = def.step(state, a);
  }
  return { ok: true, state, status: def.status(state), score: def.score(state), actionsApplied: s.actions.length };
}
