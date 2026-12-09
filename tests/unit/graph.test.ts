import test from 'node:test';
import assert from 'node:assert/strict';
import { compileGraph, type CompiledMod } from '../../src/game/graph/compile.ts';
import { NODE_DEFS, GRAPH_LIMITS } from '../../src/game/graph/catalog.ts';
import type { Graph } from '../../src/game/graph/model.ts';
import { cityGame, CITY_HOOKS, type CityState } from '../../src/game/games/city.ts';
import { arcadeGame, ARCADE_HOOKS, type ArcadeState } from '../../src/game/games/arcade.ts';
import { warsGame, WARS_HOOKS, income } from '../../src/game/games/wars.ts';
import { replay } from '../../src/game/runtime/session.ts';
import { checkSpec, validateSpec, validCover } from '../../src/spec/schema.ts';
import { compileSpecMod } from '../../src/spec/mod.ts';
import { templates } from '../../src/spec/templates.ts';
import { createMarketEngine } from '../../src/market/engine.ts';
import { createRecorder } from '../../src/market/ingestion/recorder.ts';
import { BUILTIN_IDS } from '../../src/market/sdk/builtins.ts';

const VOL = 'mo.solana.realized-vol-30d';
const ctx = (hooks = CITY_HOOKS, extra: Partial<Parameters<typeof compileGraph>[2]> = {}) => ({ game: 'city', hooks, variables: [], objectives: [], marketObjects: [...BUILTIN_IDS], ...extra });
const node = (id: string, type: string, params: Record<string, number | string> = {}, x = 0) => ({ id, type, params, position: { x, y: 0 } });
const edge = (id: string, from: string, fp: string, to: string, tp: string) => ({ id, from: { node: from, port: fp }, to: { node: to, port: tp } });
const compile = (g: Graph, c = ctx()) => compileGraph(g, { objectiveMode: 'extend' }, c);
const mustCompile = (g: Graph, c = ctx(), scene = { objectiveMode: 'extend' as 'extend' | 'replace' }): CompiledMod => { const r = compileGraph(g, scene, c); if (!r.ok) assert.fail(JSON.stringify(r.issues)); return r.mod; };

/** The acceptance rule: when SOL volatility is above a threshold, increase storm intensity and reduce factory efficiency. */
const stormRule: Graph = {
  nodes: [node('vol', 'market', { object: VOL }), node('hi', 'threshold', { above: 60 }), node('storm', 'environment', { target: 'stormIntensity', amount: 50 }), node('eff', 'environment', { target: 'factoryEfficiency', amount: -40 }), node('note', 'notify', { text: 'Volatility storm front!', mode: 'rise' })],
  edges: [edge('e1', 'vol', 'value', 'hi', 'in'), edge('e2', 'hi', 'above', 'storm', 'when'), edge('e3', 'hi', 'above', 'eff', 'when'), edge('e4', 'hi', 'above', 'note', 'when')],
};

test('catalogue covers every required node category with typed ports', () => {
  const by = (c: string) => NODE_DEFS.filter((d) => d.category === c).map((d) => d.type);
  assert.deepEqual(by('input'), ['market', 'marketChange', 'gameValue', 'variable', 'playerAction', 'timer', 'constant']);
  for (const t of ['normalize', 'clamp', 'invert', 'average', 'weighted', 'math', 'compare']) assert.ok(by('transform').includes(t));
  for (const t of ['and', 'or', 'not', 'threshold', 'branch', 'trigger']) assert.ok(by('logic').includes(t));
  for (const t of ['difficulty', 'speed', 'resource', 'spawn', 'environment', 'setVariable', 'objective']) assert.ok(by('action').includes(t));
  for (const t of ['indicator', 'counter', 'notify', 'event']) assert.ok(by('output').includes(t));
  for (const d of NODE_DEFS) for (const p of [...d.inputs, ...d.outputs]) assert.ok(p.type === 'number' || p.type === 'boolean');
});

