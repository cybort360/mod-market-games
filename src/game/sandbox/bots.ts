// Scripted test players for the studio balance checker and the regression tests. They stand in for
// players of different skill; they are simple heuristics, not people, and know nothing about custom rules.
import { cityGame, powerBalance, housing, jobs, TECH, type CityState, type CityAction, type Tech } from '../games/city.ts';
import { arcadeGame, type ArcadeState } from '../games/arcade.ts';
import { warsGame, MAP, FACTION, RECRUIT, defenseStrength, ownedTerritories, type WarsState, type WarsAction, type WarTech } from '../games/wars.ts';

export interface Played<S> { state: S; actions: unknown[] }

export function cityStrategist(start: CityState): Played<CityState> {
  let s = start; const actions: unknown[] = [];
  const doA = (a: CityAction) => { if (!cityGame.validate(s, a)) { s = cityGame.step(s, a); actions.push(a); return true; } return false; };
  while (s.status.phase === 'playing') {
    if (s.pending) { doA({ type: 'decide', choice: s.pending.id === 'investor' ? 'b' : s.credits > 150 ? 'a' : 'b' }); continue; }
    const order: Tech[] = s.params.storm > 80 ? ['resilience', 'automation', 'zoning', 'smart-grid', 'fintech', 'filters'] : ['automation', 'zoning', 'smart-grid', 'resilience', 'fintech', 'filters'];
    for (const t of order) if (!s.techs.includes(t) && s.research >= TECH[t].cost) doA({ type: 'research', tech: t });
    if (!s.techs.includes('solar') && s.research >= 25 && s.techs.includes('zoning')) doA({ type: 'research', tech: 'solar' });
    if (s.condition < 70) doA({ type: 'repair' });
    if (s.happiness < 52 && s.taxRate !== 'low') doA({ type: 'tax', rate: 'low' });
    if (s.happiness > 62 && s.taxRate === 'low') doA({ type: 'tax', rate: 'normal' });
    let built = true;
    while (built && s.buildsThisTurn < s.buildSlots) {
      built = false;
      const p = powerBalance(s), cap = housing(s), jb = jobs(s);
      const order2: CityAction[] = [];
      if (p.supply - p.demand < 3) order2.push({ type: 'build', kind: s.techs.includes('solar') && s.credits > 200 ? 'solar' : 'power' });
      if (s.params.storm > 40 && s.buildings.defense.count < (s.params.storm > 80 ? 1 + Math.floor(s.turn / 7) : 1 + Math.floor(s.turn / 10))) order2.push({ type: 'build', kind: 'defense' });
      if (jb < s.population + 5) order2.push({ type: 'build', kind: s.goods > s.buildings.commercial.count * 8 || s.buildings.commercial.count * 8 < s.buildings.factory.count * 10 * s.params.production / 100 ? 'commercial' : 'factory' });
      if (s.population >= 60 && s.buildings.lab.count < 2) order2.push({ type: 'build', kind: 'lab' });
      if (cap - s.population < 15) order2.push(s.buildings.residential.count >= 6 && s.buildings.residential.level < 3 ? { type: 'upgrade', kind: 'residential' } : { type: 'build', kind: 'residential' });
      for (const a of order2) { if (s.credits - (a.type === 'build' ? 100 : 200) < -s.creditLine * 0.5) continue; if (doA(a)) { built = true; break; } }
    }
    doA({ type: 'end' });
  }
  return { state: s, actions };
}

export function cityPassive(start: CityState): Played<CityState> {
  let s = start; const actions: unknown[] = [];
  while (s.status.phase === 'playing') { const a: CityAction = s.pending ? { type: 'decide', choice: 'b' } : { type: 'end' }; s = cityGame.step(s, a); actions.push(a); }
  return { state: s, actions };
}

