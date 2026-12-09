// Static data-mode support: which modes a Market Object (and a game spec) can actually be resolved in,
// derived from the metric catalog — so the UI never offers a mode that can only end in "unavailable".
import type { GameSpec } from '../../spec/schema.ts';
import { builtinObject } from './builtins.ts';
import { metricCatalog, type Mode } from './catalog.ts';
import { compileLegacyRule } from './legacy.ts';
import type { MarketObject, TransformNode } from './schema.ts';

const ALL_MODES: readonly Mode[] = ['live', 'historical', 'sandbox'];
const intersect = (a: readonly Mode[], b: readonly Mode[]) => a.filter((m) => b.includes(m));
const union = (a: readonly Mode[], b: readonly Mode[]) => ALL_MODES.filter((m) => a.includes(m) || b.includes(m));

/** Modes in which a transform tree can produce a value. */
export function transformModes(n: TransformNode): readonly Mode[] {
  switch (n.op) {
    case 'metric': {
      // MOD-recorded observations exist only from live polling (sandbox synthesizes them).
      if (n.source.dataset === 'recorded') return ['live', 'sandbox'];
      const def = metricCatalog.find((m) => m.dataset === n.source.dataset && m.id === n.metric);
      return def ? def.modes : ['live', 'sandbox'];
    }
    case 'const': return ALL_MODES;
    case 'relative': return intersect(transformModes(n.a), transformModes(n.b));
    case 'weighted': {
      const parts = n.inputs.map((i) => transformModes(i.input));
      // `renormalize` tolerates missing components: available if any component is.
      return n.missing === 'renormalize' ? parts.reduce(union, [] as readonly Mode[]) : parts.reduce(intersect, ALL_MODES);
    }
    default: return 'input' in n ? transformModes(n.input) : ALL_MODES;
  }
}
export const objectModes = (o: MarketObject): readonly Mode[] => {
  const m = transformModes(o.transform);
  // A declared historical proxy makes the object available in historical mode.
  return o.historicalProxy && !m.includes('historical') && transformModes(o.historicalProxy.transform).includes('historical') ? ALL_MODES.filter((x) => x === 'historical' || m.includes(x)) : m;
};

export interface ModeBlocker { target: string; source: string }
/**
 * Bindings of a spec that cannot be resolved in `mode` (e.g. live-only Solana pool samples in historical mode).
 * Rules-graph market inputs are included. Empty list ⇒ the mode is fully supported.
 */
export function modeBlockers(spec: GameSpec, mode: Mode): ModeBlocker[] {
  const lookup = (id: string) => builtinObject(id) ?? spec.objects?.find((o) => o.id === id);
  const out: ModeBlocker[] = [];
  for (const r of spec.rules) {
    const obj = 'object' in r ? lookup(r.object) : (() => { const c = compileLegacyRule(r, `rule.${r.target}`); return 'object' in c ? c.object : undefined; })();
    if (obj && !objectModes(obj).includes(mode)) out.push({ target: r.target, source: obj.name });
  }
  for (const n of spec.graph?.nodes ?? []) {
    if (n.type !== 'market' && n.type !== 'marketChange') continue;
    const obj = lookup(String(n.params.object));
    if (obj && !objectModes(obj).includes(mode)) out.push({ target: `graph:${n.id}`, source: obj.name });
  }
  return out;
}
