import type { GameSpec } from '../../spec/schema.ts';
import { I, icon } from '../icons.ts';
import { gameRegistry } from '../../game/registry.ts';
import type { GameStatus, Objective, ScoreSummary } from '../../game/runtime/types.ts';
import { api, ApiError } from '../api.ts';
import { renderers } from '../renderers/index.ts';
import { esc, h } from '../ui.ts';
import { createController, type Controller } from './controller.ts';
import { a11y, progress, saves } from './storage.ts';

export interface ShellOptions {
  spec: GameSpec;
  /** Compiled creator rules from the spec. */
  mod?: import('../../game/graph/compile.ts').CompiledMod;
  params: Record<string, number>;
  /** Historical replay: one completed parameter set per market day (periods advance through it). */
  timeline?: import('../../game/runtime/types.ts').MarketDay[];
  /** Practice runs pick a random seed; challenges fix seed, difficulty and options. */
  challenge?: { id: string; seed: number; difficulty: string; options: Record<string, string> };
  /** Studio testing: the first run uses this game seed instead of a random one. */
  seed?: number;
  /** Controlled comparisons keep seed, difficulty and options fixed, without leaderboard submission. */
  fixedSettings?: boolean;
  /** Embedded comparisons explain controls inline and keep the full tutorial available from Help. */
  tutorial?: 'auto' | 'on-request';
  saveKey: string;
  /** Platform play tracking: called when a run starts and when it ends. */
  onStart?: () => void;
  onEnd?: (outcome: 'won' | 'lost', score: number, durationMs: number) => void;
}

const randomSeed = () => (crypto.getRandomValues(new Uint32Array(1))[0]! >>> 0);

