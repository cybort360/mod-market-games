import { rng, type Rng } from '../runtime/rng.ts';
import { dayForPeriod, paramsForPeriod, type GameDefinition, type GameStatus, type LogEntry, type MarketDay, type Objective, type ScoreSummary } from '../runtime/types.ts';
import type { GameHooks } from '../graph/catalog.ts';
import type { CompiledMod } from '../graph/compile.ts';
import { combineStatus, countAction, customObjectives, evaluateMod, initModState, type ModState, type Modifiers } from '../graph/runtime.ts';

export const WARS_HOOKS: GameHooks = {
  stepLabel: 'turn',
  signals: [{ id: 'territories', label: 'Your territories' }, { id: 'credits', label: 'Your credits' }, { id: 'materials', label: 'Your materials' }, { id: 'research', label: 'Your research' }, { id: 'troops', label: 'Your troops' }, { id: 'turn', label: 'Turn' }, { id: 'battlesWon', label: 'Battles won' }, { id: 'rank', label: 'Your rank (1 = leading)' }],
  actions: [{ id: 'build', label: 'Build' }, { id: 'recruit', label: 'Recruit' }, { id: 'move', label: 'Move' }, { id: 'attack', label: 'Attack' }, { id: 'research', label: 'Research' }],
  resources: [{ id: 'credits', label: 'Credits' }, { id: 'materials', label: 'Materials' }, { id: 'research', label: 'Research' }, { id: 'troops', label: 'Troops at capital' }],
  environment: [{ id: 'economy', label: 'World economy (%)', unit: '%' }, { id: 'playerIncome', label: 'Your income (%)', unit: '%' }],
  events: [{ id: 'uprising', label: 'Uprising in a rival territory' }, { id: 'windfall', label: 'Windfall (+30 credits)' }],
  effects: ['difficulty', 'resource', 'spawn', 'environment', 'setVariable', 'objective', 'indicator', 'counter', 'notify', 'event'],
};

// NARRATIVE WARS (rules v1). Turn-based territory control for one player against three rule-bound
// AI factions. Each faction rides a market narrative (a CoinGecko category); category performance
// moves that faction's income by at most ±20%, and smaller factions receive a catch-up bonus, so
// markets shape the economy but never decide the winner. AI factions use exactly the player's rules.

export const FACTIONS = ['builders', 'yield', 'memes', 'vaults'] as const;
export type FactionId = (typeof FACTIONS)[number];
export const FACTION: Readonly<Record<FactionId, { name: string; narrative: string; param: string; color: string; capital: number }>> = {
  builders: { name: 'Builders Guild', narrative: 'Layer 1 infrastructure', param: 'l1', color: '#6f9fd8', capital: 0 },
  yield: { name: 'Yield Collective', narrative: 'Decentralized finance', param: 'defi', color: '#86b98e', capital: 3 },
  memes: { name: 'Meme Syndicate', narrative: 'Meme culture', param: 'meme', color: '#d47fa6', capital: 8 },
  vaults: { name: 'Vault Consortium', narrative: 'Tokenized real-world assets', param: 'rwa', color: '#d9a650', capital: 11 },
};

export interface TerritoryDef { id: number; name: string; x: number; y: number; credits: number; materials: number; terrain: number; adj: number[] }
const T = (id: number, name: string, x: number, y: number, credits: number, materials: number, terrain: number): Omit<TerritoryDef, 'adj'> => ({ id, name, x, y, credits, materials, terrain });
const EDGES: [number, number][] = [[0, 1], [0, 4], [1, 2], [1, 5], [1, 4], [2, 3], [2, 6], [2, 5], [3, 7], [4, 5], [4, 8], [4, 9], [5, 6], [5, 9], [6, 7], [6, 10], [6, 9], [7, 11], [7, 10], [8, 9], [9, 10], [10, 11]];
export const MAP: readonly TerritoryDef[] = [
  T(0, 'Genesis Plateau', 80, 70, 6, 4, 0.2), T(1, 'Hashwood', 225, 58, 4, 6, 0.1), T(2, 'Relay Steppe', 375, 70, 5, 4, 0), T(3, 'Oracle Coast', 540, 72, 6, 4, 0.2),
  T(4, 'Ledger Heights', 130, 190, 5, 5, 0.3), T(5, 'The Vault', 270, 175, 8, 3, 0.4), T(6, 'Liquidity Delta', 410, 205, 8, 3, 0), T(7, 'Bridgeport', 540, 200, 6, 4, 0.1),
  T(8, 'Mintfall', 80, 320, 6, 4, 0.2), T(9, 'Shardline', 235, 320, 4, 6, 0.1), T(10, 'Yield Marsh', 385, 322, 5, 5, 0), T(11, 'Treasury Isle', 548, 330, 6, 4, 0.2),
].map((t) => ({ ...t, adj: EDGES.filter((e) => e.includes(t.id)).map(([a, b]) => (a === t.id ? b : a)) }));

