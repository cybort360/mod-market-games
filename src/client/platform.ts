// Shared platform UI pieces (cards, stars, formatting). All user text is escaped.
import type { GameCard } from './api.ts';
import { I, icon, starRow } from './icons.ts';
import { cover } from './art.ts';
import { esc } from './ui.ts';

export const stars = (r: number | null, n: number) => (r === null ? '<span class="muted">No ratings yet</span>' : `<span title="${r} out of 5">${starRow(r)}</span> <small>${r.toFixed(1)} (${n})</small>`);
export const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function gameCard(g: GameCard): string {
  const art = g.cover ? `<img loading="lazy" decoding="async" src="${esc(g.cover)}" alt="">` : cover({ game: g.archetype as 'city' });
  const kind = { city: 'Market City', arcade: 'Volatility', wars: 'Narrative Wars' }[g.archetype] ?? g.archetype;
  return `<article class="gamecard" data-game="${esc(g.slug)}" ${g.accent ? `style="--accent:${esc(g.accent)}"` : ''}><a class="cover" href="/mod/g/${esc(g.slug)}" tabindex="-1" aria-hidden="true">${art}<span class="badges">${g.editorPick ? '<span class="tag">Editor pick</span>' : ''}${g.priceCents ? `<span class="tag price">${money(g.priceCents)}</span>` : ''}</span><span class="playchip" aria-hidden="true">View game</span></a>
    <div class="meta"><span class="kicker">${esc(g.category)} · ${esc(kind)}${g.remixOf ? ' · remix' : ''}</span><h3><a href="/mod/g/${esc(g.slug)}">${esc(g.title)}</a></h3>
    <span class="byline">${g.owner ? `by <a href="/mod/u/${esc(g.owner.handle)}">${esc(g.owner.displayName)}</a>` : 'by a former creator'}</span>
    <span class="facts">${g.stats.rating === null ? '<span>Not rated yet</span>' : `<span class="stars" aria-label="Rated ${g.stats.rating.toFixed(1)} of 5">${icon(I.star, { size: 13, cls: 'filled' })} <b>${g.stats.rating.toFixed(1)}</b></span>`}<span><b>${g.stats.plays}</b> ${g.stats.plays === 1 ? 'play' : 'plays'}</span><span><b>${g.stats.players}</b> ${g.stats.players === 1 ? 'player' : 'players'}</span></span></div></article>`;
}
export const skeletonGrid = (n: number) => Array.from({ length: n }, () => '<div class="stack" aria-hidden="true"><div class="skeleton skeleton-card" style="aspect-ratio:4/3"></div><div class="skeleton" style="width:70%"></div><div class="skeleton" style="width:45%"></div></div>').join('');
export const grid = (list: GameCard[], empty: string) => (list.length ? `<div class="grid">${list.map(gameCard).join('')}</div>` : `<div class="empty"><strong>${esc(empty)}</strong></div>`);
