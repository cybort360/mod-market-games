import { sessionImpact } from '../impact.ts';
import { templates } from '../../spec/templates.ts';
import { completeParams } from '../../game/runtime/session.ts';
import { gameRegistry } from '../../game/registry.ts';
import { modeBlockers } from '../../market/sdk/support.ts';
import { I, icon } from '../icons.ts';
import type { GameSpec } from '../../spec/schema.ts';
import { api, type Publication, type ModeOptions } from '../api.ts';
import { mountGame } from '../game/mount.ts';
import { attributionFor, bindingsList, modeControls, modeLabel, readModeControls, syncModeControls } from '../provenance.ts';
import { esc, h, THEME_ACCENT, accentFor } from '../ui.ts';

export async function player(main: HTMLElement, route: 'p' | 'play', id: string): Promise<void> {
  let entry: Publication | null = null;
  let spec: GameSpec;
  const preview = new URLSearchParams(location.search).get('preview');
  if (route === 'p') { entry = await api.publication(id, preview); spec = entry.spec; }
  else { const t = /^\d+$/.test(id) ? templates[Number(id)] : undefined; if (!t) throw new Error('Template not found'); spec = t; }
  const cfg = await api.config().catch(() => ({ liveConfigured: false, historicalAvailable: false, historyMaxDays: 365 }));
  const remix = entry ? `/mod/studio?remix=${entry.id}` : `/mod/studio?template=${Number(id)}`;
  const byline = entry?.owner ? `By ${esc(entry.owner.displayName)} <span class="tag live">verified</span>` : `By ${esc(spec.author)}`;
  main.innerHTML = `<div class="stack playpage"><div class="playhead"><div><div class="kicker">${entry ? 'Published version' : 'Studio original'}</div><h1>${esc(spec.title)}</h1><p class="lede">${esc(spec.description)}</p>${spec.appearance?.tagline ? `<p class="kicker">${esc(spec.appearance.tagline)}</p>` : ''}${spec.appearance?.cover ? `<img class="detailcover" src="${esc(spec.appearance.cover)}" alt="${esc(spec.title)} cover art">` : ''}<small>${byline}${entry ? ' · ' + esc(entry.createdAt.slice(0, 10)) : ''}</small>${entry?.parent ? ` · <a href="/mod/p/${esc(entry.parent)}"><u>Parent version</u></a>` : ''}</div><div class="row playhead-actions">${entry?.gameId ? `<a class="button secondary" href="/mod/g/${esc(entry.gameId)}" data-testid="game-page-link">Game page ${icon(I.external, { size: 14 })}</a>` : ''}<a class="button secondary" href="/mod/daily/${esc(spec.game)}">Today’s challenge</a><a class="button secondary" href="${esc(remix)}">Remix in Studio ${icon(I.external, { size: 14 })}</a></div></div><div class="panel stack databar"><div class="toolbar">${modeControls('', { live: cfg.liveConfigured, historical: cfg.historicalAvailable, historyMaxDays: cfg.historyMaxDays, historicalBlockers: modeBlockers(spec, 'historical'), replay: true })}<button id="refresh" class="secondary">Load market inputs</button><button id="challenge" class="secondary">Create challenge link</button></div><div id="status" class="notice" role="status"></div><div id="challenge-out"></div><details id="inputs"><summary>Market inputs and provenance</summary><div id="inputs-body"></div></details><small>Markets set this session’s environment once, at the start. Your decisions decide the score. A challenge link freezes inputs, seed and settings for every player.</small></div><div id="session-impact"></div><div id="experience"></div></div>`;
  const status = h(main, '#status'), experience = h(main, '#experience'), inputs = h(main, '#inputs-body');
  experience.style.setProperty('--accent', accentFor(spec));
  syncModeControls(main, '');
  let seq = 0, game: ReturnType<typeof mountGame> | null = null;
  async function load() {
    const current = ++seq;
    game?.dispose(); game = null;
    const mode: ModeOptions = readModeControls(main, '');
    status.className = 'notice';
    status.textContent = 'Resolving market inputs…';
    experience.innerHTML = '<div class="empty">Loading experience…</div>';
    h(main, '#session-impact').innerHTML = '';
    try {
      const windowDays = mode.mode === 'historical' ? Number((main.querySelector('#window') as HTMLSelectElement | null)?.value ?? 1) : 1;
      if (mode.mode === 'historical' && windowDays > 1) { await loadReplay(current, mode.asOf, windowDays); return; }
      const r = await api.resolve(spec, mode);
      if (seq !== current) return;
      const issues = r.bindings.filter((b) => b.value === null).length;
      status.innerHTML = `${esc(modeLabel(r.mode))} · resolved ${esc(r.resolvedAt.slice(11, 19))} UTC${issues ? ` · <b>${issues} input(s) unavailable</b>` : ''}${attributionFor(r.bindings.map((b) => b.reading))}`;
      if (issues) status.className = 'notice error';
      inputs.innerHTML = bindingsList(r.bindings);
      h(main, '#session-impact').innerHTML = sessionImpact(spec, r.bindings);
      // Platform games record real play sessions (start + result) for statistics and analytics.
      let playId: string | null = null;
      const tracking = entry?.gameId ? {
        onStart: () => { playId = null; api.startPlay(entry!.id, preview).then((p) => { playId = p.playId; }).catch(() => {}); },
        onEnd: (outcome: string, score: number, ms: number) => { if (playId) api.finishPlay(playId, outcome, score, ms).catch(() => {}); playId = null; },
      } : {};
      game = mountGame(experience, spec, r.params, { saveKey: `practice:${route}:${id}:${JSON.stringify(r.params)}`, ...tracking });
      if (game.defaulted.length) inputs.innerHTML += `<small class="muted">Unbound optional parameters use neutral design values (not market data): ${game.defaulted.map(esc).join(', ')}.</small>`;
    } catch (e) {
      if (seq !== current) return;
      status.className = 'notice error';
      status.textContent = (e as Error).message;
      inputs.innerHTML = '';
      experience.innerHTML = '<div class="empty">Unable to load market inputs for this mode. Live and historical modes never fall back to synthetic data — choose Sandbox to play with synthetic inputs.</div>';
    }
  }
  /** Historical replay: each month / turn / course segment uses the next real market day (looping in Endless). */
  async function loadReplay(current: number, end: string, days: number) {
    status.textContent = `Resolving ${days} market days from CoinGecko history…`;
    const tl = await api.timeline(spec, end, days);
    if (seq !== current) return;
    const def = gameRegistry[spec.game];
    const usable = tl.days.map((d) => ({ date: d.date, done: completeParams(def, d.params) })).filter((d) => d.done.params);
    const skipped = tl.days.length - usable.length;
    const proxies = [...new Set(tl.bindings.filter((b) => b.reading.proxy).map((b) => b.reading.proxy!.label))];
    status.innerHTML = `HISTORICAL REPLAY · CoinGecko daily data ${esc(tl.start)} → ${esc(tl.end)} · ${usable.length} market days, one per ${spec.game === 'city' ? 'month' : spec.game === 'wars' ? 'turn' : '1,500-unit course segment'}${skipped ? ` · <b>${skipped} day(s) skipped: required inputs missing</b>` : ''}${proxies.length ? ` · ${proxies.length} input(s) use labelled historical proxies` : ''}${attributionFor(tl.bindings.map((b) => b.reading))}`;
    h(main, '#session-impact').innerHTML = sessionImpact(spec, tl.bindings);
    inputs.innerHTML = `<small class="muted">Inputs on the last replay day (${esc(tl.end)}). Each day is resolved the same way.</small>${bindingsList(tl.bindings)}`;
    if (!usable.length) { status.className = 'notice error'; experience.innerHTML = '<div class="empty">No day in this window has every required input. Choose another window or mode.</div>'; return; }
    const timeline = usable.map((d) => ({ date: d.date, params: d.done.params! }));
    game = mountGame(experience, spec, timeline[0]!.params, { saveKey: `replay:${route}:${id}:${tl.start}:${tl.end}`, timeline });
  }
  for (const k of ['mode', 'scenario', 'asof', 'window']) if (main.querySelector(`#${k}`)) h<HTMLSelectElement>(main, `#${k}`).onchange = () => { syncModeControls(main, ''); void load(); };
  h<HTMLButtonElement>(main, '#refresh').onclick = () => void load();
  h<HTMLButtonElement>(main, '#challenge').onclick = async () => {
    const out = h(main, '#challenge-out');
    try {
      const c = await api.createGameChallenge(spec, readModeControls(main, ''), game?.play() ?? { difficulty: 'normal', options: {} });
      out.innerHTML = `<div class="notice good">Challenge locked · identical inputs, seed and settings for every player · <a class="challengelink" href="/mod/c/${esc(c.id)}"><u>Open challenge</u> ${icon(I.external, { size: 14 })}</a> · <small>hash ${esc(c.inputHash.slice(0, 12))}…</small></div>`;
    } catch (e) {
      out.innerHTML = `<div class="notice error">${esc((e as Error).message)}</div>`;
    }
  };
  await load();
}
