import { buildLayout, obstacleY, VIEW, type ArcadeParams } from '../../game/games/arcade.ts';
import { completeParams } from '../../game/runtime/session.ts';
import { gameRegistry } from '../../game/registry.ts';
import { DEMO_SEED, liquidityComparison, liquiditySpec, type LiquidityRule } from '../../spec/liquidity.ts';
import { api, type Resolution, type ModeOptions } from '../api.ts';
import { mountGame } from '../game/mount.ts';
import { attributionFor, bindingsList, modeLabel } from '../provenance.ts';
import { esc, fmt, h } from '../ui.ts';

/** The opening screen of the real deterministic course, rather than an illustrative density field. */
function coursePreview(params: ArcadeParams): string {
  const layout = buildLayout(DEMO_SEED, params, 'sprint');
  const obstacles = layout.obstacles.filter((o) => o.x < VIEW.width && o.x + o.w > 0);
  return `<svg viewBox="0 0 ${VIEW.width} ${VIEW.height}" role="img" aria-label="Opening course preview with ${obstacles.length} obstacles in view"><rect width="620" height="330" fill="var(--well)"/><path d="M0 22H620M0 318H620" stroke="var(--hair-strong)"/>${obstacles.map((o) => `<rect x="${o.x}" y="${obstacleY(o, 0)}" width="${o.w}" height="${o.h}" rx="3" fill="${o.kind === 'barrier' ? 'var(--sky)' : o.kind === 'drifter' ? 'var(--fall)' : 'var(--mist)'}" opacity=".75"/>`).join('')}<path d="M70 152L110 165L70 178L78 165Z" fill="var(--gold)"/></svg>`;
}

