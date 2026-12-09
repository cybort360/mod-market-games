// Studio example projects. Each one is small and teaches one rules-graph pattern; they are starting
// points for creators, not finished games. Isomorphic so tests can validate every example.
import { templates } from './templates.ts';
import { CURRENT_SCHEMA_VERSION, type GameSpec } from './schema.ts';
import { gameRegistry, type GameId } from '../game/registry.ts';
import type { Graph } from '../game/graph/model.ts';

/** Blank project for a game type: required parameters bound like the game's template, empty rules graph. */
export function blankSpec(game: GameId, author: string): GameSpec {
  const t = templates.find((x) => x.game === game)!;
  const def = gameRegistry[game];
  return { ...structuredClone(t), schemaVersion: CURRENT_SCHEMA_VERSION, title: `Untitled ${def.title}`, description: `A new ${def.title} experience built in MOD Studio.`, author, rules: t.rules.filter((r) => def.parameters.find((p) => p.id === r.target)?.required), graph: { nodes: [], edges: [] }, variables: [], objectives: [], scene: { objectiveMode: 'extend' } };
}

const VOL = 'mo.solana.realized-vol-30d';
const n = (id: string, type: string, params: Record<string, number | string>, x: number, y: number) => ({ id, type, params, position: { x, y } });
const e = (id: string, from: string, fp: string, to: string, tp: string) => ({ id, from: { node: from, port: fp }, to: { node: to, port: tp } });

export interface Example { id: string; title: string; game: GameId; teaches: string; build: (author: string) => GameSpec }

