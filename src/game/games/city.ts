import { rng } from '../runtime/rng.ts';
import { dayForPeriod, paramsForPeriod, type GameDefinition, type GameStatus, type LogEntry, type MarketDay, type Objective, type ScoreSummary } from '../runtime/types.ts';
import type { GameHooks } from '../graph/catalog.ts';
import type { CompiledMod } from '../graph/compile.ts';
import { combineStatus, countAction, customObjectives, evaluateMod, initModState, type ModState } from '../graph/runtime.ts';

// MARKET CITY (rules v2). Expands the v0.2 city (factories, housing, shields, storms, production)
// into a full economy. Markets set the environment once per session; the player's build order,
// taxes, research and event decisions determine the outcome.

export const BUILDINGS = ['residential', 'factory', 'commercial', 'power', 'solar', 'lab', 'defense'] as const;
export type BuildingKind = (typeof BUILDINGS)[number];
export const TECHS = ['automation', 'smart-grid', 'zoning', 'resilience', 'fintech', 'solar', 'filters'] as const;
export type Tech = (typeof TECHS)[number];
export type TaxRate = 'low' | 'normal' | 'high';

interface BuildingSpec { label: string; cost: number; upgrade: number; upkeep: number; power: number; jobs: number; describe: string }
export const BUILDING: Readonly<Record<BuildingKind, BuildingSpec>> = {
  residential: { label: 'Residential district', cost: 40, upgrade: 30, upkeep: 2, power: -1, jobs: 0, describe: 'Houses 25 residents per level step.' },
  factory: { label: 'Factory', cost: 70, upgrade: 45, upkeep: 4, power: -3, jobs: 12, describe: 'Produces goods; output scales with market trading activity.' },
  commercial: { label: 'Commercial block', cost: 60, upgrade: 40, upkeep: 3, power: -2, jobs: 8, describe: 'Sells goods for income and raises happiness.' },
  power: { label: 'Power plant', cost: 80, upgrade: 50, upkeep: 6, power: 10, jobs: 4, describe: '+10 power. Pollutes.' },
  solar: { label: 'Solar array', cost: 120, upgrade: 60, upkeep: 2, power: 6, jobs: 1, describe: '+6 clean power. Requires Solar research.' },
  lab: { label: 'Research lab', cost: 100, upgrade: 60, upkeep: 5, power: -2, jobs: 6, describe: 'Generates research; output scales with sector performance. Requires 60 residents.' },
  defense: { label: 'Storm defense', cost: 90, upgrade: 50, upkeep: 5, power: -1, jobs: 2, describe: 'Each defense mitigates 25% of hazard damage (more when upgraded) caused by market volatility.' },
};
export const TECH: Readonly<Record<Tech, { label: string; cost: number; describe: string }>> = {
  automation: { label: 'Automation', cost: 20, describe: 'Factories +30% output.' },
  'smart-grid': { label: 'Smart grid', cost: 25, describe: 'All power output +20%.' },
  zoning: { label: 'Dense zoning', cost: 20, describe: 'Housing +20%.' },
  resilience: { label: 'Resilience', cost: 30, describe: 'Hazard mitigation +50%.' },
  fintech: { label: 'Fintech', cost: 35, describe: 'Commercial income +25%, scaled by sector performance.' },
  solar: { label: 'Solar', cost: 25, describe: 'Unlocks solar arrays.' },
  filters: { label: 'Filters', cost: 30, describe: 'Pollution −40%.' },
};
const LEVEL_MULT = [1, 1.5, 2] as const;
const BUILDING_LABEL: Record<BuildingKind, string> = { residential: 'residential', factory: 'factory', commercial: 'commercial', power: 'power plant', solar: 'solar array', lab: 'research lab', defense: 'storm defense' };
const TAX: Readonly<Record<TaxRate, { mult: number; mood: number }>> = { low: { mult: 0.6, mood: 6 }, normal: { mult: 1, mood: 0 }, high: { mult: 1.5, mood: -12 } };

interface Difficulty { credits: number; turns: number; population: number; reserves: number; research: number; hazard: number; upkeep: number }
export const CITY_DIFFICULTY: Readonly<Record<'easy' | 'normal' | 'hard', Difficulty>> = {
  easy: { credits: 500, turns: 30, population: 250, reserves: 600, research: 40, hazard: 0.7, upkeep: 0.85 },
  normal: { credits: 400, turns: 30, population: 320, reserves: 800, research: 70, hazard: 1, upkeep: 1 },
  hard: { credits: 300, turns: 28, population: 420, reserves: 1100, research: 100, hazard: 1.25, upkeep: 1.1 },
};

export interface CityEventChoice { id: 'a' | 'b'; label: string }
export interface PendingEvent { id: string; title: string; text: string; choices: CityEventChoice[] }

export interface TurnReport {
  income: number; upkeep: number; interest: number; goods: number; sold: number; research: number;
  powerSupply: number; powerDemand: number; jobs: number; employed: number; housing: number; hazard: number; populationChange: number;
}