export async function demo(main: HTMLElement): Promise<void> {
  document.title = 'MOD | Same market, your rules';
  const cfg = await api.config();
  main.innerHTML = `<div class="stack demo-page"><header class="demo-head"><h1>Same market. Your rules.</h1><p class="lede">Solana pool liquidity shapes a flight course. Reverse one rule and play the difference.</p></header>
    <section class="panel stack" aria-label="Market source"><div class="toolbar"><label>Data source<select id="demo-source"><option value="sandbox">Synthetic sandbox</option><option value="live" ${cfg.liveConfigured ? '' : 'disabled'}>Live CoinGecko${cfg.liveConfigured ? '' : ' (not configured)'}</option></select></label><label id="demo-scenario-label">Market scenario<select id="demo-scenario"><option value="storm">Storm</option><option value="normal">Normal</option><option value="quiet">Quiet</option></select></label><button class="secondary" id="demo-refresh">Reload snapshot</button></div>
    <div id="demo-status" role="status">Resolving market inputs…</div><p id="demo-source-detail" class="muted"></p></section>
    <div id="demo-comparison" class="demo-comparison" aria-busy="true"></div>
    <section class="panel stack" aria-label="Play the comparison"><div class="demo-playhead"><div><h2>Play the rule you choose</h2><p class="muted">Both runs start at game seed 7 on Normal difficulty. Changing rules restarts the course.</p></div><a id="demo-create" class="button amber" href="/mod/studio?guided=liquidity">Build your version in Studio</a></div><p class="muted">Press Start run. Hold the up/down arrows, W/S, or the on-screen buttons to steer. Reach the finish before your hull runs out.</p><div id="demo-play-status" role="status"></div><div id="demo-game"></div></section>
    <details class="panel"><summary>Inspect the snapshot and mapping</summary><p class="muted">Both rules use the same response and normalized liquidity reading. Speed, moving debris, events, seed, course, and difficulty stay fixed. Density changes the generated layout. A fixed seed makes each rule repeatable, rather than keeping obstacle positions identical across different rules.</p><div id="demo-provenance"></div></details></div>`;
  let snapshot: Resolution | null = null;
  let selected: LiquidityRule = 'original';
  let game: ReturnType<typeof mountGame> | null = null;
  let seq = 0;
  const mode = (): ModeOptions => h<HTMLSelectElement>(main, '#demo-source').value === 'live' ? { mode: 'live' } : { mode: 'sandbox', scenario: h<HTMLSelectElement>(main, '#demo-scenario').value as 'storm' | 'normal' | 'quiet', seed: DEMO_SEED };

  function play(rule: LiquidityRule) {
    if (!snapshot) return;
    const r = liquidityComparison(snapshot, rule);
    selected = rule;
    game?.dispose();
    game = mountGame(h(main, '#demo-game'), liquiditySpec('MOD Studio', rule), r.params, { seed: DEMO_SEED, saveKey: `comparison:${JSON.stringify(r.params)}:${rule}`, fixedSettings: true, tutorial: 'on-request' });
    h(main, '#demo-play-status').textContent = `${rule === 'original' ? 'Original' : 'Reversed'} rule selected. Debris density ${r.params.density}.`;
    main.querySelectorAll<HTMLButtonElement>('[data-demo-rule]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.demoRule === rule)));
    h<HTMLAnchorElement>(main, '#demo-create').href = `/mod/studio?guided=liquidity&rule=${rule}`;
  }

  async function load() {
    const current = ++seq;
    game?.dispose(); game = null; snapshot = null;
    h(main, '#demo-game').innerHTML = '';
    h(main, '#demo-play-status').textContent = '';
    h(main, '#demo-source-detail').textContent = '';
    h(main, '#demo-provenance').innerHTML = '';
    const comparison = h(main, '#demo-comparison');
    comparison.innerHTML = '<p class="muted">Loading both rules from one market snapshot…</p>';
    comparison.setAttribute('aria-busy', 'true');
    h(main, '#demo-status').textContent = 'Resolving market inputs…';
    const input = mode();
    h(main, '#demo-scenario-label').hidden = input.mode !== 'sandbox';
    try {
      const r = await api.resolve(liquiditySpec(), input);
      if (current !== seq) return;
      const missing = completeParams(gameRegistry.arcade, r.params).missing;
      if (missing.length) throw new Error(`Required inputs unavailable: ${missing.join(', ')}`);
      const a = liquidityComparison(r, 'original'), b = liquidityComparison(r, 'reversed');
      snapshot = r;
      const reading = r.bindings.find((x) => x.target === 'density')!.reading;
      h(main, '#demo-status').innerHTML = `${esc(modeLabel(r.mode))} · resolved ${esc(r.resolvedAt.slice(11, 19))} UTC${attributionFor(r.bindings.map((x) => x.reading))}`;
      h(main, '#demo-source-detail').textContent = `${fmt(reading.raw, 'USD')} across the Solana trending-pool sample. ${input.mode === 'sandbox' ? 'Synthetic values for a repeatable demonstration.' : `Reading retrieved ${reading.retrievedAt ?? r.resolvedAt}. This is a pool sample, rather than all Solana liquidity.`}`;
      comparison.innerHTML = ([['original', a], ['reversed', b]] as const).map(([rule, resolved]) => `<article class="demo-rule panel" data-testid="comparison-${rule}"><h2>${rule === 'original' ? 'Thin liquidity, more debris' : 'Thin liquidity, less debris'}</h2><p class="muted">${rule === 'original' ? 'Liquidity maps from 90 down to 20 density.' : 'Liquidity maps from 20 up to 90 density.'}</p><div class="demo-course">${coursePreview(completeParams(gameRegistry.arcade, resolved.params).params as unknown as ArcadeParams)}</div><p class="demo-density">${resolved.params.density}<span>debris density / 100</span></p><button class="secondary" data-demo-rule="${rule}" aria-pressed="false">Play ${rule} rule</button></article>`).join('');
      h(main, '#demo-provenance').innerHTML = bindingsList(r.bindings);
      comparison.querySelectorAll<HTMLButtonElement>('[data-demo-rule]').forEach((button) => { button.onclick = () => play(button.dataset.demoRule as LiquidityRule); });
      play(selected);
    } catch (e) {
      if (current !== seq) return;
      snapshot = null;
      h(main, '#demo-status').textContent = (e as Error).message;
      comparison.innerHTML = '<div class="notice error">Comparison unavailable. Retry this source or select Synthetic sandbox. Failed live data never switches to synthetic values.</div>';
    } finally { if (current === seq) comparison.setAttribute('aria-busy', 'false'); }
  }
  h<HTMLSelectElement>(main, '#demo-source').onchange = () => void load();
  h<HTMLSelectElement>(main, '#demo-scenario').onchange = () => void load();
  h<HTMLButtonElement>(main, '#demo-refresh').onclick = () => void load();
  addEventListener('pagehide', () => { seq++; game?.dispose(); }, { once: true });
  await load();
}
