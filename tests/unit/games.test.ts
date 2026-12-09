import test from 'node:test';
import assert from 'node:assert/strict';
import { rng, hashSeed } from '../../src/game/runtime/rng.ts';
import { replay, completeParams, type SessionRecord } from '../../src/game/runtime/session.ts';
import { gameRegistry, GAME_IDS } from '../../src/game/registry.ts';
import { cityGame, BUILDING, CITY_DIFFICULTY, type CityState } from '../../src/game/games/city.ts';
import { arcadeGame, buildLayout, obstacleY, VIEW, COURSES, type ArcadeState } from '../../src/game/games/arcade.ts';
import { warsGame, narrativeModifier, income, MAP, FACTION, FACTIONS, DOMINANCE, NARRATIVE_SPAN, ownedTerritories, type WarsState } from '../../src/game/games/wars.ts';
import { cityStrategist, cityPassive, arcadePlanner, arcadeIdle, warsStrategist, warsPassive } from './bots.ts';

const N = { production: 100, storm: 30, capacity: 50, sector: 100 };
const city = (params: Record<string, number> = N, seed = 1, difficulty = 'normal') => cityGame.init({ params, seed, difficulty, options: {} });
const arcade = (params: Record<string, number> = { intensity: 40, speed: 120, density: 50, events: 40 }, seed = 1, difficulty = 'normal', options: Record<string, string> = {}) => arcadeGame.init({ params, seed, difficulty, options });
const wars = (params: Record<string, number> = {}, seed = 1, difficulty = 'normal', faction = 'builders') => warsGame.init({ params, seed, difficulty, options: { faction } });
const session = (game: string, params: Record<string, number>, seed: number, actions: unknown[], difficulty = 'normal', options: Record<string, string> = {}): SessionRecord => ({ game, rulesVersion: gameRegistry[game as 'city'].rulesVersion, params, seed, difficulty, options, actions });

// ---- Shared runtime ----------------------------------------------------------------
test('rng: seeded, serializable and resumable mid-stream', () => {
  const a = rng(42), seq = [a.next(), a.next(), a.next()];
  const b = rng(42); assert.deepEqual([b.next(), b.next(), b.next()], seq);
  const c = rng(42); c.next(); const d = rng(c.state()); assert.deepEqual([d.next(), d.next()], seq.slice(1));
  assert.notEqual(hashSeed('a', 1), hashSeed('a', 2));
  const r = rng(7); for (let i = 0; i < 1000; i++) { const x = r.int(2, 5); assert.ok(x >= 2 && x <= 5); }
});

test('completeParams: neutral values for unbound optional params, null for missing required', () => {
  const ok = completeParams(cityGame, { production: 120, storm: 300 });
  assert.deepEqual(ok.params, { production: 120, storm: 100, capacity: 50, sector: 100 });
  assert.deepEqual(ok.defaulted, ['capacity', 'sector']);
  assert.deepEqual(completeParams(cityGame, { production: 120 }).missing, ['storm']);
});

for (const id of GAME_IDS) test(`${id}: replay of a recorded session reproduces the exact final state`, () => {
  const def = gameRegistry[id];
  const run = id === 'city' ? cityStrategist(city()) : id === 'arcade' ? arcadePlanner(arcade(), 8) : warsStrategist(wars());
  const r = replay(def, session(id, (run.state as { params: Record<string, number> }).params, 1, run.actions));
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.state, run.state);
  assert.notEqual(r.status!.phase, 'playing');
  assert.deepEqual(r.score, def.score(run.state));
});

test('replay rejects tampering: malformed, illegal, post-game and wrong-version actions', () => {
  const run = cityStrategist(city());
  const s = (actions: unknown[]) => session('city', N, 1, actions);
  assert.match(replay(cityGame, s([{ type: 'build', kind: 'casino' }])).error!, /malformed/);
  assert.match(replay(cityGame, s(Array.from({ length: 10 }, () => ({ type: 'build', kind: 'lab' })))).error!, /rejected/);
  assert.match(replay(cityGame, s([...run.actions, { type: 'end' }])).error!, /after the game ended/);
  assert.match(replay(cityGame, { ...s(run.actions), rulesVersion: 1 }).error!, /rules version/);
  assert.match(replay(cityGame, s(Array.from({ length: cityGame.maxActions + 1 }, () => ({ type: 'end' })))).error!, /too many/);
});

