import * as z from 'zod';
import { GRAPH_LIMITS } from './catalog.ts';

// Creator-authored mod content stored in a spec (v4): variables, objectives, scene and rules graph.
const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/, 'letters, digits, _ or - (start with a letter, ≤ 32)');
const num = z.number().min(-1e9).max(1e9);
const text = (max: number) => z.string().trim().min(1).max(max);

export const variableSchema = z.object({
  id, label: text(40), kind: z.enum(['resource', 'variable']).default('variable'),
  initial: num.default(0), min: num.default(0), max: num.default(1000),
  perStep: num.default(0), display: z.enum(['counter', 'gauge', 'hidden']).default('counter'),
});
export const objectiveSchema = z.object({
  id, label: text(60), kind: z.enum(['victory', 'failure']).default('victory'),
  source: z.discriminatedUnion('type', [z.object({ type: z.literal('variable'), id }), z.object({ type: z.literal('signal'), id: z.string().max(40) })]),
  comparator: z.enum(['gte', 'lte']).default('gte'), target: num,
});
export const nodeSchema = z.object({
  id, type: z.string().max(32),
  params: z.record(z.string().max(32), z.union([z.number(), z.string().max(GRAPH_LIMITS.textLength)])).default({}),
  position: z.object({ x: z.number().min(-1e5).max(1e5), y: z.number().min(-1e5).max(1e5) }).default({ x: 0, y: 0 }),
});
export const edgeSchema = z.object({ id, from: z.object({ node: id, port: z.string().max(32) }), to: z.object({ node: id, port: z.string().max(32) }) });
export const graphSchema = z.object({ nodes: z.array(nodeSchema).max(GRAPH_LIMITS.nodes), edges: z.array(edgeSchema).max(GRAPH_LIMITS.edges) });
export const sceneSchema = z.object({
  objectiveMode: z.enum(['extend', 'replace']).default('extend'),
  startingCredits: z.number().int().min(0).max(100_000).optional(),
  turnLimit: z.number().int().min(5).max(120).optional(),
  targetPopulation: z.number().int().min(10).max(100_000).optional(),
  targetReserves: z.number().int().min(0).max(1_000_000).optional(),
  courseLength: z.number().int().min(1000).max(20_000).optional(),
  dominance: z.number().int().min(4).max(12).optional(),
});

export type VariableDef = z.infer<typeof variableSchema>;
export type ObjectiveDef = z.infer<typeof objectiveSchema>;
export type GraphNode = z.infer<typeof nodeSchema>;
export type GraphEdge = z.infer<typeof edgeSchema>;
export type Graph = z.infer<typeof graphSchema>;
export type Scene = z.infer<typeof sceneSchema>;