export const STRUCTURES = { market: { label: 'Market', credits: 40, materials: 10, describe: '+60% territory credits' }, mine: { label: 'Mine', credits: 25, materials: 15, describe: '+60% territory materials' }, fort: { label: 'Fort', credits: 30, materials: 30, describe: '+50% defense' }, academy: { label: 'Academy', credits: 50, materials: 20, describe: '+3 research per turn' } } as const;
export type Structure = keyof typeof STRUCTURES;
export const WAR_TECHS = { logistics: { label: 'Logistics', cost: 15, describe: '+1 order per turn' }, siegecraft: { label: 'Siegecraft', cost: 20, describe: '+25% attack' }, bulwark: { label: 'Bulwark', cost: 20, describe: '+25% defense' }, trade: { label: 'Trade routes', cost: 25, describe: '+20% credits' }, industry: { label: 'Industry', cost: 25, describe: '+20% materials' } } as const;
export type WarTech = keyof typeof WAR_TECHS;
export const RECRUIT = { credits: 8, materials: 4 } as const;
const DIFF = { easy: { ai: 0.8, aggression: 1.5, turns: 30 }, normal: { ai: 1, aggression: 1.3, turns: 28 }, hard: { ai: 1.2, aggression: 1.15, turns: 26 } } as const;
export const DOMINANCE = 8;

export interface Territory { owner: FactionId | null; troops: number; structures: Structure[] }
export interface FactionState { credits: number; materials: number; research: number; techs: WarTech[]; orders: number; alive: boolean }
export interface WarsState {
  game: 'wars';
  params: Record<string, number>;
  difficulty: keyof typeof DIFF;
  player: FactionId;
  rng: number;
  turn: number;
  turnLimit: number;
  /** Endless: no turn limit; only total control (all territories) or losing the capital ends the war. */
  endless: boolean;
  /** Historical replay: one market day per turn (loops). */
  timeline: MarketDay[] | null;
  marketDay: string | null;
  territories: Territory[];
  factions: Record<FactionId, FactionState>;
  log: LogEntry[];
  stats: { battlesWon: number; battlesLost: number; captured: number; peakTerritories: number };
  dominance: number;
  rules: CompiledMod | null;
  mod: ModState;
  mods: Modifiers;
  status: GameStatus;
}
export type WarsAction =
  | { type: 'build'; territory: number; structure: Structure }
  | { type: 'recruit'; territory: number; n: number }
  | { type: 'move'; from: number; to: number; n: number }
  | { type: 'attack'; from: number; to: number; n: number }
  | { type: 'research'; tech: WarTech }
  | { type: 'end' };

const push = (log: LogEntry[], e: LogEntry) => [e, ...log].slice(0, 80);
const owned = (s: WarsState, f: FactionId) => s.territories.flatMap((t, i) => (t.owner === f ? [i] : []));
export const ordersPerTurn = (f: FactionState) => 4 + (f.techs.includes('logistics') ? 1 : 0);

/** Market modifier for a faction: category performance (50–150) mapped linearly into [0.94, 1.06]. */
export const NARRATIVE_SPAN = 0.06;
export function narrativeModifier(s: Pick<WarsState, 'params'>, f: FactionId): number {
  const v = Math.max(50, Math.min(150, s.params[FACTION[f].param] ?? 100));
  return 1 + ((v - 100) / 50) * NARRATIVE_SPAN;
}

