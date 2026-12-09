// Reusable node groups: a creator saves a selection of nodes (with the connections between them)
// under a name and inserts copies into any project. Stored on this device only; inserted nodes are
// ordinary graph nodes, so specs and the save format don't change.
import * as z from 'zod';
import { edgeSchema, nodeSchema, type Graph } from '../../game/graph/model.ts';
import { nextId } from './options.ts';

const KEY = 'mod.studio.groups.v1';
const groupSchema = z.object({ id: z.string().max(40), name: z.string().trim().min(1).max(40), game: z.string().max(20), savedAt: z.string().max(40), nodes: z.array(nodeSchema).min(1).max(32), edges: z.array(edgeSchema).max(64) });
export type NodeGroup = z.infer<typeof groupSchema>;

/** Reads saved groups, dropping any entry that no longer parses (hand edits, older formats). */
export function listGroups(): NodeGroup[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw.flatMap((g) => { const r = groupSchema.safeParse(g); return r.success ? [r.data] : []; }) : [];
  } catch { return []; }
}
const write = (gs: NodeGroup[]) => { try { localStorage.setItem(KEY, JSON.stringify(gs)); return true; } catch { return false; } };

/** Saves the selected nodes and only the connections between them. Positions are stored relative to the group's top-left node. */
export function saveGroup(name: string, game: string, graph: Graph, selected: readonly string[]): NodeGroup | null {
  const nodes = graph.nodes.filter((n) => selected.includes(n.id));
  if (!nodes.length || !name.trim()) return null;
  const x0 = Math.min(...nodes.map((n) => n.position.x)), y0 = Math.min(...nodes.map((n) => n.position.y));
  const g: NodeGroup = {
    id: `g${Date.now().toString(36)}`, name: name.trim().slice(0, 40), game, savedAt: new Date().toISOString(),
    nodes: nodes.map((n) => ({ ...structuredClone(n), position: { x: n.position.x - x0, y: n.position.y - y0 } })),
    edges: graph.edges.filter((e) => selected.includes(e.from.node) && selected.includes(e.to.node)).map((e) => structuredClone(e)),
  };
  const r = groupSchema.safeParse(g);
  if (!r.success) return null;
  return write([r.data, ...listGroups().filter((x) => x.name !== r.data.name)].slice(0, 40)) ? r.data : null;
}

export function deleteGroup(id: string): void { write(listGroups().filter((g) => g.id !== id)); }

/** Copies of the group's nodes and edges with fresh ids that don't collide with the graph, placed at `at`. */
export function instantiateGroup(g: NodeGroup, graph: Graph, at: { x: number; y: number }): { nodes: Graph['nodes']; edges: Graph['edges']; ids: string[] } {
  const taken = new Set(graph.nodes.map((n) => n.id)), map = new Map<string, string>();
  const nodes = g.nodes.map((n) => { const id = nextId(n.type.slice(0, 4), taken); taken.add(id); map.set(n.id, id); return { ...structuredClone(n), id, position: { x: Math.round(at.x + n.position.x), y: Math.round(at.y + n.position.y) } }; });
  const etaken = new Set(graph.edges.map((e) => e.id));
  const edges = g.edges.map((e) => { const id = nextId('e', etaken); etaken.add(id); return { id, from: { ...e.from, node: map.get(e.from.node)! }, to: { ...e.to, node: map.get(e.to.node)! } }; });
  return { nodes, edges, ids: [...map.values()] };
}
