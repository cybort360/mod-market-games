// Studio sandbox tools: moving-market scripts, the newer logic nodes, and the balance checker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileGraph, type CompiledMod } from '../../src/game/graph/compile.ts';
import { evaluateMod, initModState, type ModState } from '../../src/game/graph/runtime.ts';
import type { Graph } from '../../src/game/graph/model.ts';
import { CITY_HOOKS } from '../../src/game/games/city.ts';
import { BUILTIN_IDS } from '../../src/market/sdk/builtins.ts';
import { MARKET_SCRIPTS, SCRIPT_DAYS, buildScriptTimeline, scriptScenarios } from '../../src/game/sandbox/script.ts';
import { balanceSeeds, playOnce, summarize, type BalanceCase } from '../../src/game/sandbox/balance.ts';
import { gameRegistry } from '../../src/game/registry.ts';
import { completeParams } from '../../src/game/runtime/session.ts';
import { templates } from '../../src/spec/templates.ts';
import { compileSpecMod } from '../../src/spec/mod.ts';
import { createMarketEngine } from '../../src/market/engine.ts';
import { createRecorder } from '../../src/market/ingestion/recorder.ts';

const VOL = 'mo.solana.realized-vol-30d';
const node = (id: string, type: string, params: Record<string, number | string> = {}) => ({ id, type, params, position: { x: 0, y: 0 } });
const edge = (id: string, from: string, fp: string, to: string, tp: string) => ({ id, from: { node: from, port: fp }, to: { node: to, port: tp } });
const build = (g: Graph): CompiledMod => { const r = compileGraph(g, { objectiveMode: 'extend' }, { game: 'city', hooks: CITY_HOOKS, variables: [], objectives: [], marketObjects: [...BUILTIN_IDS] }); if (!r.ok) assert.fail(JSON.stringify(r.issues)); return r.mod; };
/** Runs the graph for each params entry and returns each step's lastValues. */
function run(mod: CompiledMod, steps: Record<string, number>[], seed = 7): Record<string, number | boolean>[] {
  let ms: ModState = initModState(mod, seed); const out: Record<string, number | boolean>[] = [];
  for (const params of steps) { ms = evaluateMod(mod, ms, { params, signals: {}, label: '' }).state; out.push(ms.lastValues); }
  return out;
}

const scen = { normal: { storm: 30, [`m:${VOL}`]: 40 }, storm: { storm: 90, [`m:${VOL}`]: 100 }, quiet: { storm: 5, [`m:${VOL}`]: 10 } };

test('scripts: steady has no timeline; others blend between scenario anchors over 24 labelled synthetic days', () => {
  assert.equal(buildScriptTimeline('steady', scen), null);
  const tl = buildScriptTimeline('shock', scen)!;
  assert.equal(tl.length, SCRIPT_DAYS);
  assert.equal(tl[0]!.params.storm, 30);
  assert.equal(tl[7]!.params.storm, 60, 'halfway between normal (day 6) and storm (day 8)');
  assert.equal(tl[10]!.params.storm, 90);
  assert.equal(tl[23]!.params.storm, 30);
  assert.ok(tl.every((d) => d.date.startsWith('synthetic day ')), 'every day is labelled synthetic');
  for (const s of MARKET_SCRIPTS.filter((x) => x.id !== 'steady')) {
    const t = buildScriptTimeline(s.id, scen)!;
    assert.ok(t.every((d) => d.params.storm! >= 5 && d.params.storm! <= 90), `${s.id} stays inside the scenario range`);
  }
  assert.deepEqual(scriptScenarios('buildup').sort(), ['normal', 'quiet', 'storm']);
  assert.throws(() => buildScriptTimeline('shock', { normal: scen.normal }), /storm scenario/);
  // Short timelines (Volatility has two market segments on its default course) play the phases in order.
  assert.deepEqual(buildScriptTimeline('shock', scen, 2)!.map((d) => d.params.storm), [30, 90]);
  assert.deepEqual(buildScriptTimeline('shock', scen, 3)!.map((d) => d.params.storm), [30, 90, 30]);
  assert.deepEqual(buildScriptTimeline('calming', scen, 2)!.map((d) => d.params.storm), [90, 30]);
});

