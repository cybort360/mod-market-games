import { hashSeed, rng } from '../runtime/rng.ts';
import { dayForPeriod, paramsForPeriod, type GameDefinition, type GameStatus, type MarketDay, type Objective, type ScoreSummary } from '../runtime/types.ts';
import type { GameHooks } from '../graph/catalog.ts';
import type { CompiledMod } from '../graph/compile.ts';
import { combineStatus, countAction, customObjectives, evaluateMod, initModState, type ModState, type Modifiers } from '../graph/runtime.ts';

/** Rules graphs evaluate every 30 ticks (half a second of game time). */
export const GRAPH_EVERY_TICKS = 30;
export const ARCADE_HOOKS: GameHooks = {
  stepLabel: 'half-second',
  signals: [{ id: 'distance', label: 'Distance' }, { id: 'progress', label: 'Progress %' }, { id: 'hull', label: 'Hull' }, { id: 'hits', label: 'Hits taken' }, { id: 'shards', label: 'Shards' }, { id: 'speed', label: 'Current speed' }, { id: 'seconds', label: 'Seconds elapsed' }],
  actions: [{ id: 'steer', label: 'Steering (ticks held)' }, { id: 'steerUp', label: 'Steer up' }, { id: 'steerDown', label: 'Steer down' }],
  resources: [{ id: 'shards', label: 'Data shards' }, { id: 'hull', label: 'Hull' }],
  environment: [{ id: 'drift', label: 'Vertical drift (units/s, + down)', unit: 'units/s' }],
  events: [{ id: 'gust', label: 'Gust' }, { id: 'surge', label: 'Debris surge' }, { id: 'shower', label: 'Shard shower' }, { id: 'shield', label: 'Grant shield' }, { id: 'slow', label: 'Slow time' }],
  effects: ['difficulty', 'speed', 'resource', 'spawn', 'environment', 'setVariable', 'objective', 'indicator', 'counter', 'notify', 'event'],
};

// VOLATILITY (rules v2). Fixed-timestep (60 Hz) arcade simulation. The course layout is generated
// once from (seed, market parameters, course, difficulty); every player in a challenge gets the
// identical layout. Inputs are per-tick steering directions, so a run can be replayed exactly.

export const TICK_HZ = 60;
const DT = 1 / TICK_HZ;
export const VIEW = { width: 620, height: 330, shipX: 90, shipHalfW: 20, shipHalfH: 13, top: 22, bottom: 318 } as const;
export const COURSES = {
  sprint: { label: 'Sprint', length: 3000, intensity: 1, description: 'A short, fast run.' },
  endurance: { label: 'Endurance', length: 6000, intensity: 1, description: 'Twice as long, with a steeper speed ramp.' },
  gauntlet: { label: 'Gauntlet', length: 4000, intensity: 1.35, description: 'Denser, more volatile debris.' },
  endless: { label: 'Endless', length: 1500, intensity: 1, description: 'Never ends: the course keeps generating and speeds up. Each 1,500 units is one market day in a historical replay.' },
} as const;
/** Course length of one market day (segmented courses: endless runs and historical replays). */
export const SEGMENT = 1500;
export type CourseId = keyof typeof COURSES;
const DIFF = { easy: { hull: 4, speed: 0.85 }, normal: { hull: 3, speed: 1 }, hard: { hull: 2, speed: 1.15 } } as const;

export type ObstacleKind = 'debris' | 'drifter' | 'barrier';
export interface Obstacle { id: number; x: number; y: number; w: number; h: number; kind: ObstacleKind; amp: number; freq: number; phase: number }
export type PickupKind = 'shard' | 'shield' | 'slow' | 'repair';
export interface Pickup { id: number; x: number; y: number; kind: PickupKind }
export type EventKind = 'gust' | 'surge' | 'shower';
export interface CourseEvent { x: number; kind: EventKind; dir: -1 | 1 }
export interface Layout { length: number; obstacles: Obstacle[]; pickups: Pickup[]; events: CourseEvent[] }