export function income(s: WarsState, f: FactionId) {
  const fs = s.factions[f];
  const mine = owned(s, f);
  const alive = FACTIONS.filter((x) => s.factions[x].alive);
  const avg = s.territories.filter((t) => t.owner).length / Math.max(1, alive.length);
  // Catch-up for trailing factions, overextension for runaway leaders.
  const catchUp = mine.length < avg ? 1.2 : mine.length > avg * 1.5 ? 0.9 : 1;
  const econ = ((s.params.economy ?? 100) / 100) * Math.max(0.1, 1 + (s.mods?.environment.economy ?? 0) / 100);
  const ai = f === s.player ? Math.max(0.1, 1 + (s.mods?.environment.playerIncome ?? 0) / 100) : DIFF[s.difficulty].ai * Math.max(0.1, 1 + (s.mods?.difficulty ?? 0) / 100);
  const base = econ * catchUp * ai;
  // Market narratives change resource availability (credits) only; materials and research are market-neutral.
  const mod = base * narrativeModifier(s, f);
  let credits = 0, materials = 0, research = 1;
  for (const i of mine) {
    const t = s.territories[i]!, d = MAP[i]!;
    credits += d.credits * (t.structures.includes('market') ? 1.6 : 1);
    materials += d.materials * (t.structures.includes('mine') ? 1.6 : 1);
    if (t.structures.includes('academy')) research += 3;
  }
  // One-decimal precision: integer rounding of small incomes would distort the ±10% narrative bound.
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return {
    credits: r1(credits * mod * (fs.techs.includes('trade') ? 1.2 : 1)),
    materials: r1(materials * base * (fs.techs.includes('industry') ? 1.2 : 1)),
    research,
    upkeep: Math.round(mine.reduce((a, i) => a + s.territories[i]!.troops, 0) * 2.5) / 10,
  };
}

export function defenseStrength(s: WarsState, idx: number): number {
  const t = s.territories[idx]!;
  const tech = t.owner && s.factions[t.owner].techs.includes('bulwark') ? 0.25 : 0;
  return t.troops * (1 + MAP[idx]!.terrain + (t.structures.includes('fort') ? 0.5 : 0) + tech);
}

const warsParams = (p: Readonly<Record<string, number>>): Record<string, number> => ({ economy: 100, l1: 100, defi: 100, meme: 100, rwa: 100, ...p });

export function warsStart(ctx: { params: Record<string, number>; seed: number; difficulty: string; options: Record<string, string>; mod?: CompiledMod; timeline?: readonly MarketDay[] }): WarsState {
  const difficulty = (ctx.difficulty in DIFF ? ctx.difficulty : 'normal') as keyof typeof DIFF;
  const player = (FACTIONS as readonly string[]).includes(ctx.options.faction ?? '') ? (ctx.options.faction as FactionId) : 'builders';
  const r = rng(ctx.seed >>> 0);
  const territories: Territory[] = MAP.map(() => ({ owner: null, troops: r.int(3, 6), structures: [] }));
  for (const f of FACTIONS) territories[FACTION[f].capital] = { owner: f, troops: 8, structures: ['fort'] };
  const factions = Object.fromEntries(FACTIONS.map((f) => [f, { credits: 60, materials: 30, research: 0, techs: [], orders: 4, alive: true }])) as unknown as Record<FactionId, FactionState>;
  return {
    game: 'wars', params: warsParams(paramsForPeriod(ctx.params, ctx.timeline, 0)), endless: ctx.options.length === 'endless', timeline: ctx.timeline?.length ? [...ctx.timeline] : null, marketDay: dayForPeriod(ctx.timeline, 0), difficulty, player, rng: r.state(), turn: 1, turnLimit: ctx.mod?.scene.turnLimit ?? DIFF[difficulty].turns,
    dominance: ctx.mod?.scene.dominance ?? DOMINANCE, rules: ctx.mod ?? null, mod: initModState(ctx.mod, ctx.seed), mods: { difficulty: 0, speed: 0, environment: {} },
    territories, factions, log: [{ turn: 1, kind: 'info', text: `You lead the ${FACTION[player].name}. Expand from ${MAP[FACTION[player].capital]!.name}.` }],
    stats: { battlesWon: 0, battlesLost: 0, captured: 0, peakTerritories: 1 }, status: { phase: 'playing' },
  };
}

