import type { GameSpec } from '../spec/schema.ts';
import { parameterDefinition } from '../game/registry.ts';
import { builtinObject } from '../market/sdk/builtins.ts';
import type { Binding } from './api.ts';
import { esc } from './ui.ts';

/** Put the visible consequences beside the game, with methodology kept in the existing provenance details. */
export function sessionImpact(spec: GameSpec, bindings: Binding[]): string {
  const rows = bindings.flatMap((b) => {
    const p = parameterDefinition(spec.game, b.target);
    if (!p) return [];
    const source = builtinObject(b.objectId)?.name ?? spec.objects?.find((o) => o.id === b.objectId)?.name ?? p.marketRole;
    return [`<li><div><b>${esc(p.label)}</b><span>${b.value === null ? 'Unavailable' : b.value}</span></div><p>${esc(p.description)}</p><small>${esc(source)}</small></li>`];
  });
  return rows.length ? `<section class="session-impact" aria-label="How the market shapes this run"><h2>How the market shapes this run</h2><ul>${rows.join('')}</ul><p class="muted">These settings shape the environment. Your moves determine the result.</p></section>` : '';
}