export interface ArcadeParams { intensity: number; speed: number; density: number; events: number; [market: `m:${string}`]: number }
export interface ArcadeState {
  game: 'arcade';
  layoutKey: string;
  seed: number;
  params: ArcadeParams;
  difficulty: keyof typeof DIFF;
  course: CourseId;
  assist: boolean;
  tick: number;
  y: number;
  vy: number;
  distance: number;
  hull: number;
  maxHull: number;
  hits: number;
  invuln: number;
  shield: boolean;
  slowTicks: number;
  gust: { ticks: number; force: number };
  shards: number;
  collected: number[];
  struck: number[];
  eventIdx: number;
  cursor: number;
  lastEvent: string | null;
  /** Rules-graph state: compiled rules, mod state, active modifiers, RNG for spawns, spawned objects. */
  rules: CompiledMod | null;
  mod: ModState;
  mods: Modifiers;
  rng: number;
  spawned: Obstacle[];
  spawnedPickups: Pickup[];
  length: number;
  /** Segmented course (endless or historical replay): built one market day at a time. */
  endless: boolean;
  timeline: MarketDay[] | null;
  timelineKey: number;
  baseParams: ArcadeParams;
  segment: number;
  marketDay: string | null;
  status: GameStatus;
}
export type ArcadeAction = { type: 'run'; dir: -1 | 0 | 1; n: number };

const layouts = new Map<string, Layout>();

/** Deterministic course. Market parameters shape it; a guaranteed vertical gap keeps every column passable. */
export function buildLayout(seed: number, p: ArcadeParams, course: CourseId, lengthOverride?: number): Layout {
  const key = `${seed}:${p.intensity}:${p.density}:${p.events}:${course}${lengthOverride ? `:${lengthOverride}` : ''}`;
  const hit = layouts.get(key);
  if (hit) return hit;
  const r = rng(hashSeed('arcade-layout', key));
  const c = { ...COURSES[course], length: lengthOverride ?? COURSES[course].length };
  const intensity = Math.min(100, p.intensity * c.intensity);
  const step = Math.max(70, 175 - p.density * 1.05);
  const obstacles: Obstacle[] = [], pickups: Pickup[] = [], events: CourseEvent[] = [];
  const eventEvery = 1000 / (0.5 + (p.events / 100) * 2.5);
  for (let x = 420; x < c.length + 200; x += eventEvery * (0.75 + r.next() * 0.5)) {
    events.push({ x: Math.round(x), kind: r.pick(['gust', 'surge', 'shower'] as const), dir: r.chance(0.5) ? 1 : -1 });
  }
  const inSurge = (x: number) => events.some((e) => e.kind === 'surge' && x >= e.x && x < e.x + 300);
  let id = 0;
  for (let x = 360; x < c.length; x += step * (0.85 + r.next() * 0.3) * (inSurge(x) ? 0.7 : 1)) {
    const moving = r.chance((intensity / 100) * 0.7);
    if (r.chance(0.3)) {
      // Barrier pair with a guaranteed gap the ship can fly through.
      const gap = Math.max(110, 135 - intensity * 0.25);
      const amp = moving ? Math.min(35, 8 + intensity * 0.27) : 0;
      const center = VIEW.top + gap / 2 + amp + r.next() * (VIEW.bottom - VIEW.top - gap - 2 * amp);
      const freq = 0.6 + r.next() * 0.8, phase = r.next() * Math.PI * 2;
      obstacles.push({ id: id++, x, y: VIEW.top, w: 26, h: center - gap / 2 - VIEW.top, kind: 'barrier', amp, freq, phase });
      obstacles.push({ id: id++, x, y: center + gap / 2, w: 26, h: VIEW.bottom - (center + gap / 2), kind: 'barrier', amp, freq, phase });
    } else {
      const h = 30 + r.next() * 30;
      const amp = moving ? 15 + intensity * 0.6 : 0;
      const y = VIEW.top + amp + r.next() * Math.max(1, VIEW.bottom - VIEW.top - h - 2 * amp);
      obstacles.push({ id: id++, x, y, w: 34, h, kind: moving ? 'drifter' : 'debris', amp, freq: 0.5 + r.next(), phase: r.next() * Math.PI * 2 });
    }
    if (r.chance(0.35)) {
      const shower = events.some((e) => e.kind === 'shower' && x >= e.x && x < e.x + 300);
      const kind: PickupKind = shower ? 'shard' : r.chance(0.78) ? 'shard' : r.pick(['shield', 'slow', 'repair'] as const);
      pickups.push({ id: pickups.length, x: x + step / 2, y: VIEW.top + 20 + r.next() * (VIEW.bottom - VIEW.top - 40), kind });
    }
  }
  const layout = { length: c.length, obstacles, pickups, events };
  if (layouts.size > 64) layouts.delete(layouts.keys().next().value!);
  layouts.set(key, layout);
  return layout;
}

