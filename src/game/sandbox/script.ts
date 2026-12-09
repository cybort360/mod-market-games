// Moving-market scripts for the synthetic sandbox. A script is a sequence of the three sandbox
// scenarios (normal, storm, quiet) laid out over market days, with linear blends between them.
// The result is an ordinary replay timeline (one parameter set per period), so the games and
// the rules graph see market inputs change mid-run exactly as they do in a historical replay.
// Everything here is synthetic and must stay labelled that way wherever it is shown.
import type { MarketDay } from '../runtime/types.ts';

export type SandboxScenario = 'normal' | 'storm' | 'quiet';
export type ScriptId = 'steady' | 'shock' | 'calming' | 'buildup' | 'swings';

/** Anchor points: on `day` the market sits exactly at `scenario`; days between anchors blend linearly. */
type Anchor = readonly [day: number, scenario: SandboxScenario];

export const SCRIPT_DAYS = 24;
/** Below this many periods a script plays its phases one per period instead of blending. */
export const SHORT_SCRIPT = 6;
/**
 * Periods per script for each game. City months and Wars turns use the full 24 days; Volatility
 * changes market day once per 1,500-unit course segment and its default course has two segments.
 */
export const scriptDaysFor = (game: string): number => (game === 'arcade' ? 2 : SCRIPT_DAYS);

export const MARKET_SCRIPTS: readonly { id: ScriptId; label: string; description: string; anchors: readonly Anchor[] }[] = [
  { id: 'steady', label: 'Steady', description: 'The chosen scenario for the whole run (no movement).', anchors: [] },
  { id: 'shock', label: 'Shock and recovery', description: 'Normal, then a storm around day 8, then back to normal by day 16.', anchors: [[0, 'normal'], [6, 'normal'], [8, 'storm'], [12, 'storm'], [16, 'normal'], [23, 'normal']] },
  { id: 'calming', label: 'Calming down', description: 'Starts in a storm and settles to quiet.', anchors: [[0, 'storm'], [5, 'storm'], [12, 'normal'], [18, 'quiet'], [23, 'quiet']] },
  { id: 'buildup', label: 'Build-up', description: 'Starts quiet and builds into a storm.', anchors: [[0, 'quiet'], [5, 'quiet'], [12, 'normal'], [18, 'storm'], [23, 'storm']] },
  { id: 'swings', label: 'Swings', description: 'Alternates between quiet and storm every few days.', anchors: [[0, 'normal'], [3, 'storm'], [7, 'quiet'], [11, 'storm'], [15, 'quiet'], [19, 'storm'], [23, 'normal']] },
];

export const scriptById = (id: string) => MARKET_SCRIPTS.find((s) => s.id === id);
/** Scenarios a script needs resolved before it can be built. */
export const scriptScenarios = (id: ScriptId): SandboxScenario[] => [...new Set((scriptById(id)?.anchors ?? []).map((a) => a[1]))];

/**
 * Builds a synthetic timeline from completed parameter sets per scenario. Every key present in the
 * scenarios is blended; a key missing from either side keeps the side that has it. Returns null for
 * the steady script (the caller plays fixed parameters instead).
 */
export function buildScriptTimeline(id: ScriptId, byScenario: Readonly<Partial<Record<SandboxScenario, Readonly<Record<string, number>>>>>, days = SCRIPT_DAYS): MarketDay[] | null {
  const script = scriptById(id);
  if (!script || !script.anchors.length) return null;
  for (const sc of scriptScenarios(id)) if (!byScenario[sc]) throw new Error(`Missing sandbox values for the ${sc} scenario`);
  const out: MarketDay[] = [];
  if (days < SHORT_SCRIPT) {
    // Too few periods to show a blend: play the script's distinct phases in order, one per period.
    const phases = script.anchors.map((x) => x[1]).filter((sc, i, xs) => i === 0 || xs[i - 1] !== sc);
    for (let d = 0; d < days; d++) {
      const sc = phases[Math.min(phases.length - 1, (days >= phases.length ? Math.floor((d * phases.length) / days) : d))]!;
      out.push({ date: `synthetic day ${d + 1} (${sc})`, params: { ...byScenario[sc]! } });
    }
    return out;
  }
  for (let d = 0; d < days; d++) {
    const day = (d * (script.anchors.at(-1)![0])) / Math.max(1, days - 1);
    let i = 0;
    while (i < script.anchors.length - 2 && script.anchors[i + 1]![0] <= day) i++;
    const [d0, s0] = script.anchors[i]!, [d1, s1] = script.anchors[Math.min(i + 1, script.anchors.length - 1)]!;
    const t = d1 > d0 ? Math.max(0, Math.min(1, (day - d0) / (d1 - d0))) : 0;
    const a = byScenario[s0]!, b = byScenario[s1]!;
    const params: Record<string, number> = {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const x = a[k], y = b[k];
      params[k] = typeof x === 'number' && typeof y === 'number' ? Math.round((x + (y - x) * t) * 1000) / 1000 : (x ?? y)!;
    }
    const near = t < 0.5 ? s0 : s1;
    out.push({ date: `synthetic day ${d + 1} (${s0 === s1 || t === 0 ? near : `${s0}→${s1}`})`, params });
  }
  return out;
}