export interface CityState {
  game: 'city';
  difficulty: keyof typeof CITY_DIFFICULTY;
  params: { production: number; storm: number; capacity: number; sector: number; [market: `m:${string}`]: number };
  /** Endless: no term limit and no victory end; objectives become a one-time milestone. */
  endless: boolean;
  /** Historical replay: one market day per month (loops). */
  timeline: MarketDay[] | null;
  marketDay: string | null;
  milestoneMonth: number | null;
  rng: number;
  turn: number;
  turnLimit: number;
  credits: number;
  creditLine: number;
  buildSlots: number;
  buildsThisTurn: number;
  population: number;
  happiness: number;
  condition: number;
  goods: number;
  research: number;
  researchTotal: number;
  pollution: number;
  taxRate: TaxRate;
  buildings: Record<BuildingKind, { count: number; level: number }>;
  techs: Tech[];
  lowHappinessTurns: number;
  pending: PendingEvent | null;
  modifiers: { strike: number; cleanup: number };
  report: TurnReport | null;
  log: LogEntry[];
  stats: { peakPopulation: number; goodsProduced: number; hazards: number; damagePrevented: number; eventsResolved: number };
  targets: { population: number; reserves: number; happiness: number; research: number };
  /** Creator rules (compiled graph, variables, objectives). Null for plain games. */
  rules: CompiledMod | null;
  mod: ModState;
  status: GameStatus;
}

/** What Market City exposes to the rules graph. */
export const CITY_HOOKS: GameHooks = {
  stepLabel: 'month',
  signals: [
    { id: 'credits', label: 'Credits' }, { id: 'population', label: 'Population' }, { id: 'happiness', label: 'Happiness' }, { id: 'condition', label: 'Infrastructure %' },
    { id: 'research', label: 'Research (total)' }, { id: 'pollution', label: 'Pollution' }, { id: 'month', label: 'Month' }, { id: 'factories', label: 'Factories' },
    { id: 'housing', label: 'Housing capacity' }, { id: 'jobs', label: 'Jobs' }, { id: 'powerSurplus', label: 'Power surplus' }, { id: 'storms', label: 'Storms so far' },
  ],
  actions: [{ id: 'build', label: 'Build anything' }, ...BUILDINGS.map((k) => ({ id: `build:${k}`, label: `Build ${BUILDING_LABEL[k]}` })), { id: 'upgrade', label: 'Upgrade' }, { id: 'demolish', label: 'Demolish' }, { id: 'research', label: 'Research' }, { id: 'repair', label: 'Repair' }, { id: 'tax', label: 'Change taxes' }, { id: 'decide', label: 'Event decision' }],
  resources: [{ id: 'credits', label: 'Credits' }, { id: 'research', label: 'Research points' }, { id: 'population', label: 'Residents' }],
  environment: [
    { id: 'stormIntensity', label: 'Storm intensity (points)', unit: 'points' }, { id: 'factoryEfficiency', label: 'Factory efficiency (%)', unit: '%' },
    { id: 'happiness', label: 'Happiness (points)', unit: 'points' }, { id: 'taxIncome', label: 'Tax income (%)', unit: '%' }, { id: 'researchOutput', label: 'Research output (%)', unit: '%' },
  ],
  events: [{ id: 'storm', label: 'Storm strikes' }, { id: 'boom', label: 'Export boom' }],
  effects: ['difficulty', 'resource', 'spawn', 'environment', 'setVariable', 'objective', 'indicator', 'counter', 'notify', 'event'],
};

export function citySignals(s: CityState): Record<string, number> {
  const p = powerBalance(s);
  return { credits: s.credits, population: s.population, happiness: s.happiness, condition: s.condition, research: Math.round(s.researchTotal * 10) / 10, pollution: s.pollution, month: s.turn, factories: s.buildings.factory.count, housing: housing(s), jobs: jobs(s), powerSurplus: p.supply - p.demand, storms: s.stats.hazards };
}

export type CityAction =
  | { type: 'build'; kind: BuildingKind }
  | { type: 'upgrade'; kind: BuildingKind }
  | { type: 'demolish'; kind: BuildingKind }
  | { type: 'tax'; rate: TaxRate }
  | { type: 'research'; tech: Tech }
  | { type: 'repair' }
  | { type: 'decide'; choice: 'a' | 'b' }
  | { type: 'end' };

const lv = (s: CityState, k: BuildingKind) => LEVEL_MULT[s.buildings[k].level - 1]!;
const has = (s: CityState, t: Tech) => s.techs.includes(t);
const round = Math.round;
const clampN = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const push = (log: LogEntry[], e: LogEntry) => [e, ...log].slice(0, 60);