const segmentCache = new Map<string, Layout>();
const segmentedCache = new Map<string, Layout>();
const arcadeParams = (p: Readonly<Record<string, number>>): ArcadeParams => ({ intensity: p.intensity ?? 40, speed: p.speed ?? 120, density: p.density ?? 50, events: p.events ?? 40, ...Object.fromEntries(Object.entries(p).filter(([k]) => k.startsWith('m:'))) });
const segmented = (s: Pick<ArcadeState, 'endless' | 'timeline'>) => s.endless || !!s.timeline;
export const segmentParams = (s: Pick<ArcadeState, 'baseParams' | 'timeline'>, k: number): ArcadeParams => arcadeParams(paramsForPeriod(s.baseParams as unknown as Readonly<Record<string, number>>, s.timeline ?? undefined, k));

/** One market-day segment, positioned at k × SEGMENT, with ids offset so they never collide. */
function segmentLayout(s: ArcadeState, k: number): Layout {
  const key = `${s.seed}:${s.course}:${s.timelineKey}:${k}`;
  const hit = segmentCache.get(key);
  if (hit) return hit;
  const p = segmentParams(s, k);
  const base = buildLayout(hashSeed('arcade-segment', s.seed, k), p, s.course === 'endless' ? 'sprint' : s.course, SEGMENT);
  const dx = k * SEGMENT, di = k * 100_000;
  const L: Layout = {
    length: SEGMENT,
    obstacles: base.obstacles.map((o) => ({ ...o, id: o.id + di, x: o.x + dx })),
    pickups: base.pickups.map((q) => ({ ...q, id: q.id + di, x: q.x + dx })),
    events: base.events.filter((e) => e.x < SEGMENT).map((e) => ({ ...e, x: e.x + dx })),
  };
  if (segmentCache.size > 2048) segmentCache.delete(segmentCache.keys().next().value!);
  segmentCache.set(key, L);
  return L;
}

/** Layout seen by the simulation: the classic single course, or segments 0..K generated ahead of the ship. */
export function layoutOf(s: ArcadeState): Layout {
  if (!segmented(s)) return buildLayout(s.seed, s.params, s.course, s.length !== COURSES[s.course].length ? s.length : undefined);
  const total = s.endless ? Infinity : s.length;
  const lastSeg = Math.max(0, Math.ceil(total / SEGMENT) - 1);
  const K = Math.min(lastSeg, Math.floor((s.distance + VIEW.width + 600) / SEGMENT) + 1);
  const key = `${s.seed}:${s.course}:${s.timelineKey}:${s.endless}:${s.length}:${K}`;
  const hit = segmentedCache.get(key);
  if (hit) return hit;
  const parts = Array.from({ length: K + 1 }, (_, k) => segmentLayout(s, k));
  const L: Layout = { length: s.endless ? (K + 1) * SEGMENT : s.length, obstacles: parts.flatMap((x) => x.obstacles), pickups: parts.flatMap((x) => x.pickups), events: parts.flatMap((x) => x.events) };
  if (segmentedCache.size > 64) segmentedCache.delete(segmentedCache.keys().next().value!);
  segmentedCache.set(key, L);
  return L;
}