const DIRS = [-1, 0, 1] as const;
/** Skilled-pilot proxy: previews 3-segment input sequences in the (pure) simulation before acting. */
export function arcadePlanner(start: ArcadeState, seg = 8): Played<ArcadeState> {
  let s = start; const actions: { type: 'run'; dir: -1 | 0 | 1; n: number }[] = [];
  while (s.status.phase === 'playing') {
    let best: -1 | 0 | 1 = 0, bestV = -Infinity;
    for (const a of DIRS) for (const b of DIRS) for (const c of DIRS) {
      let t = s;
      for (const d of [a, b, c]) t = arcadeGame.step(t, { type: 'run', dir: d, n: seg });
      const v = -(t.hits - s.hits) * 1000 + (t.shards - s.shards) * 20 - Math.abs(t.y - 170) * 0.05 + (t.status.phase === 'won' ? 5000 : 0) - (t.status.phase === 'lost' ? 5000 : 0);
      if (v > bestV) { bestV = v; best = a; }
    }
    s = arcadeGame.step(s, { type: 'run', dir: best, n: seg });
    const last = actions.at(-1);
    if (last && last.dir === best && last.n + seg <= 600) last.n += seg; else actions.push({ type: 'run', dir: best, n: seg });
  }
  return { state: s, actions };
}

export function arcadeIdle(start: ArcadeState): Played<ArcadeState> {
  let s = start; const actions: unknown[] = [];
  while (s.status.phase === 'playing') { s = arcadeGame.step(s, { type: 'run', dir: 0, n: 600 }); actions.push({ type: 'run', dir: 0, n: 600 }); }
  return { state: s, actions };
}

export function warsStrategist(start: WarsState, aggression = 1.15): Played<WarsState> {
  let s = start; const actions: unknown[] = [];
  const doA = (a: WarsAction) => { if (!warsGame.validate(s, a)) { s = warsGame.step(s, a); actions.push(a); return true; } return false; };
  let guard = 0;
  while (s.status.phase === 'playing' && guard++ < 100) {
    const f = s.player, cap = FACTION[f].capital;
    for (const t of ['siegecraft', 'logistics', 'trade', 'bulwark', 'industry'] as WarTech[]) doA({ type: 'research', tech: t });
    const mine = () => ownedTerritories(s, f);
    const frontier = () => mine().filter((i) => MAP[i]!.adj.some((j) => s.territories[j]!.owner !== f));
    const capThreat = MAP[cap]!.adj.filter((j) => s.territories[j]!.owner && s.territories[j]!.owner !== f).reduce((a, j) => a + s.territories[j]!.troops, 0);
    for (const i of mine()) if (!s.territories[i]!.structures.includes('market') && s.factions[f].credits > 60) doA({ type: 'build', territory: i, structure: 'market' });
    for (const i of mine()) if (!s.territories[i]!.structures.includes('mine') && s.factions[f].materials < 30) doA({ type: 'build', territory: i, structure: 'mine' });
    if (s.turn > 5) { const c = mine().find((i) => !s.territories[i]!.structures.includes('academy')); if (c !== undefined && s.factions[f].credits > 80) doA({ type: 'build', territory: c, structure: 'academy' }); }
    const n = Math.min(50, Math.floor(Math.min(s.factions[f].credits / RECRUIT.credits, s.factions[f].materials / RECRUIT.materials)));
    if (n > 0) doA({ type: 'recruit', territory: capThreat * 1.2 > defenseStrength(s, cap) ? cap : frontier().sort((a, b) => s.territories[a]!.troops - s.territories[b]!.troops)[0] ?? cap, n });
    for (let g = 0; g < 6; g++) {
      let best: WarsAction | null = null, bestScore = -Infinity;
      for (const i of mine()) for (const j of MAP[i]!.adj) {
        const t = s.territories[j]!; if (t.owner === f) continue;
        const avail = s.territories[i]!.troops - (i === cap ? Math.ceil(capThreat * 1.1) + 2 : 1);
        const need = defenseStrength(s, j) * aggression * (s.factions[f].techs.includes('siegecraft') ? 0.8 : 1);
        if (avail < need) continue;
        const sc = MAP[j]!.credits + MAP[j]!.materials - need * 0.2 + (t.owner && FACTION[t.owner].capital === j ? 6 : 0);
        if (sc > bestScore) { bestScore = sc; best = { type: 'attack', from: i, to: j, n: Math.min(avail, Math.ceil(need * 1.4) + 1) }; }
      }
      if (!best || !doA(best)) break;
    }
    doA({ type: 'end' });
  }
  return { state: s, actions };
}

export function warsPassive(start: WarsState): Played<WarsState> {
  let s = start; const actions: unknown[] = [];
  while (s.status.phase === 'playing') { s = warsGame.step(s, { type: 'end' }); actions.push({ type: 'end' }); }
  return { state: s, actions };
}