test('compile: rejects unknown nodes, type mismatches, duplicate inputs, missing inputs, bad params, unsupported effects', () => {
  const bad = compile({ nodes: [node('a', 'eval'), node('m', 'market', { object: VOL }), node('n', 'not'), node('t', 'threshold', { above: 'x' as unknown as number }), node('s', 'speed', {}), node('z', 'market', { object: 'nope' }), node('c', 'constant', { value: 1, extra: 2 })], edges: [edge('e1', 'm', 'value', 'n', 'a'), edge('e2', 'm', 'value', 't', 'in'), edge('e3', 'c', 'value', 't', 'in')] });
  assert.equal(bad.ok, false);
  const msgs = (bad as { issues: { message: string }[] }).issues.map((i) => i.message).join('\n');
  assert.match(msgs, /Unknown node type "eval"/);
  assert.match(msgs, /Cannot connect number output to boolean input/);
  assert.match(msgs, /already has a connection/);
  assert.match(msgs, /Threshold: Threshold must be a number/);
  assert.match(msgs, /Modify movement speed is not supported by this game/);
  assert.match(msgs, /choose a valid market object/);
  assert.match(msgs, /unknown parameter extra/);
  assert.match(msgs, /NOT: connect the “A” input/);
});

test('compile: detects cycles, enforces size limits, orders execution topologically', () => {
  const cyc = compile({ nodes: [node('a', 'and'), node('b', 'not'), node('c', 'not')], edges: [edge('e1', 'a', 'out', 'b', 'a'), edge('e2', 'b', 'out', 'c', 'a'), edge('e3', 'c', 'out', 'a', 'a'), edge('e4', 'c', 'out', 'a', 'b')] });
  assert.equal(cyc.ok, false);
  assert.match((cyc as { issues: { message: string }[] }).issues[0]!.message, /Cycle detected between nodes: a, b, c/);
  const many = compile({ nodes: Array.from({ length: GRAPH_LIMITS.nodes + 1 }, (_, i) => node(`n${i}`, 'constant', { value: i })), edges: [] });
  assert.match((many as { issues: { message: string }[] }).issues[0]!.message, /more than 64 nodes/);
  const mod = mustCompile(stormRule);
  assert.deepEqual(mod.order.map((n) => n.id).slice(0, 2), ['vol', 'hi']);
  assert.deepEqual(mod.marketInputs, [VOL]);
});

const cityWith = (mod: CompiledMod | undefined, vol: number, seed = 1) => cityGame.init({ params: { production: 100, storm: 30, capacity: 50, sector: 100, [`m:${VOL}`]: vol }, seed, difficulty: 'normal', options: {}, ...(mod ? { mod } : {}) });
const months = (s: CityState, n: number) => { for (let i = 0; i < n && s.status.phase === 'playing'; i++) s = cityGame.step(s.pending ? s : s, s.pending ? { type: 'decide', choice: 'b' } : { type: 'end' }); return s; };

test('acceptance rule changes real gameplay: high volatility ⇒ more storms and less factory output', () => {
  const mod = mustCompile(stormRule);
  let calmStorms = 0, wildStorms = 0, calmGoods = 0, wildGoods = 0;
  for (let seed = 1; seed <= 15; seed++) {
    const calm = months(cityWith(mod, 30, seed), 10), wild = months(cityWith(mod, 90, seed), 10);
    calmStorms += calm.stats.hazards; wildStorms += wild.stats.hazards;
    calmGoods += calm.stats.goodsProduced; wildGoods += wild.stats.goodsProduced;
  }
  assert.ok(wildStorms > calmStorms * 1.5, `storms ${wildStorms} vs ${calmStorms}`);
  assert.ok(wildGoods < calmGoods * 0.8, `goods ${wildGoods} vs ${calmGoods}`);
  const s = months(cityWith(mod, 90), 3);
  assert.equal(s.mod.lastValues['hi.above'], true);
  assert.deepEqual(s.mod.timeline[0]!.fired.sort(), ['eff', 'note', 'storm']);
  assert.ok(s.log.filter((l) => l.text === 'Volatility storm front!').length === 1, 'rise-mode notification fires once');
  // Without the rule, the same seeds play exactly as before.
  assert.deepEqual(months(cityWith(undefined, 90), 5).stats, months(cityGame.init({ params: { production: 100, storm: 30, capacity: 50, sector: 100 }, seed: 1, difficulty: 'normal', options: {} }), 5).stats);
});