export function upgradeCost(s: CityState, k: BuildingKind) { return BUILDING[k].upgrade * Math.max(1, s.buildings[k].count) * s.buildings[k].level; }
export function housing(s: CityState) { return round(s.buildings.residential.count * 25 * lv(s, 'residential') * (has(s, 'zoning') ? 1.2 : 1)); }
export function jobs(s: CityState) { return BUILDINGS.reduce((a, k) => a + s.buildings[k].count * BUILDING[k].jobs, 0); }
export function powerBalance(s: CityState) {
  const grid = has(s, 'smart-grid') ? 1.2 : 1;
  const supply = (s.buildings.power.count * 10 * lv(s, 'power') + s.buildings.solar.count * 6 * lv(s, 'solar')) * grid;
  const demand = BUILDINGS.reduce((a, k) => a + (BUILDING[k].power < 0 ? s.buildings[k].count * -BUILDING[k].power : 0), 0);
  return { supply: round(supply), demand, ratio: demand ? Math.min(1, supply / demand) : 1 };
}
export function mitigation(s: CityState) { return s.buildings.defense.count * 25 * lv(s, 'defense') * (has(s, 'resilience') ? 1.5 : 1); }

function unlocked(s: CityState, k: BuildingKind): string | null {
  if (k === 'solar' && !has(s, 'solar')) return 'Research Solar first';
  if (k === 'lab' && s.population < 60 && s.buildings.lab.count === 0) return 'Requires 60 residents';
  return null;
}

// ---- Events ----------------------------------------------------------------------
interface EventDef { id: string; when: (s: CityState) => boolean; weight: number; run: (s: CityState) => { state: CityState; text: string; pending?: PendingEvent } }
const EVENTS: readonly EventDef[] = [
  { id: 'boom', weight: 3, when: (s) => s.params.production > 110 && s.buildings.factory.count > 0, run: (s) => { const b = round(20 + s.params.production / 4); return { state: { ...s, credits: s.credits + b }, text: `Export boom: strong trading activity brings +${b} credits.` }; } },
  { id: 'grant', weight: 2, when: (s) => s.buildings.lab.count > 0, run: (s) => ({ state: { ...s, research: s.research + 8, researchTotal: s.researchTotal + 8 }, text: 'University grant: +8 research.' }) },
  { id: 'migrants', weight: 3, when: (s) => housing(s) - s.population > 20 && s.happiness >= 50, run: (s) => ({ state: { ...s, population: s.population + 15 }, text: 'Migration wave: 15 new residents arrive.' }) },
  { id: 'shortage', weight: 2, when: (s) => s.goods > 10, run: (s) => ({ state: { ...s, goods: round(s.goods / 2) }, text: 'Supply shortage: half the goods stockpile is lost.' }) },
  { id: 'strike', weight: 3, when: (s) => s.happiness < 50 && s.buildings.factory.count >= 2, run: (s) => ({ state: s, text: 'Workers threaten a strike.', pending: { id: 'strike', title: 'Labor dispute', text: 'Factory workers demand better pay.', choices: [{ id: 'a', label: 'Pay bonuses (−60 credits, +8 happiness)' }, { id: 'b', label: 'Refuse (factories at half output next turn, −5 happiness)' }] } }) },
  { id: 'investor', weight: 2, when: (s) => s.params.capacity >= 40, run: (s) => ({ state: s, text: 'An investor offers financing.', pending: { id: 'investor', title: 'Investment offer', text: 'Deep market liquidity attracts an investor.', choices: [{ id: 'a', label: 'Accept (+150 credits now, credit line −100)' }, { id: 'b', label: 'Decline' }] } }) },
  { id: 'protest', weight: 3, when: (s) => s.pollution > 18, run: (s) => ({ state: s, text: 'Residents protest pollution.', pending: { id: 'protest', title: 'Clean-air protest', text: 'Pollution is hurting residents.', choices: [{ id: 'a', label: 'Fund cleanup (−80 credits, pollution −50% for 3 turns)' }, { id: 'b', label: 'Ignore (−12 happiness)' }] } }) },
];

const cityParams = (p: Readonly<Record<string, number>>): CityState['params'] => ({ production: p.production ?? 100, storm: p.storm ?? 30, capacity: p.capacity ?? 50, sector: p.sector ?? 100, ...Object.fromEntries(Object.entries(p).filter(([k]) => k.startsWith('m:'))) });