function validateFor(s: WarsState, f: FactionId, a: WarsAction): string | null {
  if (s.status.phase !== 'playing') return 'The war is over';
  const fs = s.factions[f];
  const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < MAP.length;
  switch (a.type) {
    case 'build': {
      if (!valid(a.territory) || s.territories[a.territory]!.owner !== f) return 'You must control that territory';
      if (s.territories[a.territory]!.structures.includes(a.structure)) return 'Already built there';
      const c = STRUCTURES[a.structure];
      return fs.credits >= c.credits && fs.materials >= c.materials ? null : `Needs ${c.credits} credits and ${c.materials} materials`;
    }
    case 'recruit':
      if (!valid(a.territory) || s.territories[a.territory]!.owner !== f) return 'You must control that territory';
      if (!Number.isInteger(a.n) || a.n < 1 || a.n > 50) return 'Recruit 1–50 troops';
      return fs.credits >= RECRUIT.credits * a.n && fs.materials >= RECRUIT.materials * a.n ? null : 'Not enough resources';
    case 'move': case 'attack': {
      if (!valid(a.from) || !valid(a.to) || !MAP[a.from]!.adj.includes(a.to)) return 'Territories must be adjacent';
      const from = s.territories[a.from]!, to = s.territories[a.to]!;
      if (from.owner !== f) return 'You must control the origin';
      if (!Number.isInteger(a.n) || a.n < 1 || a.n > from.troops - 1) return 'Leave at least one troop behind';
      if (fs.orders < 1) return 'No orders left this turn';
      if (a.type === 'move' && to.owner !== f) return 'Can only move into your own territory';
      if (a.type === 'attack' && to.owner === f) return 'Cannot attack your own territory';
      return null;
    }
    case 'research': return fs.techs.includes(a.tech) ? 'Already researched' : fs.research >= WAR_TECHS[a.tech].cost ? null : `Needs ${WAR_TECHS[a.tech].cost} research`;
    case 'end': return f === s.player ? null : 'AI turns end automatically';
  }
}

function applyFor(s: WarsState, f: FactionId, a: WarsAction, r: Rng): WarsState {
  const territories = s.territories.map((t) => ({ ...t, structures: [...t.structures] }));
  const factions = { ...s.factions, [f]: { ...s.factions[f], techs: [...s.factions[f].techs] } } as Record<FactionId, FactionState>;
  const fs = factions[f];
  let log = s.log, stats = s.stats;
  const who = f === s.player ? 'You' : FACTION[f].name;
  switch (a.type) {
    case 'build': { const c = STRUCTURES[a.structure]; fs.credits -= c.credits; fs.materials -= c.materials; territories[a.territory]!.structures.push(a.structure); if (f === s.player) log = push(log, { turn: s.turn, kind: 'info', text: `Built a ${c.label.toLowerCase()} in ${MAP[a.territory]!.name}.` }); break; }
    case 'recruit': fs.credits -= RECRUIT.credits * a.n; fs.materials -= RECRUIT.materials * a.n; territories[a.territory]!.troops += a.n; if (f === s.player) log = push(log, { turn: s.turn, kind: 'info', text: `Recruited ${a.n} troops in ${MAP[a.territory]!.name}.` }); break;
    case 'move': fs.orders--; territories[a.from]!.troops -= a.n; territories[a.to]!.troops += a.n; break;
    case 'research': fs.research -= WAR_TECHS[a.tech].cost; fs.techs.push(a.tech); if (f === s.player) log = push(log, { turn: s.turn, kind: 'good', text: `Researched ${WAR_TECHS[a.tech].label}.` }); break;
    case 'attack': {
      fs.orders--;
      const from = territories[a.from]!, to = territories[a.to]!;
      const defender = to.owner;
      from.troops -= a.n;
      const atk = a.n * (fs.techs.includes('siegecraft') ? 1.25 : 1) * (0.8 + r.next() * 0.4);
      const def = defenseStrength({ ...s, territories }, a.to) * (0.8 + r.next() * 0.4);
      const name = MAP[a.to]!.name;
      if (atk > def) {
        const survivors = Math.max(1, Math.round(a.n * (1 - (def / atk) * 0.6)));
        territories[a.to] = { owner: f, troops: survivors, structures: to.structures.filter((x) => x !== 'fort') };
        if (f === s.player) stats = { ...stats, battlesWon: stats.battlesWon + 1, captured: stats.captured + 1 };
        if (defender === s.player) stats = { ...stats, battlesLost: stats.battlesLost + 1 };
        log = push(log, { turn: s.turn, kind: f === s.player ? 'good' : defender === s.player ? 'bad' : 'event', text: `${who} captured ${name}${defender ? ` from ${defender === s.player ? 'you' : FACTION[defender].name}` : ''}.` });
      } else {
        const lost = Math.min(to.troops - 1, Math.round(to.troops * (atk / Math.max(def, 0.001)) * 0.5));
        to.troops = Math.max(1, to.troops - Math.max(0, lost));
        from.troops += Math.round(a.n * 0.2);
        if (f === s.player) stats = { ...stats, battlesLost: stats.battlesLost + 1 };
        if (defender === s.player) stats = { ...stats, battlesWon: stats.battlesWon + 1 };
        log = push(log, { turn: s.turn, kind: f === s.player ? 'bad' : defender === s.player ? 'good' : 'event', text: `${who} failed to take ${name}.` });
      }
      if (defender && !territories.some((t) => t.owner === defender)) factions[defender] = { ...factions[defender], alive: false };
      break;
    }
    case 'end': break;
  }
  return { ...s, territories, factions, log, stats };
}