test('custom variables, resources and replace-mode objectives drive victory', () => {
  const variables = [{ id: 'rep', label: 'Reputation', kind: 'resource' as const, initial: 0, min: 0, max: 100, perStep: 0, display: 'counter' as const }];
  const objectives = [{ id: 'famous', label: 'Reach {target} reputation', kind: 'victory' as const, source: { type: 'variable' as const, id: 'rep' }, comparator: 'gte' as const, target: 20 }];
  const g: Graph = { nodes: [node('h', 'gameValue', { signal: 'happiness' }), node('ok', 'compare', { op: 'gte', value: 40 }), node('gain', 'resource', { target: 'var:rep', amount: 5, mode: 'every' }), node('up', 'objective', { objective: 'famous', op: 'add', value: 5, mode: 'rise' })], edges: [edge('e1', 'h', 'value', 'ok', 'a'), edge('e2', 'ok', 'out', 'gain', 'when'), edge('e3', 'ok', 'out', 'up', 'when')] };
  const mod = mustCompile(g, ctx(CITY_HOOKS, { variables, objectives }), { objectiveMode: 'replace' });
  const s = months(cityWith(mod, 50), 12);
  assert.equal(s.status.phase, 'won');
  assert.match((s.status as { reason: string }).reason, /Reach 25 reputation/);
  assert.equal(s.mod.vars.rep, 25);
  assert.ok(cityGame.objectives(s).some((o) => o.id === 'custom:famous' && o.done));
  assert.ok(!cityGame.objectives(s).some((o) => o.id === 'population'), 'replace mode hides built-in victory objectives');
});

test('Volatility: timer-driven spawns and speed modifiers act on the simulation; replay stays exact', () => {
  const g: Graph = { nodes: [node('t', 'timer', { every: 2 }), node('sp', 'spawn', { count: 3, mode: 'every' }), node('fast', 'speed', { percent: 50 })], edges: [edge('e1', 't', 'tick', 'sp', 'when')] };
  const mod = mustCompile(g, ctx(ARCADE_HOOKS, { game: 'arcade' }));
  const init = (m?: CompiledMod) => arcadeGame.init({ params: { intensity: 40, speed: 120, density: 50, events: 40 }, seed: 3, difficulty: 'normal', options: {}, ...(m ? { mod: m } : {}) });
  const a = arcadeGame.step(init(mod), { type: 'run', dir: 0, n: 130 }) as ArcadeState;
  const b = arcadeGame.step(init(), { type: 'run', dir: 0, n: 130 }) as ArcadeState;
  assert.ok(a.spawned.length >= 6, `spawned ${a.spawned.length}`);
  assert.ok(a.distance > b.distance * 1.3, 'speed modifier applies');
  const actions: { type: 'run'; dir: -1 | 0 | 1; n: number }[] = [];
  let live = init(mod);
  for (const [dir, n] of [[1, 40], [-1, 60], [0, 30], [1, 50]] as const) { if (live.status.phase !== 'playing') break; live = arcadeGame.step(live, { type: 'run', dir, n }); actions.push({ type: 'run', dir, n }); }
  const r = replay(arcadeGame, { game: 'arcade', rulesVersion: arcadeGame.rulesVersion, params: { intensity: 40, speed: 120, density: 50, events: 40 }, seed: 3, difficulty: 'normal', options: {}, actions, mod });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.state, live);
});