export function cityStart(ctx: { params: Record<string, number>; seed: number; difficulty: string; options?: Readonly<Record<string, string>>; mod?: CompiledMod; timeline?: readonly MarketDay[] }): CityState {
  const difficulty = (ctx.difficulty in CITY_DIFFICULTY ? ctx.difficulty : 'normal') as keyof typeof CITY_DIFFICULTY;
  const d = CITY_DIFFICULTY[difficulty];
  const scene = ctx.mod?.scene;
  const timeline = ctx.timeline?.length ? [...ctx.timeline] : null;
  const params = cityParams(paramsForPeriod(ctx.params, timeline ?? undefined, 0));
  const endless = ctx.options?.length === 'endless';
  const b = Object.fromEntries(BUILDINGS.map((k) => [k, { count: 0, level: 1 }])) as CityState['buildings'];
  b.residential.count = 2; b.factory.count = 1; b.commercial.count = 1; b.power.count = 1;
  return {
    game: 'city', difficulty, params, endless, timeline, marketDay: dayForPeriod(timeline ?? undefined, 0), milestoneMonth: null, rng: ctx.seed >>> 0, turn: 0, turnLimit: scene?.turnLimit ?? d.turns,
    credits: scene?.startingCredits ?? d.credits, creditLine: round(100 + params.capacity * 4), buildSlots: 2 + Math.floor(params.capacity / 40), buildsThisTurn: 0,
    population: 30, happiness: 62, condition: 100, goods: 0, research: 0, researchTotal: 0, pollution: 0, taxRate: 'normal',
    buildings: b, techs: [], lowHappinessTurns: 0, pending: null, modifiers: { strike: 0, cleanup: 0 }, report: null,
    log: [{ turn: 0, kind: 'info', text: 'Found your city. Build housing, jobs and power, then end the turn.' }],
    stats: { peakPopulation: 30, goodsProduced: 0, hazards: 0, damagePrevented: 0, eventsResolved: 0 },
    targets: { population: scene?.targetPopulation ?? d.population, reserves: scene?.targetReserves ?? d.reserves, happiness: 55, research: d.research },
    rules: ctx.mod ?? null, mod: initModState(ctx.mod, ctx.seed),
    status: { phase: 'playing' },
  };
}

export function cityValidate(s: CityState, a: CityAction): string | null {
  if (s.status.phase !== 'playing') return 'The game is over';
  if (s.pending && a.type !== 'decide') return 'Resolve the current event first';
  switch (a.type) {
    case 'build': {
      const lock = unlocked(s, a.kind); if (lock) return lock;
      if (s.buildsThisTurn >= s.buildSlots) return `Construction capacity reached (${s.buildSlots} per turn)`;
      if (s.credits - BUILDING[a.kind].cost < -s.creditLine) return 'Exceeds your credit line';
      return null;
    }
    case 'upgrade': {
      const b = s.buildings[a.kind];
      if (!b.count) return 'Nothing to upgrade';
      if (b.level >= 3) return 'Already at maximum level';
      if (s.buildsThisTurn >= s.buildSlots) return `Construction capacity reached (${s.buildSlots} per turn)`;
      if (s.credits - upgradeCost(s, a.kind) < -s.creditLine) return 'Exceeds your credit line';
      return null;
    }
    case 'demolish':
      if (!s.buildings[a.kind].count) return 'None to demolish';
      if (a.kind === 'residential' && s.buildings.residential.count === 1) return 'Your city needs at least one district';
      return null;
    case 'tax': return a.rate === s.taxRate ? 'Already set' : null;
    case 'research':
      if (has(s, a.tech)) return 'Already researched';
      return s.research >= TECH[a.tech].cost ? null : `Needs ${TECH[a.tech].cost} research`;
    case 'repair': return s.condition >= 100 ? 'Infrastructure is in full condition' : s.credits - 75 < -s.creditLine ? 'Exceeds your credit line' : null;
    case 'decide': return s.pending ? null : 'No pending event';
    case 'end': return null;
  }
}

function resolveEvent(s: CityState, choice: 'a' | 'b'): CityState {
  const e = s.pending!;
  let n: CityState = { ...s, pending: null, stats: { ...s.stats, eventsResolved: s.stats.eventsResolved + 1 } };
  let text = '';
  if (e.id === 'strike') { if (choice === 'a') { n = { ...n, credits: n.credits - 60, happiness: clampN(n.happiness + 8, 0, 100) }; text = 'Bonuses paid; workers return content.'; } else { n = { ...n, modifiers: { ...n.modifiers, strike: 1 }, happiness: clampN(n.happiness - 5, 0, 100) }; text = 'Strike: factories will run at half output next turn.'; } }
  if (e.id === 'investor') { if (choice === 'a') { n = { ...n, credits: n.credits + 150, creditLine: Math.max(0, n.creditLine - 100) }; text = 'Financing accepted.'; } else text = 'Offer declined.'; }
  if (e.id === 'protest') { if (choice === 'a') { n = { ...n, credits: n.credits - 80, modifiers: { ...n.modifiers, cleanup: 3 } }; text = 'Cleanup funded.'; } else { n = { ...n, happiness: clampN(n.happiness - 12, 0, 100) }; text = 'Protest ignored; morale falls.'; } }
  return { ...n, log: push(n.log, { turn: s.turn, kind: 'event', text }) };
}

