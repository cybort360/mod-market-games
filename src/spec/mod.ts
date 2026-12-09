import { gameRegistry } from '../game/registry.ts';
import { compileGraph, type CompiledMod } from '../game/graph/compile.ts';
import { specObjectIds, type GameSpec } from './schema.ts';

/** Compiles a validated spec's studio content into runtime rules (undefined when the spec has none). */
export function compileSpecMod(spec: GameSpec): CompiledMod | undefined {
  if (!spec.graph?.nodes.length && !spec.variables?.length && !spec.objectives?.length && !spec.scene) return undefined;
  const r = compileGraph(spec.graph ?? { nodes: [], edges: [] }, spec.scene ?? { objectiveMode: 'extend' }, { game: spec.game, hooks: gameRegistry[spec.game].hooks, variables: spec.variables ?? [], objectives: spec.objectives ?? [], marketObjects: specObjectIds(spec) });
  if (!r.ok) throw new Error(`Invalid rules graph: ${r.issues[0]!.message}`);
  return r.mod;
}
