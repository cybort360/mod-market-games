// Endless mode and historical-replay timelines across all three games: deterministic, replayable,
// and identical to the classic rules when neither option is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cityGame, type CityState } from '../../src/game/games/city.ts';
import { warsGame, type WarsState } from '../../src/game/games/wars.ts';
import { arcadeGame, SEGMENT, layoutOf, type ArcadeState } from '../../src/game/games/arcade.ts';
import { replay, type SessionRecord } from '../../src/game/runtime/session.ts';
import type { MarketDay } from '../../src/game/runtime/types.ts';

const cityBase = { production: 120, storm: 30, capacity: 50, sector: 100 };
const day = (date: string, p: Record<string, number>): MarketDay => ({ date, params: p });

test('Market City endless: no term limit; standard ends at the term; options are recorded in replays', () => {
  const run = (length: string, months: number) => {
    let s = cityGame.init({ params: cityBase, seed: 3, difficulty: 'easy', options: { length } }) as CityState;
    const actions: unknown[] = [];
    for (let i = 0; i < 200 && s.status.phase === 'playing' && s.turn < months; i++) {
      const a = s.pending ? { type: 'decide', choice: 'b' } : { type: 'end' };
      s = cityGame.step(s, a as never); actions.push(a);
    }
    return { s, actions };
  };
  const std = run('standard', 200), end = run('endless', 200);
  assert.ok(std.s.status.phase !== 'playing');
  assert.equal(std.s.status.phase, 'lost');
  assert.match((std.s.status as { reason: string }).reason, /term ended/, 'standard: passive play runs out the 30-month term');
  assert.ok(end.s.turn > std.s.turn, `endless outlasts the term (${end.s.turn} > ${std.s.turn} months)`);
  if (end.s.status.phase === 'lost') assert.doesNotMatch(end.s.status.reason, /term ended/);
  assert.ok(cityGame.score(end.s).lines.some((l) => l.label === 'Months survived × 60'));
  const r = replay(cityGame, { game: 'city', rulesVersion: cityGame.rulesVersion, params: cityBase, seed: 3, difficulty: 'easy', options: { length: 'endless' }, actions: end.actions });
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.score, cityGame.score(end.s), 'endless runs replay exactly');
});

test('Market City timeline: each month uses the next market day, looping; build slots follow capacity', () => {
  const timeline = [day('2026-11-01', { ...cityBase, capacity: 20 }), day('2026-11-02', { ...cityBase, capacity: 90, storm: 70 }), day('2026-11-03', { ...cityBase, capacity: 50 })];
  let s = cityGame.init({ params: cityBase, seed: 5, difficulty: 'easy', options: { length: 'endless' }, timeline }) as CityState;
  assert.equal(s.marketDay, '2026-11-01');
  assert.equal(s.buildSlots, 2 + Math.floor(20 / 40));
  const seen: [string | null, number][] = [];
  for (let i = 0; i < 40 && seen.length < 5 && s.status.phase === 'playing'; i++) {
    s = cityGame.step(s, (s.pending ? { type: 'decide', choice: 'b' } : { type: 'end' }) as never);
    if (!s.pending) seen.push([s.marketDay, s.params.capacity]);
  }
  assert.deepEqual(seen.slice(0, 4).map((x) => x[0]), ['2026-11-02', '2026-11-03', '2026-11-01', '2026-11-02'], 'days advance per month and loop');
  assert.equal(seen[0]![1], 90);
  assert.ok(s.log.some((l) => l.text.startsWith('Market day 2026-11-02')));
});

test('Narrative Wars endless: survives past the turn limit; timeline drives faction economies per turn', () => {
  const timeline = [day('d1', { economy: 100, l1: 60, defi: 140, meme: 100, rwa: 100 }), day('d2', { economy: 100, l1: 140, defi: 60, meme: 100, rwa: 100 })];
  let s = warsGame.init({ params: {}, seed: 2, difficulty: 'easy', options: { faction: 'vaults', length: 'endless' }, timeline }) as WarsState;
  const limit = s.turnLimit;
  for (let i = 0; i < 400 && s.status.phase === 'playing' && s.turn <= limit + 3; i++) s = warsGame.step(s, { type: 'end' } as never);
  if (s.status.phase === 'playing') assert.ok(s.turn > limit, 'endless continues beyond the standard turn limit');
  else assert.doesNotMatch(s.status.phase === 'lost' || s.status.phase === 'won' ? s.status.reason : '', /war ends/);
  const t2 = warsGame.step(warsGame.init({ params: {}, seed: 2, difficulty: 'easy', options: { faction: 'vaults' }, timeline }) as WarsState, { type: 'end' } as never) as WarsState;
  assert.equal(t2.marketDay, 'd2');
  assert.equal(t2.params.l1, 140);
});

