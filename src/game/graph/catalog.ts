// Rules-graph node catalogue. A fixed set of typed nodes — no expressions, no code, no I/O.
// Isomorphic: the studio, the browser runtime and the server replay all use this file.

export type PortType = 'number' | 'boolean';
export type NodeCategory = 'input' | 'transform' | 'logic' | 'action' | 'output';
export interface PortDef { id: string; label: string; type: PortType; optional?: boolean }
export interface ParamDef { id: string; label: string; kind: 'number' | 'text' | 'select' | 'integer'; options?: 'market' | 'signal' | 'variable' | 'objective' | 'action' | 'resource' | 'environment' | 'event' | readonly string[]; default: number | string; min?: number; max?: number; /** Text params only: may be left empty. */ optional?: boolean }
export interface NodeDef {
  type: string;
  category: NodeCategory;
  label: string;
  description: string;
  inputs: readonly PortDef[];
  outputs: readonly PortDef[];
  params: readonly ParamDef[];
  /** Which effect hook a node uses (actions/outputs); games declare which they support. */
  effect?: 'difficulty' | 'speed' | 'resource' | 'spawn' | 'environment' | 'setVariable' | 'objective' | 'indicator' | 'counter' | 'notify' | 'event';
}

const N = (id: string, label: string, optional = false): PortDef => ({ id, label, type: 'number', optional });
const B = (id: string, label: string, optional = false): PortDef => ({ id, label, type: 'boolean', optional });
const mode: ParamDef = { id: 'mode', label: 'Fire', kind: 'select', options: ['rise', 'every'], default: 'rise' };
const when = B('when', 'When', true);