function endTurn(s00: CityState): CityState {
  // Creator rules run first, from the state at the start of the month.
  const g = evaluateMod(s00.rules ?? undefined, s00.mod, { params: s00.params as unknown as Record<string, number>, signals: citySignals(s00), label: `Month ${s00.turn + 1}` });
  const env = g.mods.environment;
  let s0: CityState = { ...s00, mod: g.state };
  let preLog = s0.log;
  for (const p of g.pulses) {
    if (p.kind === 'notify') preLog = push(preLog, { turn: s0.turn + 1, kind: 'event', text: p.text });
    if (p.kind === 'resource') {
      if (p.target === 'credits') s0 = { ...s0, credits: Math.round(s0.credits + p.amount) };
      if (p.target === 'research') s0 = { ...s0, research: Math.max(0, s0.research + p.amount), researchTotal: Math.max(0, s0.researchTotal + Math.max(0, p.amount)) };
      if (p.target === 'population') s0 = { ...s0, population: Math.max(0, Math.min(housing(s0), Math.round(s0.population + p.amount))) };
    }
    if (p.kind === 'event' && p.event === 'boom') { const b = round(20 + s0.params.production / 4); s0 = { ...s0, credits: s0.credits + b }; preLog = push(preLog, { turn: s0.turn + 1, kind: 'event', text: `Export boom: +${b} credits.` }); }
  }
  const forcedStorm = g.pulses.filter((p) => p.kind === 'spawn').reduce((a, p) => a + (p as { count: number }).count * 8, 0) + (g.pulses.some((p) => p.kind === 'event' && p.event === 'storm') ? 25 : 0);
  s0 = { ...s0, log: preLog };
  const r = rng(s0.rng);
  const d = CITY_DIFFICULTY[s0.difficulty];
  const stormLevel = Math.max(0, Math.min(150, s0.params.storm + (env.stormIntensity ?? 0)));
  const upkeepMult = d.upkeep * Math.max(0.1, 1 + g.mods.difficulty / 100);
  let s: CityState = { ...s0, buildings: structuredClone(s0.buildings) };
  let log = s.log;
  const power = powerBalance(s);
  const jobCount = jobs(s);
  const employed = Math.min(s.population, jobCount);
  const staffing = jobCount ? employed / jobCount : 0;
  const unemp = s.population ? (s.population - employed) / s.population : 0;
  const conditionFactor = 0.5 + s.condition / 200;
  const goods = s.buildings.factory.count * 10 * lv(s, 'factory') * (s.params.production / 100) * power.ratio * Math.min(1, staffing * 1.25) * (has(s, 'automation') ? 1.3 : 1) * conditionFactor * (s.modifiers.strike ? 0.5 : 1) * Math.max(0, 1 + (env.factoryEfficiency ?? 0) / 100);
  const demand = s.buildings.commercial.count * 8 * lv(s, 'commercial');
  const available = s.goods + goods;
  const sold = Math.min(available, demand);
  const fintech = has(s, 'fintech') ? 1.25 * (s.params.sector / 100) : 1;
  const tax = employed * TAX[s.taxRate].mult * Math.max(0, 1 + (env.taxIncome ?? 0) / 100);
  const income = round(tax + sold * 2.5 * fintech);
  const upkeep = round(BUILDINGS.reduce((a, k) => a + s.buildings[k].count * BUILDING[k].upkeep * lv(s, k), 0) * upkeepMult * (1 + (100 - s.condition) / 200));
  const interest = s.credits < 0 ? round(-s.credits * 0.04) : 0;
  const research = s.buildings.lab.count * 3 * lv(s, 'lab') * (s.params.sector / 100) * power.ratio * Math.min(1, staffing * 1.25) * Math.max(0, 1 + (env.researchOutput ?? 0) / 100);
  const pollutionRaw = (s.buildings.power.count * 3 * lv(s, 'power') + s.buildings.factory.count * 2 * lv(s, 'factory')) * (has(s, 'filters') ? 0.6 : 1) * (s.modifiers.cleanup ? 0.5 : 1);
  const pollution = round(pollutionRaw);

  // Hazards: market volatility sets the chance and severity; defenses mitigate.
  let hazard = 0;
  const hazardChance = Math.min(0.8, (0.04 + (stormLevel / 100) * 0.26) * d.hazard);
  const natural = r.chance(hazardChance);
  if (natural || forcedStorm > 0) {
    const severity = (natural ? r.int(8, round(15 + stormLevel * 0.4)) : 0) + forcedStorm;
    const mit = mitigation(s);
    hazard = round(severity * Math.max(0.1, 1 - mit / 100));
    s.stats = { ...s.stats, hazards: s.stats.hazards + 1, damagePrevented: s.stats.damagePrevented + (severity - hazard) };
    let text = `Market storm (severity ${severity}): ${hazard} infrastructure damage after defenses.`;
    if (hazard > 28) {
      const victims = BUILDINGS.filter((k) => s.buildings[k].count > (k === 'residential' ? 1 : 0));
      if (victims.length) { const k = r.pick(victims); s.buildings[k].count--; text += ` A ${BUILDING[k].label.toLowerCase()} was destroyed.`; }
    }
    log = push(log, { turn: s.turn + 1, kind: 'bad', text });
  }

  const services = Math.min(14, s.buildings.commercial.count * 3.5 * lv(s, 'commercial'));
  const blackout = power.ratio < 1 ? (1 - power.ratio) * 40 : 0;
  if (blackout) log = push(log, { turn: s.turn + 1, kind: 'bad', text: `Power shortage: only ${power.supply}/${power.demand} supplied.` });
  const target = 50 + 18 * (1 - unemp) - 30 * unemp + services - pollution * 0.5 + TAX[s.taxRate].mood - blackout - hazard * 0.3 + (env.happiness ?? 0);
  const happiness = clampN(round(0.6 * s.happiness + 0.4 * target), 0, 100);

  const cap = housing(s);
  let population = s.population;
  if (happiness >= 50 && population < cap) population += Math.ceil(Math.min(cap - population, (population * 0.12 + 4) * (happiness / 75)));
  else if (happiness < 35) population -= Math.ceil(population * 0.08);
  if (population > cap) population = cap;
  population = Math.max(0, population);

  const credits = s.credits + income - upkeep - interest - Math.round(hazard * 1.5);
  const condition = clampN(round(s.condition - 2 - BUILDINGS.reduce((a, k) => a + s.buildings[k].count, 0) * 0.1 - hazard * 0.6), 0, 100);

  s = {
    ...s, credits, population, happiness, condition, pollution,
    goods: round(Math.min(200, available - sold)), research: s.research + research, researchTotal: s.researchTotal + research,
    turn: s.turn + 1, buildsThisTurn: 0, lowHappinessTurns: happiness < 15 ? s.lowHappinessTurns + 1 : 0,
    modifiers: { strike: 0, cleanup: Math.max(0, s.modifiers.cleanup - 1) },
    report: { income, upkeep, interest, goods: round(goods), sold: round(sold), research: Math.round(research * 10) / 10, powerSupply: power.supply, powerDemand: power.demand, jobs: jobCount, employed, housing: cap, hazard, populationChange: population - s0.population },
    stats: { ...s.stats, peakPopulation: Math.max(s.stats.peakPopulation, population), goodsProduced: s.stats.goodsProduced + goods },
  };
  // Historical replay: the next month uses the next market day (capacity re-sets build slots and the credit line).
  if (s.timeline) {
    const next = cityParams(paramsForPeriod(s.params, s.timeline, s.turn));
    const day = dayForPeriod(s.timeline, s.turn);
    s = { ...s, params: next, marketDay: day, buildSlots: 2 + Math.floor(next.capacity / 40), creditLine: Math.max(0, s.creditLine + round((next.capacity - s.params.capacity) * 4)) };
    log = push(log, { turn: s.turn, kind: 'info', text: `Market day ${day}: production ${round(next.production)}, storm ${round(next.storm)}, capacity ${round(next.capacity)}, sector ${round(next.sector)}.` });
  }
  log = push(log, { turn: s.turn, kind: income >= upkeep ? 'good' : 'info', text: `Month ${s.turn}: +${income} income, −${upkeep} upkeep${interest ? `, −${interest} interest` : ''}; population ${population} (${population - s0.population >= 0 ? '+' : ''}${population - s0.population}).` });

  // Random events (seeded). At most one per turn; some require a decision.
  if (s.status.phase === 'playing' && r.chance(0.35)) {
    const pool = EVENTS.filter((e) => e.when(s));
    if (pool.length) {
      const total = pool.reduce((a, e) => a + e.weight, 0);
      let x = r.next() * total, ev = pool[0]!;
      for (const e of pool) { if ((x -= e.weight) < 0) { ev = e; break; } }
      const out = ev.run(s);
      s = { ...out.state, pending: out.pending ?? null };
      log = push(log, { turn: s.turn, kind: 'event', text: out.text });
    }
  }
  if (s.endless && s.milestoneMonth === null) {
    const g = goals(s);
    if (g.population && g.reserves && g.happiness && g.research) { s = { ...s, milestoneMonth: s.turn }; log = push(log, { turn: s.turn, kind: 'good', text: `Milestone: every objective met in month ${s.turn}. The city carries on — how long can it last?` }); }
  }
  s = { ...s, rng: r.state(), log };
  return { ...s, status: cityStatus(s) };
}

