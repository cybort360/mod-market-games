import type { GameSpec } from '../../spec/schema.ts';
export function objectReferences(spec: GameSpec, id: string): { label: string; node?: string }[] {
  return [
    ...spec.rules.flatMap((r, i) => 'object' in r && r.object === id ? [{ label: `Market binding ${i + 1}: ${r.target}` }] : []),
    ...(spec.graph?.nodes ?? []).filter(n => (n.type === 'market' || n.type === 'marketChange') && n.params.object === id).map(n => ({ label: `${n.type === 'marketChange' ? 'Market change' : 'Market Object'} node ${n.id}`, node: n.id })),
  ];
}
