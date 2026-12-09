import * as z from 'zod';
import { METRIC_IDS } from '../market/metrics.ts';
import { GAME_IDS, gameRegistry, parameterDefinition, type GameId } from '../game/registry.ts';
import { AppError } from '../platform/errors.ts';
import { builtinObject, BUILTIN_IDS as BUILTIN_OBJECT_IDS } from '../market/sdk/builtins.ts';
import { marketObjectSchema } from '../market/sdk/schema.ts';
import { graphSchema, objectiveSchema, sceneSchema, variableSchema } from '../game/graph/model.ts';
import { GRAPH_LIMITS } from '../game/graph/catalog.ts';
import { compileGraph, type GraphIssue } from '../game/graph/compile.ts';

/**
 * Game specification schema — the single source of truth for what a creator can publish.
 * Isomorphic: the server validates publications with it, the studio validates drafts with it.
 *
 * Versions
 *   v1 (MOD v0.2): no `schemaVersion` field. Accepted on input and upgraded.
 *   v2 (MOD v0.3): identical shape plus `schemaVersion: 2`.
 *   v3 (MOD v0.4): a rule may instead bind a catalogued Market Object: {target, object, low, high}.
 *   v4 (current):  optional studio content — appearance, scene, variables, objectives, rules graph and
 *                  custom Market Objects. Every v1–v3 document is a valid v4 document.
 */
export const CURRENT_SCHEMA_VERSION = 4;
export const MAX_COVER_CHARS = 160_000;