/** Rule-bound AI: same validate/apply as the player; deterministic given the state's RNG. */
function aiTurn(s0: WarsState, f: FactionId, r: Rng): WarsState {
  let s = s0;
  const tryDo = (a: WarsAction) => { if (!validateFor(s, f, a)) { s = applyFor(s, f, a, r); return true; } return false; };
  const agg = DIFF[s.difficulty].aggression;
  for (const t of ['logistics', 'siegecraft', 'trade', 'bulwark', 'industry'] as WarTech[]) tryDo({ type: 'research', tech: t });
  const mine = () => owned(s, f);
  const frontier = () => mine().filter((i) => MAP[i]!.adj.some((j) => s.territories[j]!.owner !== f));
  for (const i of mine()) if (!s.territories[i]!.structures.includes('market') && s.factions[f].credits > 70) tryDo({ type: 'build', territory: i, structure: 'market' });
  for (const i of mine()) if (!s.territories[i]!.structures.includes('mine') && s.factions[f].materials < 40) tryDo({ type: 'build', territory: i, structure: 'mine' });
  if (s.turn > 6 && s.factions[f].credits > 90) { const c = mine().find((i) => !s.territories[i]!.structures.includes('academy')); if (c !== undefined) tryDo({ type: 'build', territory: c, structure: 'academy' }); }
  const fr = frontier();
  if (fr.length) {
    const threat = (i: number) => Math.max(0, ...MAP[i]!.adj.filter((j) => s.territories[j]!.owner && s.territories[j]!.owner !== f).map((j) => s.territories[j]!.troops));
    const spot = [...fr].sort((a, b) => threat(b) - threat(a) || a - b)[0]!;
    const n = Math.min(50, Math.floor(Math.min(s.factions[f].credits / RECRUIT.credits, s.factions[f].materials / RECRUIT.materials) * 0.7));
    if (n > 0) tryDo({ type: 'recruit', territory: spot, n });
  }
  for (let guard = 0; guard < 6 && s.factions[f].orders > 0; guard++) {
    let best: { from: number; to: number; n: number; score: number } | null = null;
    for (const i of mine()) for (const j of MAP[i]!.adj) {
      const t = s.territories[j]!;
      if (t.owner === f) continue;
      const avail = s.territories[i]!.troops - 1;
      const need = defenseStrength(s, j) * agg;
      if (avail < need) continue;
      const score = (MAP[j]!.credits + MAP[j]!.materials) * (t.owner === null ? 1.2 : 1) - need * 0.3 + (t.owner === s.player ? 0.5 : 0);
      if (!best || score > best.score) best = { from: i, to: j, n: Math.min(avail, Math.ceil(need * 1.3) + 1), score };
    }
    if (best) { tryDo({ type: 'attack', from: best.from, to: best.to, n: best.n }); continue; }
    // Otherwise consolidate interior troops toward the frontier.
    const interior = mine().filter((i) => !frontier().includes(i) && s.territories[i]!.troops > 2);
    const src = interior[0];
    if (src === undefined) break;
    const dest = MAP[src]!.adj.find((j) => s.territories[j]!.owner === f);
    if (dest === undefined || !tryDo({ type: 'move', from: src, to: dest, n: s.territories[src]!.troops - 1 })) break;
  }
  return s;
}

function rankings(s: WarsState) {
  return FACTIONS.map((f) => ({ f, territories: owned(s, f).length, score: factionScore(s, f) })).sort((a, b) => b.territories - a.territories || b.score - a.score);
}
function factionScore(s: WarsState, f: FactionId) {
  const mine = owned(s, f);
  return mine.length * 100 + mine.reduce((a, i) => a + s.territories[i]!.structures.length * 25 + s.territories[i]!.troops * 3, 0) + Math.round(s.factions[f].credits / 5) + s.factions[f].techs.length * 40;
}

