import type { CompiledMod } from './compile.ts';
import type { LogEntry } from '../runtime/types.ts';
import { hashSeed, rng } from '../runtime/rng.ts';

/** Per-session mod state stored inside game state (serializable). */
export interface ModState {
  step: number;
  vars: Record<string, number>;
  objTargets: Record<string, number>;
  mem: Record<string, boolean>;
  /** Numeric node memory (cooldowns, delays, market start values). Absent in states from older builds. */
  nums?: Record<string, number>;
  /** Run seed for Random chance nodes. */
  seed?: number;
  actionCounts: Record<string, number>;
  lastValues: Record<string, number | boolean>;
  hud: { id: string; label: string; value: number; min?: number; max?: number; kind: 'gauge' | 'counter' }[];
  timeline: TimelineEntry[];
}
export interface TimelineEntry { step: number; at: string; fired: string[]; effects: string[]; values: Record<string, number> }

export interface Modifiers { difficulty: number; speed: number; environment: Record<string, number> }
export type Pulse =
  | { kind: 'resource'; target: string; amount: number; node: string }
  | { kind: 'spawn'; count: number; node: string }
  | { kind: 'event'; event: string; node: string }
  | { kind: 'notify'; text: string; node: string };

export const EMPTY_MODS: Modifiers = { difficulty: 0, speed: 0, environment: {} };

export function initModState(mod: CompiledMod | undefined, seed = 0): ModState {
  return {
    step: 0, nums: {}, seed: seed >>> 0,
    vars: Object.fromEntries((mod?.variables ?? []).map((v) => [v.id, v.initial])),
    objTargets: Object.fromEntries((mod?.objectives ?? []).map((o) => [o.id, o.target])),
    mem: {}, actionCounts: {}, lastValues: {}, hud: [], timeline: [],
  };
}

const clampVar = (mod: CompiledMod, id: string, v: number) => { const d = mod.variables.find((x) => x.id === id); return d ? Math.max(d.min, Math.min(d.max, v)) : v; };
const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);

/**
 * Evaluates the compiled graph once. Pure: returns the new mod state, the continuous modifiers
 * active this evaluation, and the pulses that fired. The game applies modifiers and pulses.
 */