/** Obstacle vertical position at a tick (moving obstacles oscillate deterministically). */
export function obstacleY(o: Obstacle, tick: number): number { return o.amp ? o.y + o.amp * Math.sin(o.phase + (tick / TICK_HZ) * o.freq * Math.PI) : o.y; }

export function currentSpeed(s: ArcadeState): number {
  const ramp = s.endless ? 1 + 0.12 * Math.min(5, s.distance / 3000) : 1 + (s.course === 'endurance' ? 0.4 : 0.25) * Math.min(1, s.distance / layoutOf(s).length);
  const graphMult = Math.max(0.2, 1 + (s.mods.speed + s.mods.difficulty) / 100);
  return s.params.speed * 1.2 * DIFF[s.difficulty].speed * ramp * (s.assist ? 0.8 : 1) * (s.slowTicks > 0 ? 0.6 : 1) * graphMult;
}

export function arcadeStart(ctx: { params: Record<string, number>; seed: number; difficulty: string; options: Record<string, string>; mod?: CompiledMod; timeline?: readonly MarketDay[] }): ArcadeState {
  const difficulty = (ctx.difficulty in DIFF ? ctx.difficulty : 'normal') as keyof typeof DIFF;
  const course = (ctx.options.course && ctx.options.course in COURSES ? ctx.options.course : 'sprint') as CourseId;
  const assist = ctx.options.assist === 'on';
  const timeline = ctx.timeline?.length ? [...ctx.timeline] : null;
  const baseParams = arcadeParams(ctx.params);
  const params = arcadeParams(paramsForPeriod(ctx.params, timeline ?? undefined, 0));
  const endless = course === 'endless';
  const maxHull = DIFF[difficulty].hull + (assist ? 2 : 0);
  return {
    game: 'arcade', layoutKey: `${ctx.seed}:${course}`, seed: ctx.seed >>> 0, params, difficulty, course, assist,
    tick: 0, y: (VIEW.top + VIEW.bottom) / 2, vy: 0, distance: 0, hull: maxHull, maxHull, hits: 0, invuln: 0, shield: false, slowTicks: 0,
    gust: { ticks: 0, force: 0 }, shards: 0, collected: [], struck: [], eventIdx: 0, cursor: 0, lastEvent: null,
    rules: ctx.mod ?? null, mod: initModState(ctx.mod, ctx.seed), mods: { difficulty: 0, speed: 0, environment: {} }, rng: hashSeed('arcade-rules', ctx.seed), spawned: [], spawnedPickups: [],
    length: endless ? SEGMENT : ctx.mod?.scene.courseLength ?? COURSES[course].length,
    endless, timeline, timelineKey: timeline ? hashSeed('timeline', JSON.stringify(timeline)) : 0, baseParams, segment: 0, marketDay: dayForPeriod(timeline ?? undefined, 0),
    status: { phase: 'playing' },
  };
}

export function arcadeSignals(s: ArcadeState): Record<string, number> {
  return { distance: Math.round(s.distance), progress: s.endless ? Math.round(((s.distance % SEGMENT) / SEGMENT) * 1000) / 10 : Math.round((s.distance / s.length) * 1000) / 10, hull: s.hull, hits: s.hits, shards: s.shards, speed: Math.round(currentSpeed(s)), seconds: Math.floor(s.tick / TICK_HZ) };
}

