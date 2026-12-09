// Studio testing tools: where the preview's market inputs come from (sandbox scenario, moving-market
// script, manual what-if values, live, historical), seed control, and the balance checker.
import { useState } from 'react';
import { api, type ModeOptions, type Resolution } from '../api.ts';
import { gameRegistry } from '../../game/registry.ts';
import { completeParams } from '../../game/runtime/session.ts';
import type { MarketDay } from '../../game/runtime/types.ts';
import { compileSpecMod } from '../../spec/mod.ts';
import { parameterDefinition } from '../../game/registry.ts';
import { builtinObject } from '../../market/sdk/builtins.ts';
import type { GameSpec } from '../../spec/schema.ts';
import { MARKET_SCRIPTS, buildScriptTimeline, scriptById, scriptDaysFor, scriptScenarios, type SandboxScenario, type ScriptId } from '../../game/sandbox/script.ts';
import { LENGTH_UNIT, RUNS_PER_CASE, balanceSeeds, playOnce, summarize, type BalanceCase, type BalanceReport, type BalanceRun, type PlayerKind } from '../../game/sandbox/balance.ts';

export interface TestSetup {
  source: 'sandbox' | 'live' | 'historical';
  scenario: SandboxScenario;
  /** Seed of the synthetic market data (sandbox only). */
  dataSeed: number;
  script: ScriptId;
  /** Fixed game seed for the preview, or null for a new random seed each run. */
  gameSeed: number | null;
  asOf: string;
  /** Manual what-if values by parameter id (game parameters and `m:<object>` inputs); sandbox only. */
  manual: Record<string, number> | null;
}

export const DEFAULT_SETUP: TestSetup = { source: 'sandbox', scenario: 'normal', dataSeed: 42, script: 'steady', gameSeed: null, asOf: new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10), manual: null };
const SCENARIOS: [SandboxScenario, string][] = [['normal', 'Normal'], ['storm', 'Storm'], ['quiet', 'Quiet']];

export const modeOf = (t: TestSetup, scenario = t.scenario): ModeOptions =>
  t.source === 'live' ? { mode: 'live' } : t.source === 'historical' ? { mode: 'historical', asOf: t.asOf } : { mode: 'sandbox', scenario, seed: t.dataSeed };

export interface PreparedRun { resolution: Resolution; params: Record<string, number | null>; timeline?: MarketDay[]; note: string }

/** Resolves market inputs for one preview according to the setup. Live and historical never get synthetic substitutes. */
export async function prepareRun(spec: GameSpec, t: TestSetup): Promise<PreparedRun> {
  const resolution = await api.resolve(spec, modeOf(t));
  if (t.source !== 'sandbox') return { resolution, params: resolution.params, note: t.source === 'live' ? 'Live market inputs.' : `Historical inputs as of ${t.asOf}.` };
  if (t.manual) return { resolution, params: { ...resolution.params, ...t.manual }, note: 'Manual what-if values (synthetic, set by you).' };
  if (t.script === 'steady') return { resolution, params: resolution.params, note: `Synthetic sandbox, ${t.scenario} scenario, data seed ${t.dataSeed}.` };
  const timeline = await scriptTimeline(spec, t, resolution);
  return { resolution, params: timeline[0]!.params, timeline, note: `Synthetic moving market: ${scriptById(t.script)!.label}, ${timeline.length} days, data seed ${t.dataSeed}. Inputs change ${spec.game === 'arcade' ? 'every 1,500 units of course (one market day per segment)' : `each ${gameRegistry[spec.game].hooks.stepLabel}`}.` };
}

async function completed(spec: GameSpec, r: Resolution): Promise<Record<string, number>> {
  const p = completeParams(gameRegistry[spec.game], r.params);
  if (!p.params) throw new Error(`Missing market inputs: ${p.missing.join(', ')}`);
  return p.params;
}

async function scenarioParams(spec: GameSpec, t: TestSetup, scenarios: SandboxScenario[], known?: Resolution): Promise<Partial<Record<SandboxScenario, Record<string, number>>>> {
  const out: Partial<Record<SandboxScenario, Record<string, number>>> = {};
  await Promise.all(scenarios.map(async (sc) => { out[sc] = await completed(spec, known && sc === t.scenario ? known : await api.resolve(spec, modeOf(t, sc))); }));
  return out;
}

async function scriptTimeline(spec: GameSpec, t: TestSetup, known?: Resolution): Promise<MarketDay[]> {
  return buildScriptTimeline(t.script, await scenarioParams(spec, t, scriptScenarios(t.script), known), scriptDaysFor(spec.game))!;
}