export const EXAMPLES: readonly Example[] = [
  {
    id: 'storm', title: 'Storm Front', game: 'city', teaches: 'A market input crosses a threshold and changes the world.',
    build: (author) => {
      const graph: Graph = {
        nodes: [n('vol', 'market', { object: VOL }, 0, 80), n('hi', 'threshold', { above: 60 }, 260, 80), n('storm', 'environment', { target: 'stormIntensity', amount: 40 }, 520, 0), n('eff', 'environment', { target: 'factoryEfficiency', amount: -30 }, 520, 140), n('alert', 'notify', { text: 'Volatility storm front rolling in!', mode: 'rise' }, 520, 280), n('gauge', 'indicator', { label: 'SOL volatility', min: 0, max: 100 }, 260, 260)],
        edges: [e('e1', 'vol', 'value', 'hi', 'in'), e('e2', 'hi', 'above', 'storm', 'when'), e('e3', 'hi', 'above', 'eff', 'when'), e('e4', 'hi', 'above', 'alert', 'when'), e('e5', 'vol', 'value', 'gauge', 'value')],
      };
      return { ...blankSpec('city', author), title: 'Storm Front', description: 'Market City where Solana volatility drives storms and strains factories.', graph };
    },
  },
  {
    id: 'aftershock', title: 'Aftershock', game: 'arcade', teaches: 'React when the market moves during a run (test with a market script).',
    build: (author) => {
      const graph: Graph = {
        nodes: [n('mc', 'marketChange', { object: VOL }, 0, 60), n('jump', 'threshold', { above: 15 }, 260, 60), n('debris', 'spawn', { count: 4, mode: 'rise' }, 520, 0), n('warn', 'notify', { text: 'Volatility jumped. Debris incoming!', mode: 'rise' }, 520, 150), n('gauge', 'indicator', { label: 'Volatility change since start', min: -50, max: 50 }, 260, 240)],
        edges: [e('e1', 'mc', 'change', 'jump', 'in'), e('e2', 'jump', 'above', 'debris', 'when'), e('e3', 'jump', 'above', 'warn', 'when'), e('e4', 'mc', 'change', 'gauge', 'value')],
      };
      return { ...blankSpec('arcade', author), title: 'Aftershock', description: 'A Volatility course that throws debris at you whenever market volatility jumps mid-run.', graph };
    },
  },
  {
    id: 'last-stand', title: 'Last Stand', game: 'wars', teaches: 'A comeback mechanic: help the player when they fall behind.',
    build: (author) => {
      const graph: Graph = {
        nodes: [n('land', 'gameValue', { signal: 'territories' }, 0, 60), n('behind', 'compare', { op: 'lte', value: 3 }, 260, 60), n('aid', 'resource', { target: 'credits', amount: 25, mode: 'every' }, 520, 0), n('ease', 'difficulty', { percent: -20 }, 520, 140), n('rally', 'notify', { text: 'Allies rally to your cause.', mode: 'rise' }, 520, 280)],
        edges: [e('e1', 'land', 'value', 'behind', 'a'), e('e2', 'behind', 'out', 'aid', 'when'), e('e3', 'behind', 'out', 'ease', 'when'), e('e4', 'behind', 'out', 'rally', 'when')],
      };
      return { ...blankSpec('wars', author), title: 'Last Stand', description: 'Narrative Wars where a faction down to three territories gets aid and weaker rivals.', graph };
    },
  },
  {
    id: 'supply-run', title: 'Supply Run', game: 'city', teaches: 'Your own resource that drains, refills and wins the game.',
    build: (author) => {
      const graph: Graph = {
        nodes: [n('fac', 'gameValue', { signal: 'factories' }, 0, 60), n('rate', 'math', { op: 'multiply', value: 3 }, 260, 60), n('add', 'setVariable', { variable: 'supplies', op: 'add', value: 1, mode: 'every' }, 520, 60), n('low', 'variable', { variable: 'supplies' }, 0, 220), n('short', 'threshold', { above: 10 }, 260, 220), n('warn', 'notify', { text: 'Supplies are running low.', mode: 'rise' }, 520, 220)],
        edges: [e('e1', 'fac', 'value', 'rate', 'a'), e('e2', 'rate', 'out', 'add', 'value'), e('e3', 'low', 'value', 'short', 'in'), e('e4', 'short', 'below', 'warn', 'when')],
      };
      return {
        ...blankSpec('city', author), title: 'Supply Run', description: 'Market City with a supply stockpile: it drains every month, factories refill it, and 200 supplies wins.', graph,
        variables: [{ id: 'supplies', label: 'Supplies', kind: 'resource', initial: 30, min: 0, max: 500, perStep: -4, display: 'gauge' }],
        objectives: [{ id: 'stock', label: 'Stockpile {target} supplies', kind: 'victory', source: { type: 'variable', id: 'supplies' }, comparator: 'gte', target: 200 }, { id: 'empty', label: 'Supplies run out', kind: 'failure', source: { type: 'variable', id: 'supplies' }, comparator: 'lte', target: 0 }],
      };
    },
  },
  {
    id: 'lucky-breaks', title: 'Lucky Breaks', game: 'arcade', teaches: 'Random chance with a cooldown, so luck can’t repeat too fast.',
    build: (author) => {
      const graph: Graph = {
        nodes: [n('clock', 'timer', { every: 4 }, 0, 60), n('roll', 'chance', { percent: 35 }, 240, 60), n('rest', 'cooldown', { steps: 12 }, 480, 60), n('shield', 'event', { event: 'shield', text: 'A spare shield drifts into range.', mode: 'every' }, 720, 60)],
        edges: [e('e1', 'clock', 'tick', 'roll', 'when'), e('e2', 'roll', 'hit', 'rest', 'in'), e('e3', 'rest', 'out', 'shield', 'when')],
      };
      return { ...blankSpec('arcade', author), title: 'Lucky Breaks', description: 'A Volatility course where a shield sometimes turns up, but never twice in six seconds.', graph };
    },
  },
  {
    id: 'slow-burn', title: 'Slow Burn', game: 'city', teaches: 'Warn the player now, make it happen later with a delay.',
    build: (author) => {
      const graph: Graph = {
        nodes: [n('vol', 'market', { object: VOL }, 0, 60), n('hot', 'threshold', { above: 70 }, 260, 60), n('warn', 'notify', { text: 'Markets are jittery. A storm is coming in three months.', mode: 'rise' }, 520, 0), n('wait', 'delay', { steps: 3 }, 520, 140), n('hit', 'event', { event: 'storm', text: 'The storm the markets warned about has arrived.', mode: 'rise' }, 780, 140)],
        edges: [e('e1', 'vol', 'value', 'hot', 'in'), e('e2', 'hot', 'above', 'warn', 'when'), e('e3', 'hot', 'above', 'wait', 'in'), e('e4', 'wait', 'out', 'hit', 'when')],
      };
      return { ...blankSpec('city', author), title: 'Slow Burn', description: 'Market City where high volatility gives three months’ warning before a storm lands.', graph };
    },
  },
];

export const exampleById = (id: string) => EXAMPLES.find((x) => x.id === id);