/** Runs the creator rules graph and applies its pulses (spawns, power-ups, events). */
function runRules(s0: ArcadeState): ArcadeState {
  const g = evaluateMod(s0.rules ?? undefined, s0.mod, { params: s0.params as unknown as Record<string, number>, signals: arcadeSignals(s0), label: `${(s0.tick / TICK_HZ).toFixed(1)}s` });
  let s: ArcadeState = { ...s0, mod: g.state, mods: g.mods };
  if (!g.pulses.length) return s;
  const r = rng(s.rng);
  const spawned = [...s.spawned], pickups = [...s.spawnedPickups];
  const spawnDebris = (count: number) => {
    for (let i = 0; i < count; i++) {
      const h = 30 + r.next() * 30;
      spawned.push({ id: 1_000_000 + spawned.length, x: s.distance + VIEW.width + 60 + i * 70, y: VIEW.top + r.next() * (VIEW.bottom - VIEW.top - h), w: 30, h, kind: 'debris', amp: 0, freq: 0, phase: 0 });
    }
  };
  for (const p of g.pulses) {
    if (p.kind === 'spawn') spawnDebris(p.count);
    if (p.kind === 'resource') {
      if (p.target === 'shards') s = { ...s, shards: Math.max(0, s.shards + Math.round(p.amount)) };
      if (p.target === 'hull') s = { ...s, hull: Math.max(1, Math.min(s.maxHull, s.hull + Math.round(p.amount))) };
    }
    if (p.kind === 'event') {
      if (p.event === 'gust') s = { ...s, gust: { ticks: 90, force: (r.chance(0.5) ? 1 : -1) * 220 }, lastEvent: 'gust' };
      if (p.event === 'surge') { spawnDebris(6); s = { ...s, lastEvent: 'surge' }; }
      if (p.event === 'shower') { for (let i = 0; i < 5; i++) pickups.push({ id: 1_000_000 + pickups.length, x: s.distance + VIEW.width + 40 + i * 45, y: VIEW.top + 20 + r.next() * (VIEW.bottom - VIEW.top - 40), kind: 'shard' }); s = { ...s, lastEvent: 'shower' }; }
      if (p.event === 'shield') s = { ...s, shield: true };
      if (p.event === 'slow') s = { ...s, slowTicks: 240 };
    }
  }
  return { ...s, rng: r.state(), spawned, spawnedPickups: pickups };
}

function tickOnce(s0: ArcadeState, dir: -1 | 0 | 1, L: Layout): ArcadeState {
  let s = s0;
  if (s.rules) {
    if (dir !== 0) s = { ...s, mod: countAction(countAction(s.mod, 'steer'), dir < 0 ? 'steerUp' : 'steerDown') };
    if (s.tick % GRAPH_EVERY_TICKS === 0) s = runRules(s);
  }
  const maxVy = 300, accel = 2400;
  let vy = s.vy + (dir * maxVy - s.vy) * Math.min(1, (accel * DT) / maxVy);
  let gust = s.gust;
  if (gust.ticks > 0) { vy += gust.force * DT; gust = { ticks: gust.ticks - 1, force: gust.force }; }
  if (s.mods.environment.drift) vy += s.mods.environment.drift * DT;
  const y = Math.max(VIEW.top + VIEW.shipHalfH, Math.min(VIEW.bottom - VIEW.shipHalfH, s.y + vy * DT));
  if (y === VIEW.top + VIEW.shipHalfH || y === VIEW.bottom - VIEW.shipHalfH) vy = 0;
  const distance = s.distance + currentSpeed(s) * DT;
  const tick = s.tick + 1;
  let { hull, hits, invuln, shield, slowTicks, shards, eventIdx, cursor, lastEvent } = s;
  let collected = s.collected, struck = s.struck;
  invuln = Math.max(0, invuln - 1);
  slowTicks = Math.max(0, slowTicks - 1);

  while (eventIdx < L.events.length && L.events[eventIdx]!.x <= distance + VIEW.shipX) {
    const e = L.events[eventIdx++]!;
    lastEvent = e.kind;
    if (e.kind === 'gust') gust = { ticks: 90, force: e.dir * 220 };
  }
  while (cursor < L.obstacles.length && L.obstacles[cursor]!.x + 40 < distance) cursor++;
  const shipL = VIEW.shipX - VIEW.shipHalfW, shipR = VIEW.shipX + VIEW.shipHalfW, shipT = y - VIEW.shipHalfH, shipB = y + VIEW.shipHalfH;
  for (let i = cursor; i < L.obstacles.length; i++) {
    const o = L.obstacles[i]!;
    const ox = o.x - distance;
    if (ox > shipR) break;
    if (ox + o.w < shipL || struck.includes(o.id)) continue;
    const oy = obstacleY(o, tick);
    if (oy < shipB && oy + o.h > shipT) {
      if (invuln > 0) continue;
      struck = [...struck, o.id];
      if (shield) { shield = false; invuln = 45; }
      else { hull--; hits++; invuln = 60; }
    }
  }
  for (const o of s.spawned) {
    const ox = o.x - distance;
    if (ox > shipR || ox + o.w < shipL || struck.includes(o.id)) continue;
    if (o.y < shipB && o.y + o.h > shipT && invuln === 0) {
      struck = [...struck, o.id];
      if (shield) { shield = false; invuln = 45; } else { hull--; hits++; invuln = 60; }
    }
  }
  for (const p of s.spawnedPickups.length ? [...L.pickups, ...s.spawnedPickups] : L.pickups) {
    const px = p.x - distance;
    if (px < shipL - 12 || px > shipR + 12 || collected.includes(p.id)) continue;
    if (Math.abs(p.y - y) < VIEW.shipHalfH + 12) {
      collected = [...collected, p.id];
      if (p.kind === 'shard') shards++;
      if (p.kind === 'shield') shield = true;
      if (p.kind === 'slow') slowTicks = 240;
      if (p.kind === 'repair') hull = Math.min(s.maxHull, hull + 1);
    }
  }
  let n: ArcadeState = { ...s, tick, y, vy, distance, hull, hits, invuln, shield, slowTicks, gust, shards, collected, struck, eventIdx, cursor, lastEvent };
  // Segmented courses: entering a new segment switches to that market day's parameters.
  if (segmented(n)) {
    const seg = Math.floor(distance / SEGMENT);
    if (seg !== n.segment) n = { ...n, segment: seg, params: segmentParams(n, seg), marketDay: dayForPeriod(n.timeline ?? undefined, seg) };
  }
  const done = !n.endless && distance >= L.length;
  const status = combineStatus(s.rules ?? undefined, n.mod, arcadeSignals(n), { failure: hull <= 0 ? 'Hull destroyed.' : null, victory: done ? 'Course complete!' : null, timeUp: done ? 'Course complete.' : null });
  return { ...n, status };
}