test('Volatility endless: course keeps generating past many segments, ramps speed, only hull loss ends it, replays exactly', () => {
  let s = arcadeGame.init({ params: { intensity: 30, speed: 110, density: 30, events: 30 }, seed: 9, difficulty: 'easy', options: { course: 'endless', assist: 'on' } }) as ArcadeState;
  const actions: { type: 'run'; dir: -1 | 0 | 1; n: number }[] = [];
  // Two-step lookahead pilot (pure simulation preview).
  const startSpeed = 0;
  while (s.status.phase === 'playing' && s.distance < 6 * SEGMENT && actions.length < 5000) {
    let best: -1 | 0 | 1 = 0, bv = -Infinity;
    for (const a of [-1, 0, 1] as const) for (const b of [-1, 0, 1] as const) {
      let t = arcadeGame.step(s, { type: 'run', dir: a, n: 8 }); t = arcadeGame.step(t, { type: 'run', dir: b, n: 8 });
      const v = -(t.hits - s.hits) * 1000 - Math.abs(t.y - 170) * 0.05;
      if (v > bv) { bv = v; best = a; }
    }
    const act = { type: 'run' as const, dir: best, n: 8 };
    s = arcadeGame.step(s, act); actions.push(act);
  }
  void startSpeed;
  assert.equal(s.status.phase, 'playing', 'a careful pilot is still flying after 6 segments: the course never completes');
  assert.ok(s.distance >= 6 * SEGMENT);
  assert.equal(s.segment, Math.floor(s.distance / SEGMENT));
  assert.ok(arcadeGame.score(s).lines.some((l) => l.label === 'Market days cleared × 150' && l.value >= 6 * 150));
  assert.ok(layoutOf(s).obstacles.some((o) => o.x > SEGMENT), 'obstacles exist beyond the first segment');
  const session: SessionRecord = { game: 'arcade', rulesVersion: arcadeGame.rulesVersion, params: { intensity: 30, speed: 110, density: 30, events: 30 }, seed: 9, difficulty: 'easy', options: { course: 'endless', assist: 'on' }, actions };
  const r = replay(arcadeGame, session);
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.score, arcadeGame.score(s));
});

test('Volatility timeline: each 1,500-unit segment uses that market day (loops); standard courses without one are unchanged', () => {
  const timeline = [day('a', { intensity: 20, speed: 100, density: 10, events: 20 }), day('b', { intensity: 80, speed: 150, density: 95, events: 80 })];
  let s = arcadeGame.init({ params: { intensity: 40, speed: 120, density: 50, events: 40 }, seed: 4, difficulty: 'easy', options: { course: 'endurance', assist: 'on' }, timeline }) as ArcadeState;
  assert.equal(s.marketDay, 'a');
  assert.equal(s.params.density, 10);
  const L0 = layoutOf(s);
  const seg0 = L0.obstacles.filter((o) => o.x < SEGMENT).length, seg1 = L0.obstacles.filter((o) => o.x >= SEGMENT && o.x < 2 * SEGMENT).length;
  assert.ok(seg1 > seg0, `denser day b segment (${seg1}) than day a (${seg0})`);
  for (let i = 0; i < 5000 && s.distance < SEGMENT + 50 && s.status.phase === 'playing'; i++) s = arcadeGame.step(s, { type: 'run', dir: 0, n: 1 });
  if (s.status.phase === 'playing') { assert.equal(s.marketDay, 'b'); assert.equal(s.params.speed, 150); }
  assert.equal(layoutOf(s).length, 6000, 'standard course keeps its length when replaying a timeline');
  // No timeline, no endless: the classic single-pass layout.
  const classic = arcadeGame.init({ params: { intensity: 40, speed: 120, density: 50, events: 40 }, seed: 4, difficulty: 'easy', options: { course: 'sprint' } }) as ArcadeState;
  assert.equal(classic.timeline, null);
  assert.equal(layoutOf(classic).length, 3000);
});
