// Balance checker: plays a draft many times with scripted test players across sandbox scenarios and
// seeds, then summarises win rate, run length, score, loss reasons and rules that never fired.
// Pure and deterministic: the same draft, cases and seeds always give the same report.
import type { AnyGame, MarketDay } from '../runtime/types.ts';
import { TICK_HZ } from '../games/arcade.ts';
import { initContext } from '../runtime/session.ts';
import type { CompiledMod } from '../graph/compile.ts';
import type { ModState } from '../graph/runtime.ts';
import { arcadeIdle, arcadePlanner, cityPassive, cityStrategist, warsPassive, warsStrategist } from './bots.ts';

export type PlayerKind = 'skilled' | 'idle';
export interface BalanceCase { id: string; label: string; params: Record<string, number>; timeline?: MarketDay[] }
export interface BalanceRun {
  caseId: string; player: PlayerKind; seed: number;
  outcome: 'won' | 'lost'; reason: string; score: number;
  /** Run length in the game's own unit (see LENGTH_UNIT). */
  length: number;
  /** Node ids that fired at least once in the recorded timeline. */
  fired: string[];
  /** True when the run's rules timeline hit its 200-entry cap, so early firings may be missing. */
  truncated: boolean;
}

/** Runs per case for each player. Volatility is simulated tick by tick, so it gets fewer runs. */
export const RUNS_PER_CASE: Readonly<Record<string, number>> = { city: 12, wars: 12, arcade: 6 };
export const LENGTH_UNIT: Readonly<Record<string, string>> = { city: 'months', wars: 'turns', arcade: 'seconds' };
/** City and Wars count turns; Volatility counts seconds (60 ticks per second). */
function runLength(state: unknown): number {
  const s = state as { turn?: number; tick?: number };
  return typeof s.turn === 'number' ? s.turn : typeof s.tick === 'number' ? Math.round(s.tick / TICK_HZ) : 0;
}
/** Fixed seed list so reports are reproducible. */
export const balanceSeeds = (n: number, base = 1): number[] => Array.from({ length: n }, (_, i) => (Math.imul(base + i, 2654435761) >>> 0) || 1);

const PLAYERS: Record<string, Record<PlayerKind, (s: never) => { state: unknown }>> = {
  city: { skilled: cityStrategist as never, idle: cityPassive as never },
  arcade: { skilled: arcadePlanner as never, idle: arcadeIdle as never },
  wars: { skilled: warsStrategist as never, idle: warsPassive as never },
};

/** One scripted run. Options are the game defaults (standard length, default faction/course). */
export function playOnce(def: AnyGame, mod: CompiledMod | undefined, c: BalanceCase, player: PlayerKind, seed: number, difficulty = 'normal'): BalanceRun {
  const options = Object.fromEntries(def.options.map((o) => [o.id, o.default]));
  const start = def.init(initContext(def, { params: c.params, seed, difficulty, options, ...(mod ? { mod } : {}), ...(c.timeline?.length ? { timeline: c.timeline } : {}) }));
  const bot = PLAYERS[def.id]?.[player];
  if (!bot) throw new Error(`No test player for ${def.id}`);
  const end = bot(start as never).state;
  const st = def.status(end);
  const ms = (end as { mod?: ModState }).mod;
  const fired = [...new Set((ms?.timeline ?? []).flatMap((t) => t.fired))].sort();
  return {
    caseId: c.id, player, seed,
    outcome: st.phase === 'won' ? 'won' : 'lost', reason: st.phase === 'playing' ? 'Did not finish' : st.reason,
    score: def.score(end).total, length: runLength(end), fired, truncated: (ms?.timeline.length ?? 0) >= 200,
  };
}

export interface CaseSummary { caseId: string; label: string; player: PlayerKind; runs: number; wins: number; winRate: number; avgScore: number; avgLength: number; topLoss: { reason: string; count: number } | null }
export interface BalanceReport {
  cases: CaseSummary[];
  /** Graph node ids that never fired in any run, by node id (outputs that only display are excluded). */
  neverFired: string[];
  truncated: boolean;
  /** Plain-language findings, most important first. */
  findings: string[];
}

const PULSE_OR_EFFECT = new Set(['difficulty', 'speed', 'environment', 'resource', 'spawn', 'setVariable', 'objective', 'notify', 'event']);

export function summarize(cases: readonly BalanceCase[], runs: readonly BalanceRun[], mod: CompiledMod | undefined): BalanceReport {
  const out: CaseSummary[] = [];
  for (const c of cases) for (const player of ['skilled', 'idle'] as PlayerKind[]) {
    const rs = runs.filter((r) => r.caseId === c.id && r.player === player);
    if (!rs.length) continue;
    const wins = rs.filter((r) => r.outcome === 'won').length;
    const losses = new Map<string, number>();
    for (const r of rs) if (r.outcome === 'lost') losses.set(r.reason, (losses.get(r.reason) ?? 0) + 1);
    const top = [...losses.entries()].sort((a, b) => b[1] - a[1])[0];
    out.push({
      caseId: c.id, label: c.label, player, runs: rs.length, wins, winRate: wins / rs.length,
      avgScore: Math.round(rs.reduce((a, r) => a + r.score, 0) / rs.length), avgLength: Math.round(rs.reduce((a, r) => a + r.length, 0) / rs.length),
      topLoss: top ? { reason: top[0], count: top[1] } : null,
    });
  }
  const firedAny = new Set(runs.flatMap((r) => r.fired));
  const neverFired = (mod?.order ?? []).filter((n) => PULSE_OR_EFFECT.has(n.type) && !firedAny.has(n.id)).map((n) => n.id);
  const truncated = runs.some((r) => r.truncated);
  const findings: string[] = [];
  const skilled = out.filter((s) => s.player === 'skilled'), idle = out.filter((s) => s.player === 'idle');
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  for (const s of skilled) if (s.winRate === 0) findings.push(`The skilled test player never won in “${s.label}”${s.topLoss ? ` (most common loss: ${s.topLoss.reason})` : ''}. This case may be too hard.`);
  for (const s of idle) if (s.winRate > 0) findings.push(`A player who does nothing won ${pct(s.winRate)} of runs in “${s.label}”. This case may be too easy.`);
  const rates = skilled.map((s) => s.winRate);
  if (rates.length > 1 && Math.max(...rates) - Math.min(...rates) >= 0.5) findings.push(`Market conditions swing the skilled win rate from ${pct(Math.min(...rates))} to ${pct(Math.max(...rates))}. That can be intended, but check it feels fair.`);
  if (neverFired.length) findings.push(`${neverFired.length} rule node${neverFired.length === 1 ? '' : 's'} never fired: ${neverFired.join(', ')}.${truncated ? ' (Long runs keep only the last 200 rule evaluations, so an early firing may be missed.)' : ''}`);
  if (!findings.length) findings.push(`No obvious problems: the skilled test player wins sometimes, doing nothing does not win, and every rule fired at least once.`);
  return { cases: out, neverFired, truncated, findings };
}