export function arcadeStep(s: ArcadeState, a: ArcadeAction): ArcadeState {
  let L = layoutOf(s);
  let n = s;
  for (let i = 0; i < a.n && n.status.phase === 'playing'; i++) {
    // Segmented courses grow ahead of the ship; refresh the layout only when it may have been extended.
    if (segmented(n) && n.distance + VIEW.width + 400 > L.length && (n.endless || L.length < n.length)) L = layoutOf(n);
    n = tickOnce(n, a.dir, L);
  }
  return n;
}

export function arcadeScore(s: ArcadeState): ScoreSummary {
  const won = s.status.phase === 'won';
  const lines = [
    { label: 'Distance ÷ 5', value: Math.floor(s.distance / 5) },
    { label: 'Data shards × 25', value: s.shards * 25 },
    { label: 'Hits × −50', value: -s.hits * 50 },
    { label: s.endless ? 'Market days cleared × 150' : 'Completion bonus', value: s.endless ? Math.floor(s.distance / SEGMENT) * 150 : won ? 500 : 0 },
    { label: 'Custom objectives met × 200', value: customObjectives(s.rules ?? undefined, s.mod, arcadeSignals(s)).filter((o) => o.kind === 'victory' && o.met).length * 200 },
    { label: 'Hull remaining × 200', value: won ? s.hull * 200 : 0 },
  ];
  const raw = Math.max(0, lines.reduce((a, l) => a + l.value, 0));
  if (s.assist) lines.push({ label: 'Assist mode × 0.5', value: -Math.ceil(raw / 2) });
  return { total: s.assist ? Math.floor(raw / 2) : raw, lines };
}