function goals(s: CityState) {
  const t = s.targets;
  return { population: s.population >= t.population, reserves: s.credits >= t.reserves, happiness: s.happiness >= t.happiness, research: s.researchTotal >= t.research };
}

function cityStatus(s: CityState): GameStatus {
  const failure = s.credits < -s.creditLine ? 'Bankrupt: debt exceeded your credit line.' : s.population <= 0 ? 'Your city was abandoned.' : s.lowHappinessTurns >= 3 ? 'Residents revolted after three miserable months.' : s.condition <= 0 ? 'Infrastructure collapsed.' : null;
  const g = goals(s);
  const victory = !s.endless && g.population && g.reserves && g.happiness && g.research ? `All objectives met in month ${s.turn}.` : null;
  const timeUp = !s.endless && s.turn >= s.turnLimit ? 'Your term ended before the objectives were met.' : null;
  return combineStatus(s.rules ?? undefined, s.mod, citySignals(s), { failure, victory, timeUp });
}

export function cityStep(s0: CityState, a: CityAction): CityState {
  let s = s0;
  if (s.rules && a.type !== 'end') {
    let m = countAction(s.mod, a.type);
    if (a.type === 'build') m = countAction(m, `build:${a.kind}`);
    s = { ...s, mod: m };
  }
  switch (a.type) {
    case 'build': {
      const b = structuredClone(s.buildings); b[a.kind].count++;
      return { ...s, buildings: b, credits: s.credits - BUILDING[a.kind].cost, buildsThisTurn: s.buildsThisTurn + 1, log: push(s.log, { turn: s.turn, kind: 'info', text: `Built ${BUILDING[a.kind].label.toLowerCase()} (−${BUILDING[a.kind].cost}).` }) };
    }
    case 'upgrade': {
      const cost = upgradeCost(s, a.kind); const b = structuredClone(s.buildings); b[a.kind].level++;
      return { ...s, buildings: b, credits: s.credits - cost, buildsThisTurn: s.buildsThisTurn + 1, log: push(s.log, { turn: s.turn, kind: 'info', text: `${BUILDING[a.kind].label} upgraded to level ${b[a.kind].level} (−${cost}).` }) };
    }
    case 'demolish': {
      const b = structuredClone(s.buildings); b[a.kind].count--; const refund = round(BUILDING[a.kind].cost / 4);
      return { ...s, buildings: b, credits: s.credits + refund, log: push(s.log, { turn: s.turn, kind: 'info', text: `Demolished a ${BUILDING[a.kind].label.toLowerCase()} (+${refund}).` }) };
    }
    case 'tax': return { ...s, taxRate: a.rate, log: push(s.log, { turn: s.turn, kind: 'info', text: `Tax rate set to ${a.rate}.` }) };
    case 'research': return { ...s, research: s.research - TECH[a.tech].cost, techs: [...s.techs, a.tech], log: push(s.log, { turn: s.turn, kind: 'good', text: `Researched ${TECH[a.tech].label}.` }) };
    case 'repair': {
      const amount = Math.min(25, 100 - s.condition);
      return { ...s, condition: s.condition + amount, credits: s.credits - amount * 3, log: push(s.log, { turn: s.turn, kind: 'info', text: `Repaired infrastructure +${amount} (−${amount * 3}).` }) };
    }
    case 'decide': { const n = resolveEvent(s, a.choice); return { ...n, status: cityStatus(n) }; }
    case 'end': return endTurn(s);
  }
}

