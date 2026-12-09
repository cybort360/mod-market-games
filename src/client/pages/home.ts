import { templates } from '../../spec/templates.ts';
import { I, icon } from '../icons.ts';
import type { GameSpec } from '../../spec/schema.ts';
import type { Scenario } from '../../market/types.ts';
import { gameRegistry } from '../../game/registry.ts';
import { api, type GameCard, type Publication } from '../api.ts';
import { cover, heroScene } from '../art.ts';
import { esc, fmt, h } from '../ui.ts';
import { progress } from '../game/storage.ts';
import { grid, skeletonGrid } from '../platform.ts';

const KIND: Record<GameSpec['game'], string> = { city: 'City builder', arcade: 'Arcade flyer', wars: 'Territory strategy' };
const CATEGORIES = ['strategy', 'economy', 'arcade', 'survival', 'territory', 'challenge', 'casual'];
const PITCH: Record<GameSpec['game'], string> = {
  city: 'Build a harbour city through a year of market weather. Real activity sets production and storms; your zoning decides whether it thrives.',
  arcade: 'Fly a ship through a debris field shaped by on-chain liquidity. Thin markets make dense, dangerous courses.',
  wars: 'Lead a faction across a contested map. Each narrative’s market strength funds its armies; your orders win the territory.',
};

/** A community publication (quick publish) — keeps the verified-creator marker. */
function publishedCard(entry: Publication): string {
  const s = entry.spec;
  const by = entry.owner ? `By ${esc(entry.owner.displayName)} <span class="tag live" title="Signed-in creator account">verified</span>` : `By ${esc(s.author)}`;
  return `<article class="gamecard" ${s.appearance?.accent ? `style="--accent:${esc(s.appearance.accent)}"` : ''}><a class="cover" href="/mod/p/${esc(entry.id)}" tabindex="-1" aria-hidden="true">${s.appearance?.cover ? `<img loading="lazy" decoding="async" src="${esc(s.appearance.cover)}" alt="">` : cover(s)}<span class="playchip">${icon(I.play, { size: 14 })} Play</span></a>
    <div class="meta"><span class="kicker">Community version · ${esc(gameRegistry[s.game].title)}</span><h3><a href="/mod/p/${esc(entry.id)}">${esc(s.title)}</a></h3><span class="byline">${by}</span><div class="row"><a class="button small" href="/mod/p/${esc(entry.id)}">Play</a><a class="button small secondary" href="/mod/studio?remix=${esc(entry.id)}">Remix</a></div></div></article>`;
}

function flagship(s: GameSpec, i: number): string {
  const p = progress.of(s.game);
  return `<article class="flagship" data-identity="${s.game}"><a class="cover" href="/mod/play/${i}" tabindex="-1" aria-hidden="true">${cover(s)}</a>
    <div class="body"><span class="flag-kind">${esc(KIND[s.game])}</span><h3>${esc(s.title)}</h3><p>${esc(PITCH[s.game])}</p>
      <small>${p.plays ? `On this device you’ve played ${p.plays}, won ${p.wins}, best score ${p.best}` : 'Free to play, no account needed'}</small>
      <div class="row"><a class="button amber" href="/mod/play/${i}">${icon(I.play)} Play</a><a class="button secondary" href="/mod/studio?template=${i}">${icon(I.remix)} Remix in Studio</a></div></div></article>`;
}