test('market change node: change and percent are measured from the first evaluation', () => {
  const mod = build({ nodes: [node('mc', 'marketChange', { object: VOL })], edges: [] });
  assert.deepEqual(mod.marketInputs, [VOL], 'its Market Object is resolved like a Market Object node');
  const v = run(mod, [40, 50, 30].map((x) => ({ [`m:${VOL}`]: x })));
  assert.deepEqual([v[0]!['mc.change'], v[1]!['mc.change'], v[2]!['mc.change']], [0, 10, -10]);
  assert.equal(v[1]!['mc.percent'], 25);
  assert.equal(v[2]!['mc.start'], 40);
});

test('cooldown passes once, then waits N evaluations', () => {
  const mod = build({ nodes: [node('k', 'constant', { value: 1 }), node('t', 'threshold', { above: 0 }), node('cd', 'cooldown', { steps: 3 })], edges: [edge('e1', 'k', 'value', 't', 'in'), edge('e2', 't', 'above', 'cd', 'in')] });
  assert.deepEqual(run(mod, Array(7).fill({})).map((v) => v['cd.out']), [true, false, false, true, false, false, true]);
});

test('delay pulses N evaluations after the input rises, once per rise', () => {
  const mod = build({ nodes: [node('m', 'market', { object: VOL }), node('t', 'threshold', { above: 50 }), node('d', 'delay', { steps: 2 })], edges: [edge('e1', 'm', 'value', 't', 'in'), edge('e2', 't', 'above', 'd', 'in')] });
  const seq = [10, 60, 60, 60, 60, 10, 70, 70, 70].map((x) => ({ [`m:${VOL}`]: x }));
  assert.deepEqual(run(mod, seq).map((v) => v['d.out']), [false, false, false, true, false, false, false, false, true]);
});

test('random chance is seeded: same seed same rolls, roughly the requested rate, 0% and 100% exact', () => {
  const mod = (pct: number) => build({ nodes: [node('c', 'chance', { percent: pct })], edges: [] });
  const hits = (pct: number, seed: number) => run(mod(pct), Array(400).fill({}), seed).map((v) => v['c.hit']);
  assert.deepEqual(hits(30, 5), hits(30, 5));
  assert.notDeepEqual(hits(30, 5), hits(30, 6));
  const rate = hits(30, 5).filter(Boolean).length / 400;
  assert.ok(rate > 0.22 && rate < 0.38, `rate ${rate}`);
  assert.ok(hits(0, 1).every((h) => h === false));
  assert.ok(hits(100, 1).every((h) => h === true));
});

test('older saved mod states without numeric memory still evaluate', () => {
  const mod = build({ nodes: [node('k', 'constant', { value: 1 }), node('t', 'threshold', { above: 0 }), node('cd', 'cooldown', { steps: 2 })], edges: [edge('e1', 'k', 'value', 't', 'in'), edge('e2', 't', 'above', 'cd', 'in')] });
  const legacy = { ...initModState(mod) } as ModState; delete legacy.nums; delete legacy.seed;
  assert.equal(evaluateMod(mod, legacy, { params: {}, signals: {}, label: '' }).state.lastValues['cd.out'], true);
});

test('balance checker: deterministic, flags never-fired rules, skilled beats idle on the City template', async () => {
  const engine = createMarketEngine({ source: null, recorder: createRecorder({ now: () => Date.now() }) });
  const spec = { ...templates[0]!, graph: { nodes: [node('m', 'market', { object: VOL }), node('t', 'threshold', { above: 1000 }), node('n', 'notify', { text: 'never', mode: 'rise' })], edges: [edge('e1', 'm', 'value', 't', 'in'), edge('e2', 't', 'above', 'n', 'when')] } };
  const def = gameRegistry.city, mod = compileSpecMod(spec);
  const r = await engine.resolveSpec(spec, { mode: 'sandbox', scenario: 'normal', seed: 42 });
  const cases: BalanceCase[] = [{ id: 'normal', label: 'Normal', params: completeParams(def, r.params).params! }];
  const seeds = balanceSeeds(4);
  const runs = cases.flatMap((c) => (['skilled', 'idle'] as const).flatMap((p) => seeds.map((s) => playOnce(def, mod, c, p, s))));
  assert.deepEqual(runs, cases.flatMap((c) => (['skilled', 'idle'] as const).flatMap((p) => seeds.map((s) => playOnce(def, mod, c, p, s)))), 'same inputs, same runs');
  const rep = summarize(cases, runs, mod);
  const skilled = rep.cases.find((c) => c.player === 'skilled')!, idle = rep.cases.find((c) => c.player === 'idle')!;
  assert.ok(skilled.winRate > idle.winRate);
  assert.ok(skilled.avgLength > 0);
  assert.deepEqual(rep.neverFired, ['n']);
  assert.ok(rep.findings.some((f) => /never fired: n/.test(f)));
});