export function cityObjectives(s: CityState): Objective[] {
  const d = s.targets;
  const g = goals(s);
  const custom = customObjectives(s.rules ?? undefined, s.mod, citySignals(s)).map((o): Objective => ({ id: `custom:${o.id}`, kind: o.kind === 'failure' ? 'failure-guard' : 'victory', label: `${o.kind === 'failure' ? 'Avoid: ' : ''}${o.label} (${Math.round(o.value)}/${Math.round(o.target)})`, progress: o.progress, done: o.kind === 'victory' && o.met }));
  const builtin: Objective[] = s.rules?.scene.objectiveMode === 'replace' && custom.some((c) => c.kind === 'victory') ? [] : [
    { id: 'population', kind: 'victory', label: `Reach ${d.population} residents`, progress: Math.min(1, s.population / d.population), done: g.population },
    { id: 'reserves', kind: 'victory', label: `Hold ${d.reserves} credits in reserve`, progress: Math.min(1, Math.max(0, s.credits) / d.reserves), done: g.reserves },
    { id: 'happiness', kind: 'victory', label: 'Keep happiness at 55 or above', progress: Math.min(1, s.happiness / 55), done: g.happiness },
    { id: 'research', kind: 'victory', label: `Accumulate ${d.research} research`, progress: Math.min(1, s.researchTotal / d.research), done: g.research },
  ];
  return [...builtin, ...custom,
    s.endless ? { id: 'term', kind: 'milestone', label: s.milestoneMonth ? `Endless: ${s.turn} months survived (all objectives met in month ${s.milestoneMonth})` : `Endless: ${s.turn} months survived`, progress: s.milestoneMonth ? 1 : 0, done: s.milestoneMonth !== null }
      : { id: 'term', kind: 'failure-guard', label: `Finish within ${s.turnLimit} months`, progress: s.turn / s.turnLimit, done: false },
    { id: 'solvent', kind: 'failure-guard', label: `Stay above −${s.creditLine} credits`, progress: s.credits >= 0 ? 1 : 1 - -s.credits / s.creditLine, done: false },
  ];
}