test('Narrative Wars: resource generation and difficulty modifiers through the graph', () => {
  const g: Graph = { nodes: [node('gain', 'resource', { target: 'credits', amount: 25, mode: 'every' }), node('hard', 'difficulty', { percent: 50 })], edges: [] };
  const mod = mustCompile(g, ctx(WARS_HOOKS, { game: 'wars' }));
  const run = (m?: CompiledMod) => { let s = warsGame.init({ params: {}, seed: 2, difficulty: 'normal', options: {}, ...(m ? { mod: m } : {}) }); for (let i = 0; i < 3; i++) s = warsGame.step(s, { type: 'end' }); return s; };
  assert.ok(run(mod).factions.builders.credits > run().factions.builders.credits + 60);
  const s = run(mod);
  assert.equal(s.mods.difficulty, 50);
  const fresh = warsGame.init({ params: {}, seed: 2, difficulty: 'normal', options: {}, mod });
  assert.ok(income({ ...fresh, mods: s.mods }, 'yield').credits > income(fresh, 'yield').credits, 'difficulty raises rival income');
});

test('spec v4: graph errors surface with paths; covers are checked by magic bytes; custom Market Objects', () => {
  const spec = { ...templates[0]!, graph: { nodes: [node('a', 'not')], edges: [] } };
  const r = checkSpec(spec);
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.issues.some((i) => i.path === 'graph.nodes.a' && /connect/.test(i.message)));
  const png = 'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0));
  assert.equal(validCover(png), true);
  assert.equal(validCover('data:image/png;base64,' + btoa('<svg onload=alert(1)>')), false);
  assert.equal(validCover('data:image/svg+xml;base64,AAAA'), false);
  assert.equal(validCover('javascript:alert(1)'), false);
  const custom = { ...builtinLike('my.sol-change'), name: 'My SOL change' };
  const ok = validateSpec({ ...templates[0]!, objects: [custom], rules: [templates[0]!.rules[0], { target: 'storm', object: 'my.sol-change', low: 0, high: 100 }], graph: stormRule, appearance: { accent: '#ff8800', cover: png, tagline: 'Storms ahead' } });
  assert.equal(ok.schemaVersion, 4);
  assert.equal(compileSpecMod(ok)!.marketInputs[0], VOL);
  assert.equal(checkSpec({ ...templates[0]!, objects: [{ ...custom, id: VOL }] }).ok, false, 'custom ids may not shadow built-ins');
});

function builtinLike(id: string) {
  return { schemaVersion: 1, id, name: 'x', description: '', provider: 'coingecko', asset: { id: 'solana', kind: 'coin' }, metric: { label: '24h change', unit: '%' }, window: '24h', refreshSeconds: 60, methodology: 'SOL 24h change for tests.', transform: { op: 'metric', source: { dataset: 'coin', assetId: 'solana' }, metric: 'change_24h' }, input: { min: -20, max: 20 }, output: { low: 0, high: 100 }, stalenessSeconds: 900, policy: { onMissing: 'reject', onStale: 'flag', onProviderFailure: 'reject', maxLastGoodSeconds: 0 } };
}

test('engine resolves Market Objects read by the graph (including custom objects) as session inputs', async () => {
  const engine = createMarketEngine({ source: null, recorder: createRecorder({ now: Date.now }) });
  const g: Graph = { nodes: [node('m', 'market', { object: 'my.sol-change' }), node('i', 'indicator', { label: 'SOL', min: 0, max: 100 })], edges: [edge('e1', 'm', 'value', 'i', 'value')] };
  const spec = validateSpec({ ...templates[0]!, objects: [builtinLike('my.sol-change')], graph: g });
  const r = await engine.resolveSpec(spec, { mode: 'sandbox', scenario: 'storm', seed: 1 });
  assert.equal(typeof r.params['m:my.sol-change'], 'number');
  assert.ok(r.bindings.some((b) => b.target === 'm:my.sol-change' && b.reading.status === 'ok'));
});