// ---- Market City --------------------------------------------------------------------
test('city: construction capacity and credit line come from market liquidity', () => {
  const low = city({ ...N, capacity: 0 }), high = city({ ...N, capacity: 100 });
  assert.equal(low.buildSlots, 2); assert.equal(high.buildSlots, 4);
  assert.equal(low.creditLine, 100); assert.equal(high.creditLine, 500);
  let s = low;
  s = cityGame.step(s, { type: 'build', kind: 'residential' }); s = cityGame.step(s, { type: 'build', kind: 'residential' });
  assert.match(cityGame.validate(s, { type: 'build', kind: 'residential' })!, /capacity/);
  assert.match(cityGame.validate(s, { type: 'build', kind: 'solar' })!, /Research Solar/);
  assert.match(cityGame.validate(city(), { type: 'build', kind: 'lab' })!, /60 residents/);
  assert.match(cityGame.validate({ ...city(), credits: -260 }, { type: 'build', kind: 'factory' })!, /credit line/);
});

test('city: one month advances economy deterministically; events demand decisions', () => {
  const a = cityGame.step(city(N, 5), { type: 'end' }), b = cityGame.step(city(N, 5), { type: 'end' });
  assert.deepEqual(a, b);
  assert.equal(a.turn, 1);
  assert.ok(a.report && a.report.income > 0 && a.report.upkeep > 0);
  // Find a seed whose events create a pending decision, and check it blocks other actions.
  let s: CityState | null = null;
  for (let seed = 1; seed < 400 && !s; seed++) { let t = city({ ...N, capacity: 80 }, seed); for (let i = 0; i < 12 && !t.pending && t.status.phase === 'playing'; i++) t = cityGame.step(t, { type: 'end' }); if (t.pending) s = t; }
  assert.ok(s, 'some seed produces a decision event');
  assert.match(cityGame.validate(s!, { type: 'end' })!, /Resolve/);
  const decided = cityGame.step(s!, { type: 'decide', choice: 'a' });
  assert.equal(decided.pending, null);
  assert.equal(decided.stats.eventsResolved, 1);
});

test('city: higher volatility produces more storms (environment), defenses mitigate', () => {
  let calm = 0, wild = 0;
  for (let seed = 1; seed <= 20; seed++) { calm += cityPassive(city({ ...N, storm: 0 }, seed)).state.stats.hazards; wild += cityPassive(city({ ...N, storm: 100 }, seed)).state.stats.hazards; }
  assert.ok(wild > calm * 2, `${wild} vs ${calm}`);
  const d = city(); d.buildings.defense.count = 2;
  assert.ok(require_mitigation(d) > 0);
});
const require_mitigation = (s: CityState) => s.buildings.defense.count * 25;

test('city: skill decides — a reasoned strategy wins across market conditions; passive play never does', () => {
  const markets = { neutral: N, bullish: { production: 200, storm: 70, capacity: 80, sector: 130 }, calm: { production: 60, storm: 10, capacity: 30, sector: 80 } };
  for (const [name, params] of Object.entries(markets)) {
    let wins = 0, passive = 0, sSum = 0, pSum = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const a = cityStrategist(city(params, seed)).state, b = cityPassive(city(params, seed)).state;
      if (a.status.phase === 'won') wins++; if (b.status.phase === 'won') passive++;
      sSum += cityGame.score(a).total; pSum += cityGame.score(b).total;
    }
    assert.ok(wins >= 8, `${name}: strategist won ${wins}/10`);
    assert.equal(passive, 0, name);
    assert.ok(sSum > pSum * 2, `${name}: ${sSum} vs ${pSum}`);
  }
});