export const arcadeGame: GameDefinition<ArcadeState, ArcadeAction> = {
  id: 'arcade',
  title: 'Volatility',
  rulesVersion: 2,
  maxActions: 20_000,
  parameters: [
    { id: 'density', label: 'Environmental density', description: 'Obstacle spacing (0–100); higher packs the course tighter.', marketRole: 'Pool liquidity', min: 0, max: 100, required: true, neutral: 50 },
    { id: 'speed', label: 'Course speed', description: 'Base scroll speed.', marketRole: 'Market momentum', min: 60, max: 180, required: true, neutral: 120 },
    { id: 'intensity', label: 'Obstacle intensity', description: 'Share and amplitude of moving obstacles (0–100).', marketRole: 'Price volatility', min: 0, max: 100, required: false, neutral: 40 },
    { id: 'events', label: 'Event frequency', description: 'Gusts, debris surges and shard showers per 1,000 units (0–100).', marketRole: 'Trading activity', min: 0, max: 100, required: false, neutral: 40 },
  ],
  difficulties: [
    { id: 'easy', label: 'Easy', description: '4 hull, 15% slower.' },
    { id: 'normal', label: 'Normal', description: '3 hull.' },
    { id: 'hard', label: 'Hard', description: '2 hull, 15% faster.' },
  ],
  options: [
    { id: 'course', label: 'Course', default: 'sprint', choices: (Object.keys(COURSES) as CourseId[]).map((id) => ({ id, label: COURSES[id].label, description: COURSES[id].description })) },
    { id: 'assist', label: 'Assist mode', default: 'off', choices: [{ id: 'off', label: 'Off', description: 'Standard scoring.' }, { id: 'on', label: 'On', description: '+2 hull, 20% slower; score halved.' }] },
  ],
  tutorial: [
    { title: 'Fly the course', body: 'Hold ↑/↓ (or W/S, or the on-screen buttons, or drag on touch screens) to steer. Reach the end of the course before your hull is destroyed.' },
    { title: 'Markets shape the course', body: 'Liquidity sets obstacle density, momentum sets speed, volatility makes debris move, and trading activity triggers gusts, surges and shard showers. Every player in a challenge gets the same course.' },
    { title: 'Power-ups', body: 'Cyan shards score points. Green shield absorbs one hit. Amber hourglass slows the course. Pink cross repairs one hull.' },
    { title: 'Scoring', body: 'Distance, shards, completion and remaining hull add points; hits cost points. Assist mode halves the score. Press P or Esc to pause.' },
  ],
  init: arcadeStart,
  validate: (s, a) => (s.status.phase !== 'playing' ? 'The run is over' : null),
  step: arcadeStep,
  status: (s) => s.status,
  hooks: ARCADE_HOOKS,
  objectives: (s): Objective[] => [
    ...(s.rules?.scene.objectiveMode === 'replace' && s.rules.objectives.some((o) => o.kind === 'victory') ? [] : (s.endless ? [{ id: 'finish', kind: 'milestone' as const, label: `Endless: ${Math.floor(s.distance / SEGMENT)} market days cleared — survive as long as you can`, progress: (s.distance % SEGMENT) / SEGMENT, done: false }] : [{ id: 'finish', kind: 'victory' as const, label: `Complete ${s.length} units`, progress: Math.min(1, s.distance / s.length), done: s.distance >= s.length && s.status.phase === 'won' }])),
    ...customObjectives(s.rules ?? undefined, s.mod, arcadeSignals(s)).map((o): Objective => ({ id: `custom:${o.id}`, kind: o.kind === 'failure' ? 'failure-guard' : 'victory', label: `${o.kind === 'failure' ? 'Avoid: ' : ''}${o.label} (${Math.round(o.value)}/${Math.round(o.target)})`, progress: o.progress, done: o.kind === 'victory' && o.met })),
    { id: 'hull', kind: 'failure-guard', label: 'Keep your hull intact', progress: s.hull / s.maxHull, done: false },
    { id: 'shards', kind: 'milestone', label: 'Collect 10 data shards', progress: Math.min(1, s.shards / 10), done: s.shards >= 10 },
  ],
  score: arcadeScore,
  parseAction(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const a = raw as Record<string, unknown>;
    if (a.type !== 'run' || (a.dir !== -1 && a.dir !== 0 && a.dir !== 1) || !Number.isInteger(a.n) || (a.n as number) < 1 || (a.n as number) > 600) return null;
    return { type: 'run', dir: a.dir, n: a.n as number };
  },
};
