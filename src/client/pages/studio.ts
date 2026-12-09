import type { PublicUser } from '../api.ts';
import { gameRegistry, GAME_IDS } from '../../game/registry.ts';
import { templates } from '../../spec/templates.ts';
import { EXAMPLES } from '../../spec/examples.ts';
import { cover } from '../art.ts';
import { esc } from '../ui.ts';
import { icon, I } from '../icons.ts';
import { projects } from '../studio/project.ts';
import { GAME_PITCH, editedAgo } from '../studio/home.ts';

/**
 * The studio start screen, painted as plain HTML the moment the route loads. It mirrors the React
 * start screen in `studio/App.tsx` exactly, so when the editor bundle (React + React Flow) arrives
 * React takes over the same layout with no visible jump. The static buttons do nothing until then.
 */
function startScreen(): string {
  let drafts: ReturnType<typeof projects.list> = [];
  try { drafts = projects.list(); } catch { /* storage unavailable: the React screen will say the same */ }
  const draftRows = drafts.map((p) => `<li class="draft"><button class="draft-open" aria-disabled="true"><span class="draft-cover" aria-hidden="true">${cover({ game: p.spec.game })}</span><span class="draft-text"><b>${esc(p.spec.title)}</b><small>${esc(gameRegistry[p.spec.game]?.title ?? '')} · edited ${esc(editedAgo(p.updatedAt))}${p.versions.length ? ` · ${p.versions.length} saved ${p.versions.length === 1 ? 'version' : 'versions'}` : ''}</small></span></button><div class="draft-actions"><button class="ghost small tb-icon" aria-disabled="true" aria-label="Duplicate">${icon(I.copy, { size: 16 })}</button><button class="ghost small tb-icon draft-delete" aria-disabled="true" aria-label="Delete">${icon(I.remove, { size: 16 })}</button></div></li>`).join('');
  const games = GAME_IDS.map((g) => `<article class="sh-game" data-identity="${g}"><span class="cover" aria-hidden="true">${cover({ game: g })}</span><div class="sh-game-text"><h4>${esc(gameRegistry[g].title)}</h4><p>${esc(GAME_PITCH[g])}</p></div><div class="sh-game-actions"><button class="small" aria-disabled="true">${icon(I.plus, { size: 15 })}Blank</button>${templates.some((t) => t.game === g) ? '<button class="secondary small" aria-disabled="true">From template</button>' : ''}</div></article>`).join('');
  const examples = EXAMPLES.map((x) => `<button class="example" aria-disabled="true"><span class="example-top"><b>${esc(x.title)}</b><span class="example-game">${esc(gameRegistry[x.game].title)}</span></span><small>${esc(x.teaches)}</small></button>`).join('');
  return `<div class="studio-home"><header class="sh-head"><div><h2>Studio</h2><p>Make a game that reacts to the market. Drafts save on this device as you work.</p></div><button class="secondary small" aria-disabled="true">Import spec…</button></header>
    <div class="notice warn studio-mobile-note">The studio is built for desktop screens (1024px and wider). You can browse and preview here, but editing the rules graph works best with a mouse and keyboard.</div>
    ${drafts.length ? `<section class="sh-section"><div class="sh-title"><h3>Your drafts</h3><small>${drafts.length} on this device</small></div><ul class="drafts">${draftRows}</ul></section>` : ''}
    <section class="studio-guide-start panel" aria-label="Guided first game"><div><h3>Your first market rule</h3><p>Change how Solana liquidity shapes a flight course, test with fixed seeds, then publish your version.</p></div><a class="button amber" href="/mod/studio?guided=liquidity">Start guided game</a></section>
    <section class="sh-section"><div class="sh-title"><h3>Start a new game</h3><small>Blank starts with only the required market settings. The template adds the full set.</small></div><div class="sh-games">${games}</div></section>
    <section class="sh-section"><div class="sh-title"><h3>Learn from an example</h3><small>Small projects that each show one rules pattern. Open one and change it.</small></div><div class="examples">${examples}</div></section></div>`;
}

/** MOD Studio: the visual workspace is a React app, code-split so other pages don't load it. */
export async function studio(main: HTMLElement, user: PublicUser | null): Promise<void> {
  main.classList.add('studio-page');
  main.innerHTML = startScreen();
  const { mountStudio } = await import('../studio/App.tsx');
  main.innerHTML = '';
  mountStudio(main, user);
}