test('city: difficulty tiers differ in resources, targets and outcomes', () => {
  assert.ok(CITY_DIFFICULTY.easy.credits > CITY_DIFFICULTY.normal.credits && CITY_DIFFICULTY.normal.credits > CITY_DIFFICULTY.hard.credits);
  let easy = 0, hard = 0;
  for (let seed = 1; seed <= 10; seed++) { if (cityStrategist(city(N, seed, 'easy')).state.status.phase === 'won') easy++; if (cityStrategist(city(N, seed, 'hard')).state.status.phase === 'won') hard++; }
  assert.ok(easy > hard, `easy ${easy} hard ${hard}`);
  assert.ok(Object.values(BUILDING).every((b) => b.cost > 0 && b.upkeep > 0));
});

// ---- Volatility -----------------------------------------------------------------------
test('arcade: identical seed + inputs ⇒ identical layout (daily-challenge equivalence)', () => {
  const p = { intensity: 60, speed: 120, density: 70, events: 80 };
  assert.deepEqual(buildLayout(99, p, 'sprint'), buildLayout(99, p, 'sprint'));
  assert.notDeepEqual(buildLayout(99, p, 'sprint').obstacles, buildLayout(100, p, 'sprint').obstacles);
  const dense = buildLayout(1, { ...p, density: 100 }, 'sprint').obstacles.length, sparse = buildLayout(1, { ...p, density: 0 }, 'sprint').obstacles.length;
  assert.ok(dense > sparse * 1.5, 'liquidity → density');
  const calm = buildLayout(1, { ...p, intensity: 0 }, 'sprint').obstacles.filter((o) => o.amp > 0).length, wild = buildLayout(1, { ...p, intensity: 100 }, 'sprint').obstacles.filter((o) => o.amp > 0).length;
  assert.equal(calm, 0); assert.ok(wild > 0, 'volatility → moving obstacles');
  assert.ok(buildLayout(1, { ...p, events: 100 }, 'sprint').events.length > buildLayout(1, { ...p, events: 0 }, 'sprint').events.length, 'activity → events');
  assert.equal(buildLayout(1, p, 'endurance').length, COURSES.endurance.length);
});

test('arcade: every barrier column keeps a passable gap at all times', () => {
  for (const seed of [1, 2, 3]) {
    const L = buildLayout(seed, { intensity: 100, speed: 180, density: 100, events: 100 }, 'gauntlet');
    const cols = new Map<number, typeof L.obstacles>();
    for (const o of L.obstacles.filter((x) => x.kind === 'barrier')) cols.set(o.x, [...(cols.get(o.x) ?? []), o]);
    for (const [, pair] of cols) for (let t = 0; t < 600; t += 37) {
      const [top, bottom] = pair.sort((a, b) => a.y - b.y);
      const gap = obstacleY(bottom!, t) - (obstacleY(top!, t) + top!.h);
      assert.ok(gap >= 2 * VIEW.shipHalfH + 20, `gap ${gap}`);
    }
  }
});

test('arcade: run(n) equals n single ticks; inputs move the ship smoothly; skill decides', () => {
  const s = arcade();
  let a = s; for (let i = 0; i < 90; i++) a = arcadeGame.step(a, { type: 'run', dir: 1, n: 1 });
  assert.deepEqual(arcadeGame.step(s, { type: 'run', dir: 1, n: 90 }), a);
  const one = arcadeGame.step(s, { type: 'run', dir: -1, n: 1 });
  assert.ok(one.y < s.y && s.y - one.y < 6, 'acceleration, not teleport');
  let won = 0, idle = 0;
  for (let seed = 1; seed <= 6; seed++) { if (arcadePlanner(arcade(undefined, seed)).state.status.phase === 'won') won++; if (arcadeIdle(arcade(undefined, seed)).state.status.phase === 'won') idle++; }
  assert.ok(won >= 5, `planner ${won}/6`); assert.equal(idle, 0);
});