export function evaluateMod(mod: CompiledMod | undefined, ms: ModState, ctx: { params: Readonly<Record<string, number>>; signals: Readonly<Record<string, number>>; label: string }): { state: ModState; mods: Modifiers; pulses: Pulse[] } {
  if (!mod) return { state: ms, mods: EMPTY_MODS, pulses: [] };
  const step = ms.step + 1;
  const vals = new Map<string, Record<string, number | boolean>>();
  const vars = { ...ms.vars };
  for (const v of mod.variables) if (v.perStep) vars[v.id] = clampVar(mod, v.id, vars[v.id]! + v.perStep);
  const objTargets = { ...ms.objTargets };
  const mem = { ...ms.mem };
  const nums = { ...(ms.nums ?? {}) };
  const mods: Modifiers = { difficulty: 0, speed: 0, environment: {} };
  const pulses: Pulse[] = [];
  const fired: string[] = [], effects: string[] = [];
  const hud: ModState['hud'] = [];
  const input = (node: (typeof mod.order)[number], port: string) => { const src = node.inputs[port]; return src ? vals.get(src.node)?.[src.port] : undefined; };
  const num = (node: (typeof mod.order)[number], port: string, fallback = 0) => { const v = input(node, port); return v === undefined ? fallback : n(v); };
  const bool = (node: (typeof mod.order)[number], port: string, fallback = false) => { const v = input(node, port); return v === undefined ? fallback : v === true; };
  /** Pulse gate: 'every' fires whenever active; 'rise' only on false→true. */
  const gate = (node: (typeof mod.order)[number], active: boolean) => {
    const prev = mem[node.id] ?? false; mem[node.id] = active;
    return node.params.mode === 'every' ? active : active && !prev;
  };
  for (const node of mod.order) {
    const p = node.params;
    let out: Record<string, number | boolean> = {};
    switch (node.type) {
      case 'market': out = { value: n(ctx.params[`m:${p.object}`]) }; break;
      case 'marketChange': {
        const now = n(ctx.params[`m:${p.object}`]), key = `${node.id}:start`;
        if (!(key in nums)) nums[key] = now;
        const start = nums[key]!;
        out = { change: now - start, percent: start === 0 ? 0 : ((now - start) / Math.abs(start)) * 100, start }; break;
      }
      case 'gameValue': out = { value: n(ctx.signals[String(p.signal)]) }; break;
      case 'variable': out = { value: n(vars[String(p.variable)]) }; break;
      case 'playerAction': { const c = ms.actionCounts[String(p.action)] ?? 0; out = { count: c, did: c > 0 }; break; }
      case 'timer': out = { tick: step % n(p.every) === 0, elapsed: step }; break;
      case 'constant': out = { value: n(p.value) }; break;
      case 'normalize': { const lo = n(p.min), hi = n(p.max); out = { out: hi > lo ? Math.max(0, Math.min(100, ((num(node, 'in') - lo) / (hi - lo)) * 100)) : 0 }; break; }
      case 'clamp': out = { out: Math.max(n(p.min), Math.min(n(p.max), num(node, 'in'))) }; break;
      case 'invert': out = { out: n(p.min) + n(p.max) - num(node, 'in') }; break;
      case 'average': { const xs = ['a', 'b', 'c', 'd'].filter((k) => node.inputs[k]).map((k) => num(node, k)); out = { out: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0 }; break; }
      case 'weighted': { let s = 0, w = 0; for (const k of ['a', 'b', 'c', 'd']) if (node.inputs[k]) { const wk = n(p[`w${k}`]); s += wk * num(node, k); w += wk; } out = { out: w ? s / w : 0 }; break; }
      case 'math': {
        const a = num(node, 'a'), b = node.inputs.b ? num(node, 'b') : n(p.value);
        const r = p.op === 'add' ? a + b : p.op === 'subtract' ? a - b : p.op === 'multiply' ? a * b : p.op === 'divide' ? (b === 0 ? 0 : a / b) : p.op === 'min' ? Math.min(a, b) : Math.max(a, b);
        out = { out: Number.isFinite(r) ? Math.max(-1e12, Math.min(1e12, r)) : 0 }; break;
      }
      case 'compare': {
        const a = num(node, 'a'), b = node.inputs.b ? num(node, 'b') : n(p.value);
        out = { out: p.op === 'gt' ? a > b : p.op === 'gte' ? a >= b : p.op === 'lt' ? a < b : p.op === 'lte' ? a <= b : p.op === 'eq' ? a === b : a !== b }; break;
      }
      case 'and': out = { out: bool(node, 'a') && bool(node, 'b') }; break;
      case 'or': out = { out: bool(node, 'a') || bool(node, 'b') }; break;
      case 'not': out = { out: !bool(node, 'a') }; break;
      case 'threshold': { const v = num(node, 'in'); out = { above: v > n(p.above), below: v <= n(p.above) }; break; }
      case 'branch': out = { out: bool(node, 'cond') ? num(node, 'then') : num(node, 'else') }; break;
      case 'trigger': {
        const v = bool(node, 'in'), prev = mem[node.id] ?? false; mem[node.id] = v;
        out = { pulse: p.edge === 'rise' ? v && !prev : p.edge === 'fall' ? !v && prev : v !== prev }; break;
      }
      case 'cooldown': {
        const last = nums[node.id], ready = last === undefined || step - last >= n(p.steps);
        const pass = bool(node, 'in') && ready;
        if (pass) nums[node.id] = step;
        out = { out: pass }; break;
      }
      case 'delay': {
        const v = bool(node, 'in'), prev = mem[node.id] ?? false; mem[node.id] = v;
        const due = nums[node.id];
        if (v && !prev && due === undefined) nums[node.id] = step + n(p.steps);
        const fire = due !== undefined && step >= due;
        if (fire) delete nums[node.id];
        out = { out: fire }; break;
      }
      case 'chance': {
        const active = bool(node, 'when', true);
        const pct = node.inputs.percent ? num(node, 'percent') : n(p.percent);
        out = { hit: active && rng(hashSeed('chance', ms.seed ?? 0, node.id, step)).next() * 100 < pct }; break;
      }
      case 'difficulty': case 'speed': case 'environment': {
        const active = bool(node, 'when', true);
        const amount = node.inputs.amount ? num(node, 'amount') : n(node.type === 'environment' ? p.amount : p.percent);
        out = { active };
        if (active) {
          if (node.type === 'environment') mods.environment[String(p.target)] = (mods.environment[String(p.target)] ?? 0) + amount;
          else mods[node.type] += amount;
          effects.push(`${node.type}${node.type === 'environment' ? `:${p.target}` : ''} ${amount >= 0 ? '+' : ''}${Math.round(amount * 100) / 100}`);
          fired.push(node.id);
        }
        break;
      }
      case 'resource': case 'spawn': case 'setVariable': case 'objective': case 'notify': case 'event': {
        const active = bool(node, 'when', node.type !== 'notify' && node.type !== 'event');
        const fire = gate(node, active);
        out = { fired: fire };
        if (!fire) break;
        fired.push(node.id);
        if (node.type === 'resource') {
          const amount = node.inputs.amount ? num(node, 'amount') : n(p.amount);
          const t = String(p.target);
          if (t.startsWith('var:')) vars[t.slice(4)] = clampVar(mod, t.slice(4), n(vars[t.slice(4)]) + amount);
          else pulses.push({ kind: 'resource', target: t, amount, node: node.id });
          effects.push(`+${Math.round(amount * 100) / 100} ${t.replace('var:', '')}`);
        } else if (node.type === 'spawn') {
          const count = Math.max(1, Math.min(20, Math.round(node.inputs.amount ? num(node, 'amount') : n(p.count))));
          pulses.push({ kind: 'spawn', count, node: node.id }); effects.push(`spawn ${count}`);
        } else if (node.type === 'setVariable') {
          const v = node.inputs.value ? num(node, 'value') : n(p.value), id = String(p.variable);
          vars[id] = clampVar(mod, id, p.op === 'set' ? v : n(vars[id]) + v); effects.push(`${id} ${p.op === 'set' ? '=' : '+='} ${Math.round(v * 100) / 100}`);
        } else if (node.type === 'objective') {
          const v = node.inputs.value ? num(node, 'value') : n(p.value), id = String(p.objective);
          objTargets[id] = p.op === 'set' ? v : n(objTargets[id]) + v; effects.push(`objective ${id} → ${objTargets[id]}`);
        } else if (node.type === 'notify') { pulses.push({ kind: 'notify', text: String(p.text), node: node.id }); effects.push(`notify “${p.text}”`); }
        else { pulses.push({ kind: 'event', event: String(p.event), node: node.id }); const msg = String(p.text ?? '').trim(); if (msg) pulses.push({ kind: 'notify', text: msg, node: node.id }); effects.push(`event ${p.event}${msg ? ` “${msg}”` : ''}`); }
        break;
      }
      case 'indicator': hud.push({ id: node.id, label: String(p.label), value: num(node, 'value'), min: n(p.min), max: n(p.max), kind: 'gauge' }); break;
      case 'counter': hud.push({ id: node.id, label: String(p.label), value: num(node, 'value'), kind: 'counter' }); break;
    }
    vals.set(node.id, out);
  }
  for (const v of mod.variables) if (v.display !== 'hidden') hud.push({ id: `var:${v.id}`, label: v.label, value: vars[v.id]!, min: v.min, max: v.max, kind: v.display === 'gauge' ? 'gauge' : 'counter' });
  const lastValues: Record<string, number | boolean> = {};
  for (const [k, o] of vals) for (const [port, v] of Object.entries(o)) lastValues[`${k}.${port}`] = typeof v === 'number' ? Math.round(v * 1000) / 1000 : v;
  const marketValues = Object.fromEntries(mod.marketInputs.map((m) => [m, Math.round(n(ctx.params[`m:${m}`]) * 100) / 100]));
  const timeline = fired.length || ms.timeline.length === 0
    ? [...ms.timeline, { step, at: ctx.label, fired, effects, values: marketValues }].slice(-200)
    : ms.timeline;
  return { state: { step, nums, seed: ms.seed ?? 0, vars, objTargets, mem, actionCounts: {}, lastValues, hud, timeline }, mods, pulses };
}