const COVER = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
/** Cover images: PNG/JPEG/WebP data URLs only, checked by magic bytes; rendered via <img>, never as markup. */
export function validCover(v: string): boolean {
  const m = COVER.exec(v);
  if (!m) return false;
  let head: string;
  try { head = atob(m[2]!.slice(0, 24)); } catch { return false; }
  const b = [...head].map((c) => c.charCodeAt(0));
  if (m[1] === 'png') return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (m[1] === 'jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  return head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP';
}
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a #rrggbb colour');
export const THEMES = ['violet', 'amber', 'mint', 'blue'] as const;
export type Theme = (typeof THEMES)[number];

const text = (max: number) => z.string().trim().min(1, 'is required').max(max, `must be at most ${max} characters`);
const finite = z.number({ error: 'must be a finite number' }).min(-1e15).max(1e15);

/** Inline rule (spec v1+): one market metric, normalized over [min,max], mapped to [low,high]. */
export const inlineRuleSchema = z.object({
  target: z.string(),
  asset: text(100),
  metric: z.enum(METRIC_IDS),
  min: finite,
  max: finite,
  low: finite,
  high: finite,
});
/** Market Object rule (spec v3+): the object's normalized 0–1 value is mapped to [low,high]. */
export const objectRuleSchema = z.object({
  target: z.string(),
  object: z.string().max(64),
  low: finite,
  high: finite,
});
export const ruleSchema = z.union([objectRuleSchema, inlineRuleSchema]);

const specBody = {
  type: z.literal('mod', { error: 'must be "mod"' }),
  title: text(70),
  description: text(300),
  author: text(40),
  theme: z.enum(THEMES),
  game: z.enum(GAME_IDS),
  rules: z.array(ruleSchema).max(12),
  appearance: z.object({
    accent: color.optional(), background: color.optional(),
    cover: z.string().max(MAX_COVER_CHARS, 'cover image must be under ~115 KB').refine(validCover, 'cover must be a PNG, JPEG or WebP image').optional(),
    tagline: z.string().trim().max(80).optional(),
  }).optional(),
  scene: sceneSchema.optional(),
  variables: z.array(variableSchema).max(GRAPH_LIMITS.variables).optional(),
  objectives: z.array(objectiveSchema).max(GRAPH_LIMITS.objectives).optional(),
  graph: graphSchema.optional(),
  objects: z.array(marketObjectSchema).max(12).optional(),
};

/** All Market Object ids usable by a spec: built-ins plus its own custom objects. */
export function specObjectIds(spec: { objects?: { id: string }[] | undefined }): string[] {
  return [...BUILTIN_OBJECT_IDS, ...(spec.objects ?? []).map((o) => o.id)];
}

function refineRules(spec: { game: GameId; rules: z.infer<typeof ruleSchema>[]; objects?: z.infer<typeof marketObjectSchema>[] | undefined; graph?: z.infer<typeof graphSchema> | undefined; variables?: z.infer<typeof variableSchema>[] | undefined; objectives?: z.infer<typeof objectiveSchema>[] | undefined; scene?: z.infer<typeof sceneSchema> | undefined }, ctx: z.RefinementCtx): void {
  const def = gameRegistry[spec.game];
  const custom = new Set((spec.objects ?? []).map((o) => o.id));
  (spec.objects ?? []).forEach((o, i) => { if (builtinObject(o.id)) ctx.addIssue({ code: 'custom', path: ['objects', i, 'id'], message: 'collides with a built-in Market Object id' }); });
  if (custom.size !== (spec.objects ?? []).length) ctx.addIssue({ code: 'custom', path: ['objects'], message: 'custom Market Object ids must be unique' });
  const ids = (xs: { id: string }[] | undefined, path: string) => { if (xs && new Set(xs.map((x) => x.id)).size !== xs.length) ctx.addIssue({ code: 'custom', path: [path], message: 'ids must be unique' }); };
  ids(spec.variables, 'variables'); ids(spec.objectives, 'objectives');
  if (spec.graph || spec.objectives?.length || spec.variables?.length) {
    const r = compileGraph(spec.graph ?? { nodes: [], edges: [] }, spec.scene ?? { objectiveMode: 'extend' }, { game: spec.game, hooks: def.hooks, variables: spec.variables ?? [], objectives: spec.objectives ?? [], marketObjects: specObjectIds(spec) });
    if (!r.ok) for (const i of r.issues) ctx.addIssue({ code: 'custom', path: ['graph', ...(i.node ? ['nodes', i.node] : i.edge ? ['edges', i.edge] : [])], message: i.message });
  }
  const seen = new Set<string>();
  spec.rules.forEach((r, i) => {
    const param = parameterDefinition(spec.game, r.target);
    if (!param) {
      ctx.addIssue({ code: 'custom', path: ['rules', i, 'target'], message: `must be one of ${def.parameters.map((p) => p.id).join(', ')}` });
      return;
    }
    if (seen.has(r.target)) ctx.addIssue({ code: 'custom', path: ['rules', i, 'target'], message: 'is bound more than once' });
    seen.add(r.target);
    if ('object' in r) {
      if (!builtinObject(r.object) && !custom.has(r.object)) ctx.addIssue({ code: 'custom', path: ['rules', i, 'object'], message: 'is not a built-in or project Market Object' });
    } else if (r.max <= r.min) ctx.addIssue({ code: 'custom', path: ['rules', i, 'max'], message: 'input max must exceed min' });
    for (const k of ['low', 'high'] as const)
      if (r[k] < param.min || r[k] > param.max)
        ctx.addIssue({ code: 'custom', path: ['rules', i, k], message: `must be between ${param.min} and ${param.max} for ${param.label.toLowerCase()}` });
  });
  for (const p of def.parameters)
    if (p.required && !seen.has(p.id)) ctx.addIssue({ code: 'custom', path: ['rules'], message: `${p.label} requires a rule` });
}

export const specSchema = z.object({ schemaVersion: z.literal(CURRENT_SCHEMA_VERSION), ...specBody }).superRefine(refineRules);
export type GameSpec = z.infer<typeof specSchema>;
export type SpecRule = z.infer<typeof ruleSchema>;
export type InlineRule = z.infer<typeof inlineRuleSchema>;
export type ObjectRule = z.infer<typeof objectRuleSchema>;

/** Upgrades known older spec versions to the current shape. Unknown versions are rejected. */
export function upgradeSpec(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
  const v = (input as { schemaVersion?: unknown }).schemaVersion;
  // v1 → v2 → v3 → v4 are additive: older documents are valid newer documents.
  if (v === undefined || v === 1 || v === 2 || v === 3) return { ...(input as object), schemaVersion: CURRENT_SCHEMA_VERSION };
  return input;
}

export type SpecResult = { ok: true; spec: GameSpec } | { ok: false; issues: { path: string; message: string }[] };

export function checkSpec(input: unknown): SpecResult {
  if (!input || typeof input !== 'object') return { ok: false, issues: [{ path: '', message: 'Specification required' }] };
  const r = specSchema.safeParse(upgradeSpec(input));
  if (r.success) return { ok: true, spec: r.data };
  return { ok: false, issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) };
}

export type { GraphIssue };

/** Throws AppError(VALIDATION_FAILED) with field-level details. */
export function validateSpec(input: unknown): GameSpec {
  const r = checkSpec(input);
  if (r.ok) return r.spec;
  const first = r.issues[0]!;
  throw new AppError('VALIDATION_FAILED', `Invalid specification: ${first.path ? first.path + ' ' : ''}${first.message}`, { details: r.issues });
}