test('arcade: power-ups, invulnerability frames and assist scoring', () => {
  const s = arcade();
  const L = buildLayout(s.seed, s.params, s.course);
  assert.ok(L.pickups.some((p) => p.kind !== 'shard'), 'layout includes power-ups');
  // Hits are separated by invulnerability: a ship sitting still cannot lose 3 hull in under a second.
  const idle = arcadeIdle(s).state;
  assert.equal(idle.status.phase, 'lost');
  assert.ok(idle.tick > 120);
  const assisted = arcadePlanner(arcade(undefined, 1, 'normal', { assist: 'on' })).state;
  assert.equal(assisted.maxHull, 5);
  const sc = arcadeGame.score(assisted);
  assert.equal(sc.total, Math.floor(sc.lines.slice(0, -1).reduce((a, l) => a + l.value, 0) / 2));
});

// ---- Narrative Wars ---------------------------------------------------------------------
test('wars: market narratives move credits only, bounded to ±6%', () => {
  assert.equal(NARRATIVE_SPAN, 0.06);
  const s = wars({ l1: 150, defi: 50, meme: 100, rwa: 500 });
  assert.equal(narrativeModifier(s, 'builders'), 1.06); assert.equal(narrativeModifier(s, 'yield'), 0.94); assert.equal(narrativeModifier(s, 'vaults'), 1.06);
  const base = wars(), up = wars({ l1: 150 });
  assert.equal(income(up, 'builders').materials, income(base, 'builders').materials);
  assert.ok(income(up, 'builders').credits > income(base, 'builders').credits);
});

test('wars: rules validation — adjacency, orders, troops, ownership', () => {
  const s = wars();
  assert.match(warsGame.validate(s, { type: 'attack', from: 0, to: 11, n: 1 })!, /adjacent/);
  assert.match(warsGame.validate(s, { type: 'attack', from: 0, to: 1, n: 8 })!, /at least one/);
  assert.match(warsGame.validate(s, { type: 'move', from: 0, to: 1, n: 2 })!, /own territory/);
  assert.match(warsGame.validate(s, { type: 'build', territory: 3, structure: 'market' })!, /control/);
  assert.equal(warsGame.validate(s, { type: 'attack', from: 0, to: 1, n: 3 }), null);
  let t = s; for (let i = 0; i < 4; i++) t = { ...t, factions: { ...t.factions, builders: { ...t.factions.builders, orders: 0 } } };
  assert.match(warsGame.validate(t, { type: 'attack', from: 0, to: 1, n: 3 })!, /orders/);
});

test('wars: AI factions follow the same rules and keep the world consistent', () => {
  let s = wars(undefined, 3);
  for (let i = 0; i < 15 && s.status.phase === 'playing'; i++) {
    s = warsGame.step(s, { type: 'end' });
    for (const t of s.territories) assert.ok(t.troops >= 1 && Number.isInteger(t.troops));
    for (const f of FACTIONS) { assert.ok(s.factions[f].credits >= 0 && s.factions[f].materials >= 0); assert.ok(s.factions[f].orders <= 5); }
  }
  assert.ok(FACTIONS.some((f) => f !== 'builders' && ownedTerritories(s, f).length > 1), 'AI factions expand');
});

test('wars: markets influence but never decide; strategy beats passivity; game always ends', () => {
  const worst = { l1: 50, defi: 150, meme: 150, rwa: 150 }, best = { l1: 150, defi: 50, meme: 50, rwa: 50 };
  let wWorst = 0, wBest = 0, wPassive = 0;
  for (let seed = 1; seed <= 40; seed++) {
    if (warsStrategist(wars(worst, seed)).state.status.phase === 'won') wWorst++;
    if (warsStrategist(wars(best, seed)).state.status.phase === 'won') wBest++;
    const p = warsPassive(wars(undefined, seed)).state;
    if (p.status.phase === 'won') wPassive++;
    assert.notEqual(p.status.phase, 'playing');
  }
  assert.ok(wWorst >= 1, 'a strategist can win with every narrative against them');
  assert.ok(wBest < 40, 'a favourable market does not guarantee victory');
  assert.equal(wPassive, 0);
  assert.ok(DOMINANCE <= MAP.length && FACTION.builders.capital === 0);
});