const WORKFLOW_SVG = `<svg viewBox="0 0 610 300" role="img" aria-label="A rules graph: a market reading feeds a range map, which sets debris density in the game">
  <defs><pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#262a36"/></pattern></defs>
  <rect width="610" height="300" fill="#0e0f15"/><rect width="610" height="300" fill="url(#dots)"/>
  <path d="M184 92C230 92 222 150 268 150" stroke="#7fb6ff" stroke-width="2" fill="none"/>
  <path d="M428 150C448 150 440 196 456 196" stroke="#7fb6ff" stroke-width="2" fill="none"/><circle cx="456" cy="196" r="4" fill="#7fb6ff"/><circle cx="428" cy="150" r="4" fill="#7fb6ff"/><circle cx="184" cy="92" r="4" fill="#7fb6ff"/><circle cx="268" cy="150" r="4" fill="#7fb6ff"/><circle cx="184" cy="220" r="4" fill="#f5a524"/><circle cx="456" cy="220" r="4" fill="#f5a524"/>
  <path d="M184 220C300 250 380 220 456 220" stroke="#f5a524" stroke-width="2" fill="none"/>
  ${[[24, 60, '#7fb6ff', 'Market object', 'Trending-pool liquidity', 'Σ reserve, USD'], [24, 188, '#f5a524', 'Logic', 'Storm warning', 'when change < −8%'], [268, 118, '#7fd6c2', 'Transform', 'Range map', 'log $0.3M–300M → 90–20'], [456, 176, '#a08fff', 'Output', 'Debris density', '']].map(([x, y, c, cat, label, sub]) => `<g transform="translate(${x} ${y})"><rect width="${cat === 'Output' ? 140 : 160}" height="64" rx="7" fill="#1a1d27" stroke="#353a49"/><rect width="${cat === 'Output' ? 140 : 160}" height="3" rx="1.5" fill="${c}"/><text x="10" y="22" fill="#f3f1fa" font-family="system-ui,sans-serif" font-size="12" font-weight="700">${label}</text><text x="10" y="38" fill="${c}" font-family="system-ui,sans-serif" font-size="9.5" font-weight="600">${cat}</text>${sub ? `<text x="10" y="54" fill="#9a9db0" font-family="ui-monospace,monospace" font-size="10">${sub}</text>` : ''}</g>`).join('')}
</svg>`;

