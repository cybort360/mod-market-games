import type { GameSpec } from '../../spec/schema.ts';
import { gameRegistry } from '../../game/registry.ts';
import { completeParams } from '../../game/runtime/session.ts';
import { compileSpecMod } from '../../spec/mod.ts';
import { esc } from '../ui.ts';
import { mountShell, type ShellOptions } from './shell.ts';

/** Fills unbound optional parameters with neutral design values and refuses to start if a required market input is missing. */
export function mountGame(el: HTMLElement, spec: GameSpec, resolved: Record<string, number | null>, extra: Partial<ShellOptions> = {}) {
  const def = gameRegistry[spec.game];
  const p = completeParams(def, resolved);
  const mod = compileSpecMod(spec);
  const missingInputs = (mod?.marketInputs ?? []).filter((id) => typeof resolved[`m:${id}`] !== 'number');
  if (missingInputs.length) p.missing.push(...missingInputs.map((id) => `rule input ${id}`));
  if (!p.params || missingInputs.length) {
    el.innerHTML = `<div class="notice error">A required market input is unavailable (${esc(p.missing.join(', '))}). Live and historical modes never substitute synthetic data — choose another mode or binding.</div>`;
    return { dispose: () => {}, play: () => ({ difficulty: 'normal', options: {} }), controller: () => null, defaulted: p.defaulted };
  }
  const shell = mountShell(el, { spec, params: p.params!, ...(mod ? { mod } : {}), saveKey: extra.saveKey ?? `practice:${spec.game}:${spec.title}`, ...extra });
  return { ...shell, defaulted: p.defaulted };
}