/** Inputs a creator can set by hand: bound game parameters plus Market Objects read by the graph. */
export function manualInputs(spec: GameSpec): { id: string; label: string; min: number; max: number }[] {
  const def = gameRegistry[spec.game];
  const params = def.parameters.filter((p) => p.required || spec.rules.some((r) => r.target === p.id)).map((p) => ({ id: p.id, label: p.label, min: p.min, max: p.max }));
  let market: string[] = [];
  try { market = compileSpecMod(spec)?.marketInputs ?? []; } catch { market = []; }
  return [...params, ...market.map((id) => {
    const o = builtinObject(id) ?? spec.objects?.find((x) => x.id === id);
    const lo = o ? Math.min(o.output.low, o.output.high) : 0, hi = o ? Math.max(o.output.low, o.output.high) : 100;
    return { id: `m:${id}`, label: o?.name ?? id, min: lo, max: hi };
  })];
}

export function TestControls({ spec, setup, setSetup, historicalBlocked, lastParams }: { spec: GameSpec; setup: TestSetup; setSetup: (t: TestSetup) => void; historicalBlocked: string | null; lastParams: Record<string, number | null> | null }) {
  const inputs = manualInputs(spec);
  const startManual = () => setSetup({ ...setup, manual: Object.fromEntries(inputs.map((i) => { const v = lastParams?.[i.id]; const d = parameterDefinition(spec.game, i.id); return [i.id, typeof v === 'number' ? v : d?.neutral ?? Math.round((i.min + i.max) / 2)]; })) });
  return <>
    <label>Test against<select data-testid="test-mode" value={setup.source} onChange={(e) => setSetup({ ...setup, source: e.target.value as TestSetup['source'], manual: null })}>
      <option value="sandbox">Synthetic sandbox</option><option value="live">Live markets</option>
      <option value="historical" disabled={!!historicalBlocked} title={historicalBlocked ?? undefined}>{historicalBlocked ? 'Historical (unavailable for these bindings)' : 'Historical scenario'}</option></select></label>
    {setup.source === 'sandbox' && !setup.manual ? <>
      <label>Scenario<select data-testid="test-scenario" value={setup.scenario} disabled={setup.script !== 'steady'} title={setup.script !== 'steady' ? 'The market script sets the scenario day by day' : undefined} onChange={(e) => setSetup({ ...setup, scenario: e.target.value as SandboxScenario })}>{SCENARIOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label>Market over time<select data-testid="test-script" value={setup.script} onChange={(e) => setSetup({ ...setup, script: e.target.value as ScriptId })} title={scriptById(setup.script)?.description}>{MARKET_SCRIPTS.map((s) => <option key={s.id} value={s.id} title={s.description}>{s.label}</option>)}</select></label>
      <label>Data seed<input data-testid="test-data-seed" type="number" min={0} max={2 ** 31} step={1} value={setup.dataSeed} style={{ width: 96 }} onChange={(e) => { const v = Math.trunc(Number(e.target.value)); if (Number.isFinite(v) && v >= 0 && v <= 2 ** 31) setSetup({ ...setup, dataSeed: v }); }} /></label>
    </> : null}
    {setup.source === 'historical' ? <label>Date (UTC)<input type="date" value={setup.asOf} max={new Date(Date.now() - 864e5).toISOString().slice(0, 10)} onChange={(e) => setSetup({ ...setup, asOf: e.target.value })} /></label> : null}
    <label>Game seed<input data-testid="test-game-seed" type="number" min={0} max={4294967295} step={1} placeholder="Random" value={setup.gameSeed ?? ''} style={{ width: 112 }} onChange={(e) => { const raw = e.target.value.trim(); const v = Math.trunc(Number(raw)); setSetup({ ...setup, gameSeed: raw === '' ? null : Number.isFinite(v) && v >= 0 && v <= 4294967295 ? v : setup.gameSeed }); }} /></label>
    {setup.source === 'sandbox' ? <button className="secondary small" data-testid="test-manual" aria-pressed={!!setup.manual} onClick={() => (setup.manual ? setSetup({ ...setup, manual: null }) : startManual())}>{setup.manual ? 'Back to sandbox data' : 'What-if values'}</button> : null}
  </>;
}

export function ManualValues({ spec, setup, setSetup }: { spec: GameSpec; setup: TestSetup; setSetup: (t: TestSetup) => void }) {
  if (!setup.manual) return null;
  const inputs = manualInputs(spec);
  return <div className="whatif" data-testid="whatif"><small className="muted whatif-note">What-if values are set by you, not market data. Press Test to play with them.</small>
    {inputs.map((i) => { const v = setup.manual![i.id] ?? i.min; const step = i.max - i.min > 20 ? 1 : 0.1; return <label key={i.id} className="whatif-row"><span>{i.label}</span>
      <input type="range" min={i.min} max={i.max} step={step} value={v} data-testid={`whatif-${i.id}`} onChange={(e) => setSetup({ ...setup, manual: { ...setup.manual!, [i.id]: Number(e.target.value) } })} />
      <output>{Math.round(v * 10) / 10}</output></label>; })}
  </div>;
}

type Progress = { done: number; total: number };

export function BalancePanel({ spec, setup, valid }: { spec: GameSpec; setup: TestSetup; valid: boolean }) {
  const [report, setReport] = useState<BalanceReport | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const def = gameRegistry[spec.game];
  const unit = LENGTH_UNIT[spec.game] ?? 'steps';

  async function run() {
    setError(null); setReport(null);
    try {
      const mod = compileSpecMod(spec);
      const t: TestSetup = { ...setup, source: 'sandbox', manual: null };
      const byScenario = await scenarioParams(spec, t, ['normal', 'storm', 'quiet']);
      const cases: BalanceCase[] = SCENARIOS.map(([sc, label]) => ({ id: sc, label: `${label} (steady)`, params: byScenario[sc]! }));
      if (setup.script !== 'steady') {
        const timeline = buildScriptTimeline(setup.script, byScenario, scriptDaysFor(spec.game))!;
        cases.push({ id: `script:${setup.script}`, label: scriptById(setup.script)!.label, params: timeline[0]!.params, timeline });
      }
      const seeds = balanceSeeds(RUNS_PER_CASE[spec.game] ?? 6);
      const jobs: [BalanceCase, PlayerKind, number][] = cases.flatMap((c) => (['skilled', 'idle'] as PlayerKind[]).flatMap((p) => seeds.map((s) => [c, p, s] as [BalanceCase, PlayerKind, number])));
      const runs: BalanceRun[] = [];
      setProgress({ done: 0, total: jobs.length });
      // One run per macrotask keeps the studio responsive while the checker works.
      for (const [c, p, s] of jobs) {
        await new Promise((r) => setTimeout(r, 0));
        runs.push(playOnce(def, mod, c, p, s));
        setProgress({ done: runs.length, total: jobs.length });
      }
      setReport(summarize(cases, runs, mod));
    } catch (e) { setError((e as Error).message); }
    setProgress(null);
  }

  const pct = (x: number) => `${Math.round(x * 100)}%`;
  return <div className="stack balance" data-testid="balance">
    <div className="row">
      <button data-testid="balance-run" onClick={() => void run()} disabled={!valid || !!progress}>{progress ? `Running… ${progress.done}/${progress.total}` : 'Run balance check'}</button>
      <small className="muted">Plays your draft {RUNS_PER_CASE[spec.game]} times per case with a skilled scripted player and with a player who does nothing, on Normal difficulty, against synthetic sandbox data (data seed {setup.dataSeed}){setup.script !== 'steady' ? ` plus the “${scriptById(setup.script)!.label}” script` : ''}. Scripted players are simple heuristics that don’t understand your custom rules, so treat the numbers as a rough guide.</small>
    </div>
    {!valid ? <div className="notice warn">Fix the validation issues first.</div> : null}
    {progress ? <progress max={progress.total} value={progress.done} aria-label="Balance check progress" /> : null}
    {error ? <div className="notice error">{error}</div> : null}
    {report ? <>
      <ul className="balance-findings" data-testid="balance-findings">{report.findings.map((f, i) => <li key={i}>{f}</li>)}</ul>
      <div className="tablewrap" tabIndex={0} role="region" aria-label="Balance results"><table className="scoretable" data-testid="balance-table"><thead><tr><th>Market</th><th>Test player</th><th>Wins</th><th>Average length</th><th>Average score</th><th>Most common loss</th></tr></thead><tbody>
        {report.cases.map((c) => <tr key={`${c.caseId}:${c.player}`}><td>{c.label}</td><td>{c.player === 'skilled' ? 'Skilled' : 'Does nothing'}</td><td>{c.wins}/{c.runs} ({pct(c.winRate)})</td><td>{c.avgLength} {unit}</td><td>{c.avgScore}</td><td>{c.topLoss ? `${c.topLoss.reason} (${c.topLoss.count})` : '—'}</td></tr>)}
      </tbody></table></div>
    </> : null}
  </div>;
}