export const NODE_DEFS: readonly NodeDef[] = [
  // INPUT
  { type: 'market', category: 'input', label: 'Market Object', description: 'Value of a Market Object locked for this session (its output range, default 0–100).', inputs: [], outputs: [N('value', 'Value')], params: [{ id: 'object', label: 'Market Object', kind: 'select', options: 'market', default: 'mo.solana.realized-vol-30d' }] },
  { type: 'marketChange', category: 'input', label: 'Market change', description: 'How far a Market Object has moved since the run started (it moves in historical replays and sandbox market scripts).', inputs: [], outputs: [N('change', 'Change'), N('percent', 'Change %'), N('start', 'Start value')], params: [{ id: 'object', label: 'Market Object', kind: 'select', options: 'market', default: 'mo.solana.realized-vol-30d' }] },
  { type: 'gameValue', category: 'input', label: 'Game variable', description: 'A built-in game value, read at the start of each evaluation.', inputs: [], outputs: [N('value', 'Value')], params: [{ id: 'signal', label: 'Value', kind: 'select', options: 'signal', default: '' }] },
  { type: 'variable', category: 'input', label: 'Custom variable', description: 'A creator-defined variable or resource.', inputs: [], outputs: [N('value', 'Value')], params: [{ id: 'variable', label: 'Variable', kind: 'select', options: 'variable', default: '' }] },
  { type: 'playerAction', category: 'input', label: 'Player action', description: 'How many times the player took an action since the last evaluation.', inputs: [], outputs: [N('count', 'Count'), B('did', 'Happened')], params: [{ id: 'action', label: 'Action', kind: 'select', options: 'action', default: '' }] },
  { type: 'timer', category: 'input', label: 'Timer', description: 'Pulses every N evaluations (months, turns or half-seconds).', inputs: [], outputs: [B('tick', 'Tick'), N('elapsed', 'Elapsed')], params: [{ id: 'every', label: 'Every', kind: 'integer', default: 3, min: 1, max: 1000 }] },
  { type: 'constant', category: 'input', label: 'Number', description: 'A constant number.', inputs: [], outputs: [N('value', 'Value')], params: [{ id: 'value', label: 'Value', kind: 'number', default: 50 }] },
  // TRANSFORM
  { type: 'normalize', category: 'transform', label: 'Normalize', description: 'Maps [min,max] to 0–100 (clamped).', inputs: [N('in', 'In')], outputs: [N('out', 'Out')], params: [{ id: 'min', label: 'Min', kind: 'number', default: 0 }, { id: 'max', label: 'Max', kind: 'number', default: 100 }] },
  { type: 'clamp', category: 'transform', label: 'Clamp', description: 'Limits a value to [min,max].', inputs: [N('in', 'In')], outputs: [N('out', 'Out')], params: [{ id: 'min', label: 'Min', kind: 'number', default: 0 }, { id: 'max', label: 'Max', kind: 'number', default: 100 }] },
  { type: 'invert', category: 'transform', label: 'Invert', description: 'min + max − value.', inputs: [N('in', 'In')], outputs: [N('out', 'Out')], params: [{ id: 'min', label: 'Min', kind: 'number', default: 0 }, { id: 'max', label: 'Max', kind: 'number', default: 100 }] },
  { type: 'average', category: 'transform', label: 'Average', description: 'Mean of the connected inputs.', inputs: [N('a', 'A'), N('b', 'B', true), N('c', 'C', true), N('d', 'D', true)], outputs: [N('out', 'Out')], params: [] },
  { type: 'weighted', category: 'transform', label: 'Weighted combination', description: 'Σ wᵢ·xᵢ / Σ wᵢ over connected inputs.', inputs: [N('a', 'A'), N('b', 'B', true), N('c', 'C', true), N('d', 'D', true)], outputs: [N('out', 'Out')], params: ['a', 'b', 'c', 'd'].map((k) => ({ id: `w${k}`, label: `Weight ${k.toUpperCase()}`, kind: 'number' as const, default: 1, min: 0, max: 1000 })) },
  { type: 'math', category: 'transform', label: 'Arithmetic', description: 'A op B (B defaults to the value parameter). Division by zero yields 0.', inputs: [N('a', 'A'), N('b', 'B', true)], outputs: [N('out', 'Out')], params: [{ id: 'op', label: 'Operation', kind: 'select', options: ['add', 'subtract', 'multiply', 'divide', 'min', 'max'], default: 'add' }, { id: 'value', label: 'B (if unconnected)', kind: 'number', default: 0 }] },
  { type: 'compare', category: 'transform', label: 'Compare', description: 'A op B → true/false (B defaults to the value parameter).', inputs: [N('a', 'A'), N('b', 'B', true)], outputs: [B('out', 'Result')], params: [{ id: 'op', label: 'Operator', kind: 'select', options: ['gt', 'gte', 'lt', 'lte', 'eq', 'neq'], default: 'gt' }, { id: 'value', label: 'B (if unconnected)', kind: 'number', default: 50 }] },
  // LOGIC
  { type: 'and', category: 'logic', label: 'AND', description: 'True when both inputs are true.', inputs: [B('a', 'A'), B('b', 'B')], outputs: [B('out', 'Out')], params: [] },
  { type: 'or', category: 'logic', label: 'OR', description: 'True when either input is true.', inputs: [B('a', 'A'), B('b', 'B')], outputs: [B('out', 'Out')], params: [] },
  { type: 'not', category: 'logic', label: 'NOT', description: 'Inverts a boolean.', inputs: [B('a', 'A')], outputs: [B('out', 'Out')], params: [] },
  { type: 'threshold', category: 'logic', label: 'Threshold', description: 'True while the value is above the threshold.', inputs: [N('in', 'In')], outputs: [B('above', 'Above'), B('below', 'Below')], params: [{ id: 'above', label: 'Threshold', kind: 'number', default: 60 }] },
  { type: 'branch', category: 'logic', label: 'Conditional branch', description: 'If condition then A else B.', inputs: [B('cond', 'If'), N('then', 'Then'), N('else', 'Else', true)], outputs: [N('out', 'Out')], params: [] },
  { type: 'cooldown', category: 'logic', label: 'Cooldown', description: 'Passes a true input through, then stays false for N evaluations before it can pass again.', inputs: [B('in', 'In')], outputs: [B('out', 'Out')], params: [{ id: 'steps', label: 'Wait (evaluations)', kind: 'integer', default: 3, min: 1, max: 1000 }] },
  { type: 'delay', category: 'logic', label: 'Delay', description: 'Pulses N evaluations after the input turns true. One pending pulse at a time.', inputs: [B('in', 'In')], outputs: [B('out', 'Out')], params: [{ id: 'steps', label: 'Delay (evaluations)', kind: 'integer', default: 2, min: 1, max: 1000 }] },
  { type: 'chance', category: 'logic', label: 'Random chance', description: 'True with the given probability each evaluation while active. Seeded by the run, so replays match.', inputs: [B('when', 'When', true), N('percent', 'Percent', true)], outputs: [B('hit', 'Hit')], params: [{ id: 'percent', label: 'Chance (%)', kind: 'number', default: 25, min: 0, max: 100 }] },
  { type: 'trigger', category: 'logic', label: 'Event trigger', description: 'Pulses once when a condition rises, falls or changes.', inputs: [B('in', 'In')], outputs: [B('pulse', 'Pulse')], params: [{ id: 'edge', label: 'On', kind: 'select', options: ['rise', 'fall', 'change'], default: 'rise' }] },
  // ACTION
  { type: 'difficulty', category: 'action', effect: 'difficulty', label: 'Change difficulty', description: 'While active, makes the game harder (+%) or easier (−%). City: upkeep; Volatility: speed; Wars: rival income.', inputs: [when, N('amount', 'Percent', true)], outputs: [], params: [{ id: 'percent', label: 'Percent', kind: 'number', default: 20, min: -90, max: 300 }] },
  { type: 'speed', category: 'action', effect: 'speed', label: 'Modify movement speed', description: 'While active, changes course speed by %. (Volatility)', inputs: [when, N('amount', 'Percent', true)], outputs: [], params: [{ id: 'percent', label: 'Percent', kind: 'number', default: 15, min: -80, max: 200 }] },
  { type: 'resource', category: 'action', effect: 'resource', label: 'Generate resources', description: 'Adds an amount to a resource when fired.', inputs: [when, N('amount', 'Amount', true)], outputs: [], params: [{ id: 'target', label: 'Resource', kind: 'select', options: 'resource', default: '' }, { id: 'amount', label: 'Amount', kind: 'number', default: 10, min: -1e6, max: 1e6 }, { ...mode, default: 'every' }] },
  { type: 'spawn', category: 'action', effect: 'spawn', label: 'Spawn obstacles', description: 'Volatility: debris ahead. City: an immediate storm. Wars: rebel garrisons.', inputs: [when, N('amount', 'Count', true)], outputs: [], params: [{ id: 'count', label: 'Count', kind: 'integer', default: 3, min: 1, max: 20 }, mode] },
  { type: 'environment', category: 'action', effect: 'environment', label: 'Adjust environment', description: 'While active, changes an environmental condition (e.g. storm intensity, factory efficiency).', inputs: [when, N('amount', 'Amount', true)], outputs: [], params: [{ id: 'target', label: 'Condition', kind: 'select', options: 'environment', default: '' }, { id: 'amount', label: 'Amount', kind: 'number', default: 20, min: -1000, max: 1000 }] },
  { type: 'setVariable', category: 'action', effect: 'setVariable', label: 'Modify game state', description: 'Sets or adds to a custom variable when fired.', inputs: [when, N('value', 'Value', true)], outputs: [], params: [{ id: 'variable', label: 'Variable', kind: 'select', options: 'variable', default: '' }, { id: 'op', label: 'Operation', kind: 'select', options: ['add', 'set'], default: 'add' }, { id: 'value', label: 'Value', kind: 'number', default: 1 }, { ...mode, default: 'every' }] },
  { type: 'objective', category: 'action', effect: 'objective', label: 'Update objective', description: 'Sets or adds to a custom objective’s target when fired.', inputs: [when, N('value', 'Value', true)], outputs: [], params: [{ id: 'objective', label: 'Objective', kind: 'select', options: 'objective', default: '' }, { id: 'op', label: 'Operation', kind: 'select', options: ['add', 'set'], default: 'add' }, { id: 'value', label: 'Value', kind: 'number', default: 10 }, mode] },
  // OUTPUT
  { type: 'indicator', category: 'output', effect: 'indicator', label: 'Visual indicator', description: 'Shows a gauge in the game HUD.', inputs: [N('value', 'Value')], outputs: [], params: [{ id: 'label', label: 'Label', kind: 'text', default: 'Indicator' }, { id: 'min', label: 'Min', kind: 'number', default: 0 }, { id: 'max', label: 'Max', kind: 'number', default: 100 }] },
  { type: 'counter', category: 'output', effect: 'counter', label: 'Resource counter', description: 'Shows a number in the game HUD.', inputs: [N('value', 'Value')], outputs: [], params: [{ id: 'label', label: 'Label', kind: 'text', default: 'Counter' }] },
  { type: 'notify', category: 'output', effect: 'notify', label: 'Notification', description: 'Shows a message in the game log when fired.', inputs: [B('when', 'When')], outputs: [], params: [{ id: 'text', label: 'Message', kind: 'text', default: 'Market alert!' }, mode] },
  { type: 'event', category: 'output', effect: 'event', label: 'Game event', description: 'Triggers a supported game event when fired, with your own message in the game log if you write one.', inputs: [B('when', 'When')], outputs: [], params: [{ id: 'event', label: 'Event', kind: 'select', options: 'event', default: '' }, { id: 'text', label: 'Message (optional)', kind: 'text', default: '', optional: true }, mode] },
];
export const NODE_TYPES = NODE_DEFS.map((d) => d.type);
export const nodeDef = (type: string) => NODE_DEFS.find((d) => d.type === type);

/** What a game exposes to graphs. */
export interface GameHooks {
  stepLabel: string;
  signals: readonly { id: string; label: string }[];
  actions: readonly { id: string; label: string }[];
  resources: readonly { id: string; label: string }[];
  environment: readonly { id: string; label: string; unit: string }[];
  events: readonly { id: string; label: string }[];
  effects: readonly NonNullable<NodeDef['effect']>[];
}

export const GRAPH_LIMITS = { nodes: 64, edges: 128, variables: 16, objectives: 8, textLength: 80 } as const;
