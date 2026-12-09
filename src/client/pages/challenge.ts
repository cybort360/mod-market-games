import { gameRegistry } from '../../game/registry.ts';
import { api, type Challenge } from '../api.ts';
import { mountGame } from '../game/mount.ts';
import { attributionFor, modeLabel } from '../provenance.ts';
import { esc, fmt, h, THEME_ACCENT, accentFor } from '../ui.ts';

/** Plays a locked challenge (or today's daily): inputs, seed and settings come from the immutable capture. */
export async function challenge(main: HTMLElement, id: string, daily?: string): Promise<void> {
  const c: Challenge & { day?: string } = daily ? await api.daily(daily) : await api.challenge(id);
  const def = gameRegistry[c.spec.game];
  const readings = c.readings.map((r) => r.reading);
  const settings = [def.difficulties.find((d) => d.id === c.play.difficulty)?.label ?? c.play.difficulty, ...def.options.map((o) => `${o.label}: ${o.choices.find((x) => x.id === (c.play.options[o.id] ?? o.default))?.label}`)].join(' · ');
  main.innerHTML = `<div class="stack"><div><div class="kicker">${daily ? `Daily challenge, ${esc(c.day ?? '')}` : 'Locked challenge'}</div><h1>${esc(c.spec.title)}</h1><p class="lede">${esc(c.spec.description)}</p></div><div class="panel stack"><div class="notice" id="status">${esc(modeLabel(c.mode))} · locked ${esc(c.createdAt.replace('T', ' ').slice(0, 19))} UTC · ${esc(settings)} · input hash <code>${esc(c.inputHash.slice(0, 16))}…</code>${attributionFor(readings)}</div><ul class="bindings">${c.readings.map((r) => `<li><b>${esc(r.target)}</b> = ${fmt(r.value)} <small class="muted">(${esc(r.kind === 'object' ? r.reading.objectId : 'inline rule')}${r.reading.dataTimestamp ? ` · data ${esc(r.reading.dataTimestamp)}` : ''})</small>${c.raw ? ` · raw ${fmt(c.raw[r.target] ?? null, r.reading.unit)}` : ''}</li>`).join('')}</ul><small class="muted">Every player gets the same inputs, seed (${c.seed}) and settings. Scores are verified by replaying your inputs on the server. ${c.rawRetained ? `Raw provider values are kept until ${esc(c.rawExpiresAt ?? '')}.` : c.mode.mode === 'sandbox' ? 'Synthetic sandbox inputs.' : 'Raw provider values were deleted after the retention period; locked inputs remain.'}</small></div><div id="experience"></div></div>`;
  const ex = h(main, '#experience');
  ex.style.setProperty('--accent', accentFor(c.spec));
  mountGame(ex, c.spec, c.params, { challenge: { id: c.id, seed: c.seed, difficulty: c.play.difficulty, options: c.play.options } });
}