export function warsSignals(s: WarsState): Record<string, number> {
  const mine = owned(s, s.player), fs = s.factions[s.player];
  return { territories: mine.length, credits: Math.floor(fs.credits), materials: Math.floor(fs.materials), research: fs.research, troops: mine.reduce((a, i) => a + s.territories[i]!.troops, 0), turn: s.turn, battlesWon: s.stats.battlesWon, rank: rankings(s).findIndex((r) => r.f === s.player) + 1 };
}

function warsStatus(s: WarsState): GameStatus {
  const mine = owned(s, s.player);
  const failure = s.territories[FACTION[s.player].capital]!.owner !== s.player ? 'Your capital has fallen.' : !mine.length ? 'Your faction has been eliminated.' : null;
  const need = s.endless ? MAP.length : s.dominance;
  let victory: string | null = mine.length >= need ? (s.endless ? `Total control: every territory is yours after ${s.turn - 1} turns.` : `Dominance: you control ${mine.length} of ${MAP.length} territories.`) : null;
  let timeUp: string | null = null;
  if (!s.endless && s.turn > s.turnLimit) {
    const top = rankings(s)[0]!;
    if (top.f === s.player) victory ??= 'The war ends with your faction in the lead.';
    timeUp = `The war ends with the ${FACTION[top.f].name} in the lead.`;
  }
  return combineStatus(s.rules ?? undefined, s.mod, warsSignals(s), { failure, victory, timeUp });
}

function endTurn(s00: WarsState): WarsState {
  const g = evaluateMod(s00.rules ?? undefined, s00.mod, { params: s00.params, signals: warsSignals(s00), label: `Turn ${s00.turn}` });
  const r = rng(s00.rng);
  let s: WarsState = { ...s00, mod: g.state, mods: g.mods };
  for (const p of g.pulses) {
    const fs = { ...s.factions[s.player] };
    let log = s.log, territories = s.territories;
    if (p.kind === 'notify') log = push(log, { turn: s.turn, kind: 'event', text: p.text });
    if (p.kind === 'resource') {
      if (p.target === 'credits') fs.credits = Math.max(0, fs.credits + p.amount);
      if (p.target === 'materials') fs.materials = Math.max(0, fs.materials + p.amount);
      if (p.target === 'research') fs.research = Math.max(0, fs.research + Math.round(p.amount));
      if (p.target === 'troops') { territories = territories.map((t, i) => (i === FACTION[s.player].capital ? { ...t, troops: Math.max(1, t.troops + Math.round(p.amount)) } : t)); }
    }
    if (p.kind === 'spawn') territories = territories.map((t) => (t.owner === null ? { ...t, troops: t.troops + p.count } : t));
    if (p.kind === 'event' && p.event === 'windfall') fs.credits += 30;
    if (p.kind === 'event' && p.event === 'uprising') {
      const rivals = territories.flatMap((t, i) => (t.owner && t.owner !== s.player && FACTION[t.owner].capital !== i ? [i] : []));
      if (rivals.length) { const i = r.pick(rivals); territories = territories.map((t, j) => (j === i ? { owner: null, troops: 3, structures: [] } : t)); log = push(log, { turn: s.turn, kind: 'event', text: `Uprising: ${MAP[i]!.name} breaks away.` }); }
    }
    s = { ...s, factions: { ...s.factions, [s.player]: fs }, log, territories };
  }
  for (const f of FACTIONS) if (f !== s.player && !s.territories.some((t) => t.owner === f)) s = { ...s, factions: { ...s.factions, [f]: { ...s.factions[f], alive: false } } };
  for (const f of FACTIONS) if (f !== s.player && s.factions[f].alive) s = aiTurn(s, f, r);
  const factions = { ...s.factions };
  let log = s.log;
  for (const f of FACTIONS) {
    if (!factions[f].alive) continue;
    const inc = income(s, f);
    const fs = { ...factions[f] };
    fs.credits = Math.max(0, Math.round((fs.credits + inc.credits - inc.upkeep) * 10) / 10);
    fs.materials = Math.round((fs.materials + inc.materials) * 10) / 10;
    fs.research += inc.research;
    fs.orders = ordersPerTurn(fs);
    factions[f] = fs;
    if (f === s.player) log = push(log, { turn: s.turn, kind: 'info', text: `Turn ${s.turn}: +${inc.credits} credits (−${inc.upkeep} troop upkeep), +${inc.materials} materials, +${inc.research} research.` });
  }
  const mine = owned(s, s.player).length;
  s = { ...s, factions, log, rng: r.state(), turn: s.turn + 1, stats: { ...s.stats, peakTerritories: Math.max(s.stats.peakTerritories, mine) } };
  // Historical replay: the next turn's economies follow the next market day.
  if (s.timeline) {
    const params = warsParams(paramsForPeriod(s.params, s.timeline, s.turn - 1));
    const day = dayForPeriod(s.timeline, s.turn - 1);
    s = { ...s, params, marketDay: day, log: push(s.log, { turn: s.turn, kind: 'info', text: `Market day ${day}: L1 ${Math.round(params.l1!)}, DeFi ${Math.round(params.defi!)}, Meme ${Math.round(params.meme!)}, RWA ${Math.round(params.rwa!)}.` }) };
  }
  return { ...s, status: warsStatus(s) };
}

