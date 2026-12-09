import { GRAPH_LIMITS, nodeDef, type GameHooks, type PortType } from './catalog.ts';
import type { Graph, ObjectiveDef, Scene, VariableDef } from './model.ts';

export interface CompiledNode { id: string; type: string; params: Record<string, number | string>; inputs: Record<string, { node: string; port: string } | null> }
export interface CompiledMod {
  game: string;
  order: CompiledNode[];
  variables: VariableDef[];
  objectives: ObjectiveDef[];
  scene: Scene;
  /** Market Object ids the graph reads; resolved at session start into params `m:<id>`. */
  marketInputs: string[];
}
export interface GraphIssue { node?: string; edge?: string; message: string }

export interface CompileContext {
  game: string;
  hooks: GameHooks;
  variables: readonly VariableDef[];
  objectives: readonly ObjectiveDef[];
  marketObjects: readonly string[];
}

/**
 * Validates and compiles a rules graph: known node types, valid parameters, typed connections,
 * one edge per input, required inputs connected, no cycles, bounded size. Returns an execution order.
 */
export function compileGraph(graph: Graph, scene: Scene, ctx: CompileContext): { ok: true; mod: CompiledMod } | { ok: false; issues: GraphIssue[] } {
  const issues: GraphIssue[] = [];
  if (graph.nodes.length > GRAPH_LIMITS.nodes) issues.push({ message: `Graph has more than ${GRAPH_LIMITS.nodes} nodes` });
  if (graph.edges.length > GRAPH_LIMITS.edges) issues.push({ message: `Graph has more than ${GRAPH_LIMITS.edges} connections` });
  const byId = new Map<string, Graph['nodes'][number]>();
  for (const n of graph.nodes) { if (byId.has(n.id)) issues.push({ node: n.id, message: `Duplicate node id ${n.id}` }); byId.set(n.id, n); }
  const vars = new Set(ctx.variables.map((v) => v.id)), objs = new Set(ctx.objectives.map((o) => o.id));
  const options: Record<string, readonly string[]> = {
    market: ctx.marketObjects, signal: ctx.hooks.signals.map((s) => s.id), variable: [...vars], objective: [...objs],
    action: ctx.hooks.actions.map((a) => a.id), resource: [...ctx.hooks.resources.map((r) => r.id), ...ctx.variables.filter((v) => v.kind === 'resource').map((v) => `var:${v.id}`)],
    environment: ctx.hooks.environment.map((e) => e.id), event: ctx.hooks.events.map((e) => e.id),
  };
  const compiled = new Map<string, CompiledNode>();
  for (const n of graph.nodes) {
    const def = nodeDef(n.type);
    if (!def) { issues.push({ node: n.id, message: `Unknown node type "${n.type}"` }); continue; }
    if (def.effect && !ctx.hooks.effects.includes(def.effect)) issues.push({ node: n.id, message: `${def.label} is not supported by this game` });
    const params: Record<string, number | string> = {};
    for (const p of def.params) {
      const v = n.params[p.id] ?? p.default;
      if (p.kind === 'number' || p.kind === 'integer') {
        if (typeof v !== 'number' || !Number.isFinite(v)) { issues.push({ node: n.id, message: `${def.label}: ${p.label} must be a number` }); continue; }
        if (p.kind === 'integer' && !Number.isInteger(v)) issues.push({ node: n.id, message: `${def.label}: ${p.label} must be a whole number` });
        if ((p.min !== undefined && v < p.min) || (p.max !== undefined && v > p.max)) issues.push({ node: n.id, message: `${def.label}: ${p.label} must be between ${p.min} and ${p.max}` });
      } else if (p.kind === 'text') {
        if (typeof v !== 'string' || (!v.trim() && !p.optional)) issues.push({ node: n.id, message: `${def.label}: ${p.label} is required` });
      } else {
        const allowed = typeof p.options === 'string' ? options[p.options]! : p.options!;
        if (typeof v !== 'string' || !allowed.includes(v)) issues.push({ node: n.id, message: `${def.label}: choose a valid ${p.label.toLowerCase()}${allowed.length ? '' : ' (none available — create one first)'}` });
      }
      params[p.id] = v;
    }
    for (const k of Object.keys(n.params)) if (!def.params.some((p) => p.id === k)) issues.push({ node: n.id, message: `${def.label}: unknown parameter ${k}` });
    compiled.set(n.id, { id: n.id, type: n.type, params, inputs: Object.fromEntries(def.inputs.map((i) => [i.id, null])) });
  }
  const portType = (nodeId: string, port: string, dir: 'in' | 'out'): PortType | null => {
    const n = byId.get(nodeId); const def = n && nodeDef(n.type);
    return (dir === 'in' ? def?.inputs : def?.outputs)?.find((p) => p.id === port)?.type ?? null;
  };
  const adj = new Map<string, Set<string>>([...compiled.keys()].map((k) => [k, new Set<string>()]));
  for (const e of graph.edges) {
    const fromT = portType(e.from.node, e.from.port, 'out'), toT = portType(e.to.node, e.to.port, 'in');
    if (!fromT || !toT) { issues.push({ edge: e.id, message: `Connection ${e.id} uses an unknown node or port` }); continue; }
    if (fromT !== toT) { issues.push({ edge: e.id, message: `Cannot connect ${fromT} output to ${toT} input (${e.from.node}.${e.from.port} → ${e.to.node}.${e.to.port})` }); continue; }
    if (e.from.node === e.to.node) { issues.push({ edge: e.id, message: 'A node cannot connect to itself' }); continue; }
    const target = compiled.get(e.to.node)!;
    if (target.inputs[e.to.port]) { issues.push({ edge: e.id, message: `Input ${e.to.port} of ${e.to.node} already has a connection` }); continue; }
    target.inputs[e.to.port] = { node: e.from.node, port: e.from.port };
    adj.get(e.from.node)?.add(e.to.node);
  }
  for (const n of compiled.values()) {
    const def = nodeDef(n.type)!;
    for (const i of def.inputs) if (!i.optional && !n.inputs[i.id]) issues.push({ node: n.id, message: `${def.label}: connect the “${i.label}” input` });
  }
  // Kahn's algorithm: execution order + cycle detection.
  const indeg = new Map([...compiled.keys()].map((k) => [k, 0]));
  for (const s of adj.values()) for (const t of s) indeg.set(t, (indeg.get(t) ?? 0) + 1);
  const queue = [...compiled.keys()].filter((k) => indeg.get(k) === 0).sort();
  const order: CompiledNode[] = [];
  while (queue.length) {
    const k = queue.shift()!;
    order.push(compiled.get(k)!);
    for (const t of [...(adj.get(k) ?? [])].sort()) { indeg.set(t, indeg.get(t)! - 1); if (indeg.get(t) === 0) queue.push(t); }
  }
  if (order.length < compiled.size) {
    const cyc = [...compiled.keys()].filter((k) => !order.some((o) => o.id === k));
    issues.push({ message: `Cycle detected between nodes: ${cyc.join(', ')}. Rules must flow in one direction.` });
    for (const c of cyc) issues.push({ node: c, message: 'Part of a cycle' });
  }
  const depth = new Map<string, number>();
  for (const n of order) depth.set(n.id, 1 + Math.max(0, ...Object.values(n.inputs).filter(Boolean).map((i) => depth.get(i!.node) ?? 0)));
  if (Math.max(0, ...depth.values()) > 24) issues.push({ message: 'Graph is too deep (more than 24 nodes in a chain)' });
  for (const o of ctx.objectives) {
    if (o.source.type === 'variable' && !vars.has(o.source.id)) issues.push({ message: `Objective “${o.label}” refers to an unknown variable` });
    if (o.source.type === 'signal' && !options.signal!.includes(o.source.id)) issues.push({ message: `Objective “${o.label}” refers to an unknown game value` });
  }
  for (const v of ctx.variables) if (v.max < v.min || v.initial < v.min || v.initial > v.max) issues.push({ message: `Variable “${v.label}”: need min ≤ initial ≤ max` });
  if (issues.length) return { ok: false, issues };
  const marketInputs = [...new Set(order.filter((n) => n.type === 'market' || n.type === 'marketChange').map((n) => String(n.params.object)))];
  return { ok: true, mod: { game: ctx.game, order, variables: [...ctx.variables], objectives: [...ctx.objectives], scene, marketInputs } };
}