export function countAction(ms: ModState, action: string): ModState {
  return { ...ms, actionCounts: { ...ms.actionCounts, [action]: (ms.actionCounts[action] ?? 0) + 1 } };
}

/** Custom objectives: values from variables or game signals. */
export function customObjectives(mod: CompiledMod | undefined, ms: ModState, signals: Readonly<Record<string, number>>) {
  return (mod?.objectives ?? []).map((o) => {
    const value = o.source.type === 'variable' ? n(ms.vars[o.source.id]) : n(signals[o.source.id]);
    const target = n(ms.objTargets[o.id] ?? o.target);
    const met = o.comparator === 'gte' ? value >= target : value <= target;
    const progress = o.comparator === 'gte' ? (target <= 0 ? 1 : Math.max(0, Math.min(1, value / target))) : met ? 1 : 0;
    return { id: o.id, label: o.label.replace('{target}', String(Math.round(target))), kind: o.kind, value, target, met, progress };
  });
}

/** Combines built-in game status with creator objectives according to scene.objectiveMode. */
export function combineStatus(mod: CompiledMod | undefined, ms: ModState, signals: Readonly<Record<string, number>>, builtin: { failure: string | null; victory: string | null; timeUp: string | null }):
  { phase: 'playing' } | { phase: 'won'; reason: string } | { phase: 'lost'; reason: string } {
  if (builtin.failure) return { phase: 'lost', reason: builtin.failure };
  const custom = customObjectives(mod, ms, signals);
  const failed = custom.find((o) => o.kind === 'failure' && o.met);
  if (failed) return { phase: 'lost', reason: `Failure condition met: ${failed.label}` };
  const victories = custom.filter((o) => o.kind === 'victory');
  const customMet = victories.every((o) => o.met);
  const replace = mod?.scene.objectiveMode === 'replace' && victories.length > 0;
  if (replace ? customMet : builtin.victory && customMet) return { phase: 'won', reason: replace ? `Objectives met: ${victories.map((v) => v.label).join(', ')}` : builtin.victory! };
  if (builtin.timeUp) return { phase: 'lost', reason: victories.length && !customMet ? `${builtin.timeUp} Custom objectives were not met.` : builtin.timeUp };
  return { phase: 'playing' };
}

export function pulseLog(pulses: Pulse[], turn: number): LogEntry[] {
  return pulses.filter((p) => p.kind === 'notify').map((p) => ({ turn, kind: 'event' as const, text: (p as { text: string }).text }));
}
