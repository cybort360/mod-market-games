import type { GameSpec } from '../../spec/schema.ts';
/** Compiler issues use IDs; schema issues use array indexes. Edge issues point to their target. */
export function validationNode(spec: GameSpec, path: string): string | null {
  const match = /^graph\.(nodes|edges)\.([^.]+)/.exec(path);
  if (!match) return null;
  const key = match[2]!;
  const list = match[1] === 'nodes' ? spec.graph?.nodes : spec.graph?.edges;
  const item = /^\d+$/.test(key) ? list?.[Number(key)] : list?.find(x => x.id === key);
  if (!item) return null;
  const id = 'to' in item ? item.to.node : item.id;
  return spec.graph?.nodes.some(n => n.id === id) ? id : null;
}