/** Live "signal → rule → world" stage: resolves the real Volatility template against sandbox scenarios. */
async function signalDemo(el: HTMLElement): Promise<void> {
  const spec = templates[1]!;
  let seq = 0;
  const run = async (scenario: Scenario) => {
    const mine = ++seq; // only the latest request may render (responses can arrive out of order)
    el.querySelectorAll<HTMLButtonElement>('[data-scn]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scn === scenario)));
    el.removeAttribute('data-ready');
    try {
      const r = await api.resolve(spec, { mode: 'sandbox', scenario, seed: 7 } as never);
      if (mine !== seq) return;
      const b = r.bindings.find((x) => x.target === 'density');
      const density = Math.round(r.params.density ?? 50);
      h(el, '#sig-in').textContent = fmt(b?.reading.raw ?? null, 'USD');
      h(el, '#sig-out').textContent = String(density);
      h(el, '#sig-view').innerHTML = heroScene(density, 7);
      el.dataset.ready = scenario;
    } catch (e) {
      if (mine !== seq) return;
      h(el, '#sig-src').innerHTML = `<span class="error">Couldn’t resolve the scenario: ${esc((e as Error).message)}</span>`;
    }
  };
  el.querySelectorAll<HTMLButtonElement>('[data-scn]').forEach((b) => (b.onclick = () => void run(b.dataset.scn as Scenario)));
  await run('normal');
}

const STAGE = `<section class="stage" id="signal" aria-label="A market reshaping a game">
  <div class="stage-art" id="sig-view">${heroScene(50, 7)}</div>
  <div class="stage-copy"><h1>The market is your game engine.</h1><p class="lede">Play games whose worlds are built from market data, then build your own in a visual rules editor. No account or wallet needed to play.</p>
    <div class="hero-actions"><a class="button big" href="#originals">Play the originals</a><a class="button big secondary" href="/mod/demo">Change a rule. Play the difference.</a></div></div>
  <div class="stage-bar"><div class="stage-switch"><span>Try a market</span><div class="seg" role="group" aria-label="Market scenario">${(['quiet', 'normal', 'storm'] as const).map((s) => `<button type="button" data-scn="${s}" aria-pressed="${s === 'normal'}">${s[0]!.toUpperCase() + s.slice(1)}</button>`).join('')}</div></div>
    <p class="chain" aria-live="polite"><span><strong id="sig-in">—</strong> Solana pool liquidity</span><span class="chain-arrow" aria-hidden="true">${icon(I.flow, { size: 18 })}</span><span>Range map on a log scale</span><span class="chain-arrow" aria-hidden="true">${icon(I.flow, { size: 18 })}</span><span><strong id="sig-out" class="gold">—</strong> debris density</span><small id="sig-src">Sandbox scenario data: synthetic and labelled, never shown as live.</small></p>
    <a class="button small amber" href="/mod/play/1">${icon(I.play, { size: 14 })} Fly this course</a></div>
</section>`;

function featured(list: GameCard[]): string {
  if (!list.length) return '';
  const main = list[0]!, rest = list.slice(1, 4);
  const art = (g: GameCard) => (g.cover ? `<img loading="lazy" decoding="async" src="${esc(g.cover)}" alt="">` : cover({ game: g.archetype as 'city' }));
  return `<section class="section featured" id="featured" aria-label="Featured"><div class="feature-main" ${main.accent ? `style="--accent:${esc(main.accent)}"` : ''}><div class="cover">${art(main)}</div><div class="scrim"><span class="kicker">${main.featured ? 'Featured' : 'Trending'} · ${esc(gameRegistry[main.archetype as 'city']?.title ?? main.archetype)}</span><h2>${esc(main.title)}</h2>${main.tagline ? `<p>${esc(main.tagline)}</p>` : `<p class="clamp">${esc(main.description)}</p>`}<div class="row"><a class="button big" href="/mod/g/${esc(main.slug)}">View game</a>${main.currentVersion ? `<a class="button secondary big" href="/mod/p/${esc(main.currentVersion)}">${icon(I.play)} Play now</a>` : ''}</div></div></div>
    <div class="feature-side">${rest.map((g) => `<a href="/mod/g/${esc(g.slug)}"><span class="cover">${art(g)}</span><span><b>${esc(g.title)}</b><small>${esc(g.owner?.displayName ?? 'Former creator')} · ${g.stats.plays} ${g.stats.plays === 1 ? 'play' : 'plays'}</small></span></a>`).join('')}</div></section>`;
}

/** Landing + discovery. Searching shows results only; otherwise the landing, then real discovery sections. */
export async function home(main: HTMLElement): Promise<void> {
  const cfg = await api.config().catch(() => null);
  const q = new URLSearchParams(location.search);
  const searching = q.has('q') || q.has('category') || q.has('archetype') || q.has('sort');
  const hero = STAGE;
  const search = `<form class="panel searchbar" id="search" role="search"><label>Search<input name="q" value="${esc(q.get('q') ?? '')}" placeholder="Title or tag" aria-label="Search games"></label><label>Category<select name="category"><option value="">All</option>${CATEGORIES.map((c) => `<option ${q.get('category') === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label><label>Game type<select name="archetype"><option value="">All</option>${(['city', 'arcade', 'wars'] as const).map((a) => `<option value="${a}" ${q.get('archetype') === a ? 'selected' : ''}>${gameRegistry[a].title}</option>`).join('')}</select></label><label>Sort<select name="sort">${['new', 'trending', 'rating', 'plays'].map((x) => `<option ${q.get('sort') === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label><button>Search</button>${searching ? '<a class="button secondary" href="/mod">Clear</a>' : ''}</form>`;
  const originals = `<section id="originals" class="section"><div class="section-head lead"><h2>Three originals, three worlds</h2><p>Each one reads different market signals. Play them, then open any of them in the studio and make it yours.</p></div><div class="flagships">${templates.map((s, i) => flagship(s, i)).join('')}</div></section>`;
  const workflow = `<section class="section workflow"><div class="workflow-canvas">${WORKFLOW_SVG}</div><div class="stack"><h2>Make one in an afternoon</h2><p class="muted">No code and no scripts. You connect market signals to game rules on a canvas.</p><ol><li><span><b>Start from a game type</b><span class="muted">City builder, arcade flyer or territory strategy.</span></span></li><li><span><b>Bind market objects</b><span class="muted">Pick a documented signal — SOL volatility, pool liquidity, sector momentum.</span></span></li><li><span><b>Wire the rules</b><span class="muted">Connect nodes on a canvas. No code, no scripts; every node is validated.</span></span></li><li><span><b>Test and publish</b><span class="muted">Preview with live or sandbox data, then publish a versioned game with its own page.</span></span></li></ol><div class="row"><a class="button" href="/mod/studio">Open MOD Studio</a><a class="button secondary" href="/mod/market">Browse market objects</a></div></div></section>`;
  const dailies = `<section class="section"><div class="section-head lead"><h2>Today’s challenges</h2><p>Everyone gets the same market inputs and seed. Scores are verified by replaying your moves on the server.</p></div><div class="dailies">${templates.map((t) => { const p = progress.of(t.game); return `<article class="daily" data-identity="${t.game}"><b>${esc(gameRegistry[t.game].title)}</b><small>${p.plays ? `On this device: ${p.plays} played, ${p.wins} won, best ${p.best}` : 'Same market, same seed, for everyone today'}</small><a class="button secondary" href="/mod/daily/${t.game}">Play today’s challenge</a></article>`; }).join('')}</div></section>`;
  const quick = `<section class="section"><div class="section-head lead"><h2>Published creations</h2><p>The latest quick publishes on this server.</p></div><div id="community" class="grid">${skeletonGrid(4)}</div></section>`;
  main.innerHTML = `${searching ? '' : hero + originals}${cfg?.community ? search : ''}<div id="discover"></div>${searching ? '' : workflow + dailies + quick}`;
  const sig = main.querySelector<HTMLElement>('#signal');
  if (sig) void signalDemo(sig);
  main.querySelector<HTMLFormElement>('#search')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = new FormData(e.target as HTMLFormElement), p = new URLSearchParams();
    for (const [k, v] of d) if (String(v)) p.set(k, String(v));
    location.href = `/mod?${p}`;
  });
  const disc = h(main, '#discover');
  if (!cfg?.community) disc.innerHTML = searching ? '<div class="notice">Search needs the PostgreSQL deployment; this server uses local file storage.</div>' : '';
  else if (searching) {
    const p: Record<string, string> = {};
    for (const [k, v] of q) if (v) p[k] = v;
    disc.innerHTML = `<section class="section"><div class="grid">${skeletonGrid(8)}</div></section>`;
    try {
      const r = await api.search(p);
      disc.innerHTML = `<section class="section"><div class="section-head"><h2>Results</h2><small>${r.results.length} game${r.results.length === 1 ? '' : 's'}</small></div>${grid(r.results, 'No games match that search. Try a different word or clear the filters.')}</section>`;
    } catch (e) { disc.innerHTML = `<div class="notice error">Search failed: ${esc((e as Error).message)}</div>`; }
  } else {
    disc.innerHTML = `<section class="section"><div class="grid">${skeletonGrid(4)}</div></section>`;
    try {
      const d = await api.discover();
      const sec = (id: string, title: string, list: GameCard[], empty: string, note = '') => `<section class="section" id="${id}"><div class="section-head"><div><h2>${title}</h2>${note ? `<small>${note}</small>` : ''}</div></div>${grid(list, empty)}</section>`;
      const lead = d.featured.length ? d.featured : d.trending.length ? d.trending : d.recent;
      disc.innerHTML = [
        featured(lead),
        d.editorPicks.length ? sec('picks', 'Editor picks', d.editorPicks, '') : '',
        d.recommendationBasis ? sec('recommended', 'Recommended for you', d.recommended, 'Play or favourite a few games, or follow creators, to get recommendations.', esc(d.recommendationBasis)) : '',
        sec('trending', 'Trending this week', d.trending, 'No plays recorded this week yet. Play something and it will show up here.', 'Ranked by recorded play sessions in the last 7 days.'),
        sec('recent', 'Recently published', d.recent, 'Nothing published yet. Create the first game in MOD Studio.'),
        d.categories.length ? `<section class="section"><div class="section-head"><h2>Browse by category</h2></div><div class="chips">${d.categories.map((c) => `<a class="tag" href="/mod?category=${esc(c.category)}">${esc(c.category)} <span class="muted">${c.n}</span></a>`).join('')}</div></section>` : '',
      ].join('');
    } catch (e) { disc.innerHTML = `<div class="notice error">Discovery is unavailable right now: ${esc((e as Error).message)}. The originals below still work.</div>`; }
  }
  const community = main.querySelector('#community');
  if (community) {
    try {
      const items = await api.publications();
      community.innerHTML = items.length ? items.slice(0, 12).map(publishedCard).join('') : '<div class="empty"><strong>Nothing published yet</strong><span>Create the first community experience in the studio.</span><a class="button" href="/mod/studio">Open MOD Studio</a></div>';
    } catch (e) { community.innerHTML = `<div class="notice error">Couldn’t load publications: ${esc((e as Error).message)}</div>`; }
  }
}
