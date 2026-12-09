import { nodeDef, NODE_DEFS, type ParamDef } from '../../game/graph/catalog.ts';
import { gameRegistry } from '../../game/registry.ts';
import { builtinObjects } from '../../market/sdk/builtins.ts';
import type { GameSpec } from '../../spec/schema.ts';
import type { GraphNode } from '../../game/graph/model.ts';

export type Option = readonly [value: string, label: string];

/** Choices for select parameters, derived from the game hooks and the project's own content. */
export function paramOptions(spec: GameSpec, p: ParamDef): Option[] {
  if (Array.isArray(p.options)) return (p.options as readonly string[]).map((o) => [o, o] as const);
  const h = gameRegistry[spec.game].hooks;
  switch (p.options) {
    case 'market': return [...builtinObjects.map((o) => [o.id, o.name] as const), ...(spec.objects ?? []).map((o) => [o.id, `Custom: ${o.name}`] as const)];
    case 'signal': return h.signals.map((s) => [s.id, s.label] as const);
    case 'variable': return (spec.variables ?? []).map((v) => [v.id, v.label] as const);
    case 'objective': return (spec.objectives ?? []).map((o) => [o.id, o.label] as const);
    case 'action': return h.actions.map((a) => [a.id, a.label] as const);
    case 'resource': return [...h.resources.map((r) => [r.id, r.label] as const), ...(spec.variables ?? []).filter((v) => v.kind === 'resource').map((v) => [`var:${v.id}`, `Custom: ${v.label}`] as const)];
    case 'environment': return h.environment.map((e) => [e.id, e.label] as const);
    case 'event': return h.events.map((e) => [e.id, e.label] as const);
    default: return [];
  }
}

/** Node types this game supports (actions/outputs need a matching effect hook). */
export function supportedNodes(spec: GameSpec) {
  const fx = gameRegistry[spec.game].hooks.effects;
  return NODE_DEFS.filter((d) => !d.effect || fx.includes(d.effect));
}

/** New node with valid defaults for this project. */
export function newNode(spec: GameSpec, type: string, id: string, position: { x: number; y: number }, overrides: Record<string, number | string> = {}): GraphNode {
  const def = nodeDef(type)!;
  const params: Record<string, number | string> = {};
  for (const p of def.params) {
    if (p.kind === 'select') { const opts = paramOptions(spec, p); params[p.id] = opts.some((o) => o[0] === p.default) ? p.default : opts[0]?.[0] ?? String(p.default); }
    else params[p.id] = p.default;
  }
  return { id, type, params: { ...params, ...overrides }, position };
}

export function summary(spec: GameSpec, n: GraphNode): string {
  const def = nodeDef(n.type);
  if (!def) return '';
  return def.params.map((p) => {
    const v = n.params[p.id];
    if (p.kind === 'select') { const o = paramOptions(spec, p).find((x) => x[0] === v); return o ? o[1] : String(v ?? ''); }
    return `${p.label}: ${v}`;
  }).join(' · ');
}

export function nextId(prefix: string, taken: Iterable<string>): string {
  const t = new Set(taken);
  for (let i = 1; ; i++) if (!t.has(`${prefix}${i}`)) return `${prefix}${i}`;
}