test('rules examples: each is a valid spec for its game and compiles', async () => {
  const { EXAMPLES } = await import('../../src/spec/examples.ts');
  const { checkSpec } = await import('../../src/spec/schema.ts');
  assert.ok(EXAMPLES.length >= 6);
  assert.equal(new Set(EXAMPLES.map((x) => x.id)).size, EXAMPLES.length);
  for (const x of EXAMPLES) {
    const spec = x.build('Tester');
    const r = checkSpec(spec);
    assert.ok(r.ok, `${x.id}: ${JSON.stringify(!r.ok && r.issues)}`);
    assert.equal(spec.game, x.game, x.id);
    assert.ok(compileSpecMod(spec)!.order.length > 0, x.id);
  }
});

test('event node: optional message is logged alongside the built-in event; empty message is allowed', () => {
  const mod = build({ nodes: [node('t', 'timer', { every: 1 }), node('ev', 'event', { event: 'boom', text: 'Exports soar!', mode: 'rise' }), node('ev2', 'event', { event: 'boom', mode: 'rise' })], edges: [edge('e1', 't', 'tick', 'ev', 'when'), edge('e2', 't', 'tick', 'ev2', 'when')] });
  const r = evaluateMod(mod, initModState(mod), { params: {}, signals: {}, label: '' });
  assert.deepEqual(r.pulses.map((p) => p.kind), ['event', 'notify', 'event']);
  assert.equal((r.pulses[1] as { text: string }).text, 'Exports soar!');
});

test('node groups: save keeps internal connections only; insert gets fresh ids; bad stored data is ignored', async () => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  const { saveGroup, listGroups, instantiateGroup, deleteGroup } = await import('../../src/client/studio/groups.ts');
  const graph: Graph = { nodes: [{ ...node('vol', 'market', { object: VOL }), position: { x: 100, y: 50 } }, { ...node('hi', 'threshold', { above: 60 }), position: { x: 300, y: 50 } }, node('out', 'notify', { text: 'x', mode: 'rise' })], edges: [edge('e1', 'vol', 'value', 'hi', 'in'), edge('e2', 'hi', 'above', 'out', 'when')] };
  const g = saveGroup('Alarm', 'city', graph, ['vol', 'hi'])!;
  assert.deepEqual(g.edges.map((e) => e.id), ['e1'], 'the edge to an unselected node is dropped');
  assert.deepEqual(g.nodes.map((n) => n.position), [{ x: 0, y: 0 }, { x: 200, y: 0 }]);
  const add = instantiateGroup(g, graph, { x: 40, y: 400 });
  assert.ok(add.ids.every((id) => !graph.nodes.some((n) => n.id === id)), 'ids do not collide');
  assert.equal(add.edges[0]!.from.node, add.ids[0]);
  assert.equal(add.edges[0]!.to.node, add.ids[1]);
  assert.ok(!graph.edges.some((e) => e.id === add.edges[0]!.id));
  const merged = { nodes: [...graph.nodes, ...add.nodes], edges: [...graph.edges, ...add.edges] };
  assert.ok(compileGraph(merged, { objectiveMode: 'extend' }, { game: 'city', hooks: CITY_HOOKS, variables: [], objectives: [], marketObjects: [...BUILTIN_IDS] }).ok);
  store.set('mod.studio.groups.v1', JSON.stringify([{ junk: true }, ...JSON.parse(store.get('mod.studio.groups.v1')!)]));
  assert.equal(listGroups().length, 1, 'unparseable entries are skipped');
  deleteGroup(g.id);
  assert.equal(listGroups().length, 0);
});