export function warsStep(s0: WarsState, a: WarsAction): WarsState {
  if (a.type === 'end') return endTurn(s0);
  const s = s0.rules ? { ...s0, mod: countAction(s0.mod, a.type) } : s0;
  const r = rng(s.rng);
  const n = applyFor(s, s.player, a, r);
  const out = { ...n, rng: r.state(), stats: { ...n.stats, peakTerritories: Math.max(n.stats.peakTerritories, owned(n, s.player).length) } };
  return { ...out, status: warsStatus(out) };
}

export function warsScore(s: WarsState): ScoreSummary {
  const mine = owned(s, s.player);
  const won = s.status.phase === 'won';
  const lines = [
    { label: 'Territories × 100', value: mine.length * 100 },
    { label: 'Structures × 25', value: mine.reduce((a, i) => a + s.territories[i]!.structures.length * 25, 0) },
    { label: 'Troops × 3', value: mine.reduce((a, i) => a + s.territories[i]!.troops * 3, 0) },
    { label: 'Battles won × 30', value: s.stats.battlesWon * 30 },
    { label: 'Technologies × 40', value: s.factions[s.player].techs.length * 40 },
    { label: 'Custom objectives met × 200', value: customObjectives(s.rules ?? undefined, s.mod, warsSignals(s)).filter((o) => o.kind === 'victory' && o.met).length * 200 },
    ...(s.endless
      ? [{ label: 'Turns survived × 40', value: (s.turn - 1) * 40 }, { label: 'Total-control bonus', value: won ? 3000 : 0 }]
      : [{ label: 'Victory bonus', value: won ? 1500 : 0 }, { label: 'Turns saved × 60', value: won ? Math.max(0, s.turnLimit + 1 - s.turn) * 60 : 0 }]),
  ];
  return { total: lines.reduce((a, l) => a + l.value, 0), lines };
}

export { owned as ownedTerritories, rankings as warsRankings, validateFor as warsValidateFor };

const isStructure = (x: unknown): x is Structure => typeof x === 'string' && x in STRUCTURES;
const isTech = (x: unknown): x is WarTech => typeof x === 'string' && x in WAR_TECHS;
const int = (x: unknown) => (Number.isInteger(x) ? (x as number) : NaN);