export function cityScore(s: CityState): ScoreSummary {
  const won = s.status.phase === 'won';
  const lines = [
    { label: 'Population × 3', value: s.population * 3 },
    { label: 'Reserves ÷ 2', value: round(Math.max(0, s.credits) / 2) },
    { label: 'Happiness × 4', value: s.happiness * 4 },
    { label: 'Research × 2', value: round(s.researchTotal * 2) },
    { label: 'Infrastructure × 2', value: s.condition * 2 },
    { label: 'Custom objectives met × 200', value: customObjectives(s.rules ?? undefined, s.mod, citySignals(s)).filter((o) => o.kind === 'victory' && o.met).length * 200 },
    ...(s.endless
      ? [{ label: 'Months survived × 60', value: s.turn * 60 }, { label: 'All-objectives milestone', value: s.milestoneMonth !== null ? 2000 : 0 }]
      : [{ label: 'Victory bonus', value: won ? 2000 : 0 }, { label: 'Months saved × 100', value: won ? (s.turnLimit - s.turn) * 100 : 0 }]),
  ];
  return { total: lines.reduce((a, l) => a + l.value, 0), lines };
}

const isKind = (x: unknown): x is BuildingKind => typeof x === 'string' && (BUILDINGS as readonly string[]).includes(x);
const isTech = (x: unknown): x is Tech => typeof x === 'string' && (TECHS as readonly string[]).includes(x);

export const cityGame: GameDefinition<CityState, CityAction> = {
  id: 'city',
  title: 'Market City',
  rulesVersion: 2,
  maxActions: 20_000,
  parameters: [
    { id: 'production', label: 'Industrial production', description: 'Factory output, % of baseline.', marketRole: 'Solana trading activity', min: 25, max: 250, required: true, neutral: 100 },
    { id: 'storm', label: 'Environmental hazard', description: 'Chance and severity of storms (0–100).', marketRole: 'Market volatility', min: 0, max: 100, required: true, neutral: 30 },
    { id: 'capacity', label: 'Economic capacity', description: 'Construction slots per month (2–4) and credit line (100–500).', marketRole: 'Liquidity conditions', min: 0, max: 100, required: false, neutral: 50 },
    { id: 'sector', label: 'Specialized industry', description: 'Research and fintech output, % of baseline.', marketRole: 'Selected sector performance', min: 50, max: 150, required: false, neutral: 100 },
  ],
  difficulties: [
    { id: 'easy', label: 'Easy', description: '500 credits, gentler storms and upkeep, lower targets.' },
    { id: 'normal', label: 'Normal', description: '400 credits, 30 months, standard targets.' },
    { id: 'hard', label: 'Hard', description: '300 credits, 28 months, harsher storms and upkeep, high targets.' },
  ],
  options: [{ id: 'length', label: 'Length', default: 'standard', choices: [{ id: 'standard', label: 'Standard term', description: 'Meet every objective before the term ends.' }, { id: 'endless', label: 'Endless', description: 'No term limit. Meeting every objective is a milestone; play until the city fails.' }] }],
  tutorial: [
    { title: 'Your goal', body: 'Meet all four objectives (population, reserves, happiness, research) before your term ends. Bankruptcy, abandonment, revolt or infrastructure collapse ends the game.' },
    { title: 'Markets set the weather, you set the strategy', body: 'Trading activity sets factory output, volatility sets storm risk, liquidity sets how much you can build per month and your credit line, and sector performance boosts research. These are fixed for the session.' },
    { title: 'Balance the city', body: 'Residents need housing and jobs. Buildings need power. Factories make goods; commercial blocks sell them for income. Labs produce research for upgrades and technologies.' },
    { title: 'Each month', body: 'Use your construction slots, adjust taxes, research technologies, repair infrastructure, then End month. Some events ask you to choose — each choice has a cost.' },
  ],
  init: (ctx) => cityStart(ctx),
  hooks: CITY_HOOKS,
  validate: cityValidate,
  step: cityStep,
  status: (s) => s.status,
  objectives: cityObjectives,
  score: cityScore,
  parseAction(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const a = raw as Record<string, unknown>;
    switch (a.type) {
      case 'build': case 'upgrade': case 'demolish': return isKind(a.kind) ? { type: a.type, kind: a.kind } : null;
      case 'tax': return a.rate === 'low' || a.rate === 'normal' || a.rate === 'high' ? { type: 'tax', rate: a.rate } : null;
      case 'research': return isTech(a.tech) ? { type: 'research', tech: a.tech } : null;
      case 'decide': return a.choice === 'a' || a.choice === 'b' ? { type: 'decide', choice: a.choice } : null;
      case 'repair': return { type: 'repair' };
      case 'end': return { type: 'end' };
      default: return null;
    }
  },
};