/** Generic game shell shared by all games: settings, tutorial, objectives, save/resume, game over, scoring. */
export function mountShell(el: HTMLElement, o: ShellOptions): { dispose: () => void; play: () => { difficulty: string; options: Record<string, string> }; controller: () => Controller } {
  const def = gameRegistry[o.spec.game];
  const locked = !!o.challenge;
  const fixed = locked || !!o.fixedSettings;
  const saveKey = o.challenge ? `challenge:${o.challenge.id}` : o.saveKey;
  let difficulty = o.challenge?.difficulty ?? 'normal';
  const options: Record<string, string> = Object.fromEntries(def.options.map((x) => [x.id, o.challenge?.options[x.id] ?? x.default]));
  const prefs = a11y.get();
  el.innerHTML = `<div class="shell ${o.spec.game} ${prefs.highContrast ? 'contrast' : ''}"><div class="toolbar shell-bar">
    <label>Difficulty<select id="g-difficulty" ${fixed ? 'disabled' : ''}>${def.difficulties.map((d) => `<option value="${d.id}" ${d.id === difficulty ? 'selected' : ''} ${!locked && !progress.unlocked(def.id, d.id) ? 'disabled' : ''}>${esc(d.label)}${!locked && !progress.unlocked(def.id, d.id) ? ' (win on Normal to unlock)' : ''}</option>`).join('')}</select></label>
    ${def.options.map((x) => `<label>${esc(x.label)}<select data-option="${x.id}" ${fixed ? 'disabled' : ''}>${x.choices.map((c) => `<option value="${c.id}" ${c.id === options[x.id] ? 'selected' : ''} title="${esc(c.description)}">${esc(c.label)}</option>`).join('')}</select></label>`).join('')}
    <button class="secondary" id="g-new">${locked ? 'Restart challenge' : o.fixedSettings ? 'Restart same course' : 'New game'}</button><button class="secondary" id="g-save">Save</button><button class="secondary" id="g-resume" hidden>Resume save</button><button class="secondary" id="g-help">How to play</button>
    <label class="check"><input type="checkbox" id="g-motion" ${prefs.reducedMotion ? 'checked' : ''}> Reduced motion</label><label class="check"><input type="checkbox" id="g-contrast" ${prefs.highContrast ? 'checked' : ''}> High contrast</label>
  </div><div class="shell-main"><div id="game-area" class="game-area"></div><aside class="panel stack objectives" aria-label="Objectives"><div class="kicker">Objectives</div><div id="g-objectives"></div><div class="sep"></div><div class="kicker">Score</div><div id="g-score" class="metric">0</div><small class="muted" id="g-difficulty-note"></small><div id="g-rules" ${o.mod ? '' : 'hidden'}><div class="sep"></div><div class="kicker">Creator rules</div><div id="g-hud"></div><details id="g-timeline-box"><summary>Rule timeline</summary><ol id="g-timeline" class="log"></ol></details></div></aside></div>
  <div id="g-overlay" class="overlay" hidden role="dialog" aria-modal="true"></div><div id="g-toast" class="notice" role="status" hidden></div></div>`;
  const area = h(el, '#game-area'), overlay = h(el, '#g-overlay'), toast = h(el, '#g-toast');
  let ctl: Controller, disposeRenderer = () => {}, unsub = () => {}, ended = false, startedAt = Date.now();

  const note = (t: string) => { toast.hidden = false; toast.textContent = t; };
  const base = (seed: number) => ({ game: def.id, rulesVersion: def.rulesVersion, params: o.params, seed, difficulty, options: { ...options }, ...(o.mod ? { mod: o.mod } : {}), ...(o.timeline?.length ? { timeline: o.timeline } : {}) });

  function start(seed: number, actions: unknown[] = []) {
    unsub(); disposeRenderer();
    ended = false; overlay.hidden = true; toast.hidden = true;
    startedAt = Date.now();
    o.onStart?.();
    ctl = createController(def, base(seed), actions);
    (el as HTMLElement & { __ctl?: Controller }).__ctl = ctl;
    disposeRenderer = renderers[o.spec.game].mount(area, ctl, { reducedMotion: a11y.get().reducedMotion, highContrast: a11y.get().highContrast, notify: note });
    unsub = ctl.subscribe(refresh);
    refresh();
  }

  function objectives(list: Objective[]) {
    return list.map((x) => `<div class="objective ${x.done ? 'done' : ''} ${x.kind}"><div class="row between"><small>${icon(x.kind === 'failure-guard' ? I.warn : x.done ? I.done : I.pending, { size: 14, label: x.kind === 'failure-guard' ? 'guard' : x.done ? 'done' : 'in progress' })}${esc(x.label)}</small><small>${Math.round(x.progress * 100)}%</small></div><div class="track"><div class="bar" style="width:${Math.round(x.progress * 100)}%"></div></div></div>`).join('');
  }

  function rulesPanel(st: { mod?: import('../../game/graph/runtime.ts').ModState }) {
    if (!o.mod || !st.mod) return;
    h(el, '#g-hud').innerHTML = st.mod.hud.map((x) => x.kind === 'gauge'
      ? `<div class="objective" data-hud="${esc(x.id)}"><div class="row between"><small>${esc(x.label)}</small><small>${Math.round(x.value * 10) / 10}</small></div><div class="track"><div class="bar" style="width:${Math.max(0, Math.min(100, ((x.value - (x.min ?? 0)) / Math.max(1e-9, (x.max ?? 100) - (x.min ?? 0))) * 100)).toFixed(1)}%"></div></div></div>`
      : `<div class="row between" data-hud="${esc(x.id)}"><small>${esc(x.label)}</small><b>${Math.round(x.value * 10) / 10}</b></div>`).join('') || '<small class="muted">Rules evaluate as you play.</small>';
    h(el, '#g-timeline').innerHTML = [...st.mod.timeline].reverse().slice(0, 40).map((t) => `<li><small>${esc(t.at)}</small> ${t.fired.length ? esc(t.effects.join(' · ')) : '<span class="muted">no rules fired</span>'}${Object.keys(t.values).length ? ` <small class="muted">[${Object.entries(t.values).map(([k, v]) => `${esc(k.replace(/^mo\./, ''))}=${v}`).join(', ')}]</small>` : ''}</li>`).join('');
  }

  function refresh() {
    const st = ctl.state;
    rulesPanel(st as { mod?: import('../../game/graph/runtime.ts').ModState });
    h(el, '#g-objectives').innerHTML = objectives(def.objectives(st));
    const sc = def.score(st) as ScoreSummary;
    h(el, '#g-score').textContent = String(sc.total);
    h(el, '#g-difficulty-note').textContent = `${def.difficulties.find((d) => d.id === difficulty)?.description ?? ''} · rules v${def.rulesVersion}${locked ? ' · challenge seed locked' : ''}`;
    const status = def.status(st) as GameStatus;
    if (status.phase !== 'playing' && !ended) { ended = true; gameOver(status, sc); }
    if (status.phase === 'playing' && (def.id !== 'arcade')) saves.store(saveKey, ctl.session, `${def.title} · ${difficulty}`);
  }

  function gameOver(status: Exclude<GameStatus, { phase: 'playing' }>, sc: ScoreSummary) {
    saves.clear(saveKey);
    o.onEnd?.(status.phase, Math.max(0, Math.round(sc.total)), Date.now() - startedAt);
    progress.update(def.id, (p) => ({ ...p, plays: p.plays + 1, wins: p.wins + (status.phase === 'won' ? 1 : 0), best: Math.max(p.best, sc.total), wonOn: status.phase === 'won' && !p.wonOn.includes(difficulty) ? [...p.wonOn, difficulty] : p.wonOn }));
    overlay.hidden = false;
    overlay.innerHTML = `<div class="panel stack gameover"><div class="kicker">${status.phase === 'won' ? 'Victory' : 'Game over'}</div><h2 id="g-result">${status.phase === 'won' ? 'You won!' : 'Defeat'}</h2><p>${esc(status.reason)}</p><table class="scoretable"><tbody>${sc.lines.map((l) => `<tr><td>${esc(l.label)}</td><td>${l.value}</td></tr>`).join('')}<tr><th>Total</th><th id="g-final">${sc.total}</th></tr></tbody></table>
      ${locked ? `<div class="row"><input id="g-name" maxlength="40" placeholder="Your name" aria-label="Name for the leaderboard"><button id="g-submit">Submit verified score</button></div><div id="g-submit-out"></div><div id="g-board"></div>` : ''}
      <div class="row"><button id="g-again">${locked ? 'Retry challenge' : 'Play again (same seed)'}</button>${fixed ? '' : '<button class="secondary" id="g-fresh">New run (new seed)</button>'}</div><small class="muted">${progress.of(def.id).wins} win(s) in ${progress.of(def.id).plays} game(s) on this device · best ${progress.of(def.id).best}</small></div>`;
    h<HTMLButtonElement>(overlay, '#g-again').onclick = () => start(ctl.session.seed);
    overlay.querySelector<HTMLButtonElement>('#g-fresh')?.addEventListener('click', () => start(randomSeed()));
    if (locked) {
      void board();
      h<HTMLButtonElement>(overlay, '#g-submit').onclick = async () => {
        const out = h(overlay, '#g-submit-out'), btn = h<HTMLButtonElement>(overlay, '#g-submit');
        btn.disabled = true;
        try {
          const r = await api.submitScore(o.challenge!.id, ctl.session.actions, sc.total, (h<HTMLInputElement>(overlay, '#g-name').value || '').trim() || undefined);
          out.innerHTML = `<div class="notice good" id="g-verified">Server replay verified · score ${r.score}${r.rank ? ` · rank #${r.rank}` : ''}</div>`;
          void board();
        } catch (e) {
          out.innerHTML = `<div class="notice error">${esc(e instanceof ApiError ? e.message : 'Submission failed')}</div>`;
          btn.disabled = false;
        }
      };
    }
  }

  async function board() {
    try {
      const rows = await api.leaderboard(o.challenge!.id);
      h(overlay, '#g-board').innerHTML = rows.length ? `<div class="kicker">Leaderboard</div><table class="scoretable" id="g-leaderboard"><tbody>${rows.map((r, i) => `<tr><td>#${i + 1}</td><td>${esc(r.playerName)}</td><td>${r.outcome === 'won' ? icon(I.check, { size: 14, label: 'won' }) : ''}</td><td>${r.score}</td></tr>`).join('')}</tbody></table>` : '<small class="muted">No verified scores yet.</small>';
    } catch { /* leaderboard optional */ }
  }

  function tutorial(force = false) {
    if (!force && progress.of(def.id).tutorialSeen) return;
    overlay.hidden = false;
    overlay.innerHTML = `<div class="panel stack tutorial"><div class="kicker">How to play ${esc(def.title)}</div>${def.tutorial.map((t, i) => `<div><h3>${i + 1}. ${esc(t.title)}</h3><p class="muted">${esc(t.body)}</p></div>`).join('')}<h3>Market inputs this session</h3><ul class="bindings">${def.parameters.map((p) => `<li><b>${esc(p.label)}</b> (${esc(p.marketRole)}): ${o.params[p.id] ?? '—'} <small class="muted">${esc(p.description)}</small></li>`).join('')}</ul><button id="g-tutorial-close">Start playing</button></div>`;
    h<HTMLButtonElement>(overlay, '#g-tutorial-close').onclick = () => { overlay.hidden = true; progress.update(def.id, (p) => ({ ...p, tutorialSeen: true })); };
  }

  h<HTMLSelectElement>(el, '#g-difficulty').onchange = (e) => { difficulty = (e.target as HTMLSelectElement).value; start(randomSeed()); };
  el.querySelectorAll<HTMLSelectElement>('[data-option]').forEach((s) => { s.onchange = () => { options[s.dataset.option!] = s.value; start(randomSeed()); }; });
  h<HTMLButtonElement>(el, '#g-new').onclick = () => start(o.challenge?.seed ?? (o.fixedSettings ? o.seed ?? ctl.session.seed : randomSeed()));
  h<HTMLButtonElement>(el, '#g-save').onclick = () => { saves.store(saveKey, ctl.session, `${def.title} · ${difficulty}`); note('Game saved on this device. Use “Resume save” to continue later.'); };
  h<HTMLButtonElement>(el, '#g-help').onclick = () => tutorial(true);
  const prefsChange = () => { const v = { reducedMotion: h<HTMLInputElement>(el, '#g-motion').checked, highContrast: h<HTMLInputElement>(el, '#g-contrast').checked }; a11y.set(v); el.firstElementChild!.classList.toggle('contrast', v.highContrast); start(ctl.session.seed, ctl.session.actions); };
  h<HTMLInputElement>(el, '#g-motion').onchange = prefsChange;
  h<HTMLInputElement>(el, '#g-contrast').onchange = prefsChange;

  const saved = saves.load(saveKey);
  const resumeBtn = h<HTMLButtonElement>(el, '#g-resume');
  const savedOk = saved && saved.session.game === def.id && saved.session.rulesVersion === def.rulesVersion && JSON.stringify(saved.session.params) === JSON.stringify(o.params) && JSON.stringify(saved.session.mod ?? null) === JSON.stringify(o.mod ?? null) && JSON.stringify(saved.session.timeline ?? null) === JSON.stringify(o.timeline?.length ? o.timeline : null);
  if (savedOk && !o.fixedSettings) {
    resumeBtn.hidden = false;
    resumeBtn.onclick = () => {
      difficulty = saved.session.difficulty; Object.assign(options, saved.session.options);
      h<HTMLSelectElement>(el, '#g-difficulty').value = difficulty;
      start(saved.session.seed, saved.session.actions);
      note(`Resumed save from ${saved.savedAt.slice(0, 16).replace('T', ' ')} UTC (${saved.session.actions.length} actions replayed).`);
    };
  }
  start(o.challenge?.seed ?? o.seed ?? randomSeed());
  if (o.tutorial !== 'on-request') tutorial();
  return { dispose: () => { unsub(); disposeRenderer(); }, play: () => ({ difficulty, options: { ...options } }), controller: () => ctl };
}