export const warsGame: GameDefinition<WarsState, WarsAction> = {
  id: 'wars',
  title: 'Narrative Wars',
  rulesVersion: 1,
  maxActions: 20_000,
  parameters: [
    { id: 'economy', label: 'World economy', description: 'Income for every faction, % of baseline (50–150).', marketRole: 'Overall market activity', min: 50, max: 150, required: true, neutral: 100 },
    { id: 'l1', label: 'Layer 1 narrative', description: 'Builders Guild credit income (mapped to 94–106%).', marketRole: 'Layer 1 category performance', min: 50, max: 150, required: false, neutral: 100 },
    { id: 'defi', label: 'DeFi narrative', description: 'Yield Collective credit income (mapped to 94–106%).', marketRole: 'DeFi category performance', min: 50, max: 150, required: false, neutral: 100 },
    { id: 'meme', label: 'Meme narrative', description: 'Meme Syndicate credit income (mapped to 94–106%).', marketRole: 'Meme category performance', min: 50, max: 150, required: false, neutral: 100 },
    { id: 'rwa', label: 'RWA narrative', description: 'Vault Consortium credit income (mapped to 94–106%).', marketRole: 'Real-world-asset category performance', min: 50, max: 150, required: false, neutral: 100 },
  ],
  difficulties: [
    { id: 'easy', label: 'Easy', description: 'Rivals earn 20% less and attack cautiously; 30 turns.' },
    { id: 'normal', label: 'Normal', description: 'Even economies; 28 turns.' },
    { id: 'hard', label: 'Hard', description: 'Rivals earn 20% more and attack boldly; 26 turns.' },
  ],
  options: [{ id: 'faction', label: 'Faction', default: 'builders', choices: FACTIONS.map((f) => ({ id: f, label: FACTION[f].name, description: FACTION[f].narrative })) }, { id: 'length', label: 'Length', default: 'standard', choices: [{ id: 'standard', label: 'Standard war', description: 'Win by dominance or lead the rankings when the war ends.' }, { id: 'endless', label: 'Endless', description: 'No turn limit. Only total control of the map — or losing your capital — ends the war.' }] }],
  tutorial: [
    { title: 'Win the war of narratives', body: `Control ${DOMINANCE} of 12 territories, or lead the rankings when the war ends. Losing your capital ends the game.` },
    { title: 'Markets move the economy, not the outcome', body: 'Market category performance changes each faction’s credit income by at most ±6%; trailing factions get a catch-up bonus and runaway leaders pay for overextension. Your strategy decides who wins.' },
    { title: 'Each turn', body: 'Build markets, mines, forts and academies; recruit troops; research technologies. Moves and attacks use orders (4 per turn). Then End turn — rival factions act under the same rules.' },
    { title: 'Combat', body: 'Attack strength is your troops (with Siegecraft bonus) against defenders boosted by terrain, forts and Bulwark, each with ±20% variance. Check the odds before attacking.' },
  ],
  init: warsStart,
  hooks: WARS_HOOKS,
  validate: (s, a) => validateFor(s, s.player, a),
  step: warsStep,
  status: (s) => s.status,
  objectives: (s): Objective[] => {
    const mine = owned(s, s.player).length;
    const custom = customObjectives(s.rules ?? undefined, s.mod, warsSignals(s)).map((o): Objective => ({ id: `custom:${o.id}`, kind: o.kind === 'failure' ? 'failure-guard' : 'victory', label: `${o.kind === 'failure' ? 'Avoid: ' : ''}${o.label} (${Math.round(o.value)}/${Math.round(o.target)})`, progress: o.progress, done: o.kind === 'victory' && o.met }));
    const replace = s.rules?.scene.objectiveMode === 'replace' && custom.some((c) => c.kind === 'victory');
    return [
      ...(replace ? [] : [
        ...(s.endless
          ? [{ id: 'dominance', kind: 'victory' as const, label: `Endless: control all ${MAP.length} territories (turn ${s.turn})`, progress: Math.min(1, mine / MAP.length), done: mine >= MAP.length }]
          : [{ id: 'dominance', kind: 'victory' as const, label: `Control ${s.dominance} territories`, progress: Math.min(1, mine / s.dominance), done: mine >= s.dominance },
             { id: 'lead', kind: 'victory' as const, label: `Or lead the rankings after turn ${s.turnLimit}`, progress: Math.min(1, s.turn / s.turnLimit), done: false }]),
      ]),
      ...custom,
      { id: 'capital', kind: 'failure-guard', label: `Hold your capital, ${MAP[FACTION[s.player].capital]!.name}`, progress: s.territories[FACTION[s.player].capital]!.owner === s.player ? 1 : 0, done: false },
    ];
  },
  score: warsScore,
  parseAction(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const a = raw as Record<string, unknown>;
    switch (a.type) {
      case 'build': return isStructure(a.structure) && Number.isInteger(a.territory) ? { type: 'build', territory: int(a.territory), structure: a.structure } : null;
      case 'recruit': return Number.isInteger(a.territory) && Number.isInteger(a.n) ? { type: 'recruit', territory: int(a.territory), n: int(a.n) } : null;
      case 'move': case 'attack': return [a.from, a.to, a.n].every(Number.isInteger) ? { type: a.type, from: int(a.from), to: int(a.to), n: int(a.n) } : null;
      case 'research': return isTech(a.tech) ? { type: 'research', tech: a.tech } : null;
      case 'end': return { type: 'end' };
      default: return null;
    }
  },
};
