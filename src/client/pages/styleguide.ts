// /mod/styleguide — every token and component of the MOD design system on one page, rendered with the
// real stylesheet. Not linked from the navigation and marked noindex. Examples carry no real data:
// card stats are zero and every sample is labelled as an example.
import { I, icon } from '../icons.ts';
import { cover, heroScene } from '../art.ts';
import { esc } from '../ui.ts';

const COLOURS: [string, string, string][] = [
  ['--night', '#0F1226', 'Page background'], ['--deep', '#161A33', 'Panels, menus'], ['--lift', '#1D2242', 'Rows, chips, hover'], ['--well', '#0B0E1E', 'Inputs, canvases'],
  ['--paper', '#EEF0F8', 'Text, primary buttons'], ['--mist', '#A4A9C4', 'Secondary text'], ['--dim', '#8E94B4', 'Tertiary text'],
  ['--gold', '#E9BC5A', 'Scores, prices, game actions'], ['--rise', '#4FD1B2', 'Market up, success, live'], ['--fall', '#FF7A90', 'Market down, errors'], ['--sky', '#9FB4FF', 'Number ports, code'],
];

/** WCAG relative-luminance contrast ratio between two hex colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

const block = (id: string, title: string, note: string, body: string) => `<section class="section sg-block" id="${id}"><div class="section-head lead"><h2>${title}</h2><p>${note}</p></div>${body}</section>`;

export function styleguide(main: HTMLElement): void {
  document.title = 'Style guide — MOD';
  const robots = document.createElement('meta'); robots.name = 'robots'; robots.content = 'noindex'; document.head.appendChild(robots);

  const colours = `<div class="sg-swatches">${COLOURS.map(([name, hex, use]) => { const onNight = contrast(hex, '#0F1226'); return `<div class="sg-swatch"><span class="sg-chip" style="background:${hex}"></span><b>${name}</b><code>${hex}</code><small>${use}</small><small class="muted">${['--night', '--deep', '--lift', '--well'].includes(name) ? 'Surface' : `${onNight.toFixed(1)}:1 on night`}</small></div>`; }).join('')}</div>`;

  const type = `<div class="stack sg-type">
    <div><small class="muted">Display, Bricolage Grotesque 700, landing headline</small><p class="display sg-t1">The market is your game engine.</p></div>
    <div><small class="muted">h1, 40–72px</small><h1>Market City</h1></div>
    <div><small class="muted">h2, 28–40px</small><h2>Three originals, three worlds</h2></div>
    <div><small class="muted">h3, Geist 600, 18px</small><h3>Make one in an afternoon</h3></div>
    <div><small class="muted">Lede, 18px</small><p class="lede" style="margin:0">Play games whose worlds are built from market data, then build your own in a visual rules editor.</p></div>
    <div><small class="muted">Body, Geist 400, 15px</small><p>Each one reads different market signals. Numbers use tabular figures: 1,204.50 / 98.10 / 7.00.</p></div>
    <div><small class="muted">Small and code</small><p><small>Sandbox scenario data: synthetic and labelled.</small> <code>mo.solana-trending.liquidity</code></p></div></div>`;

  const buttons = `<div class="stack"><div class="row"><button>Primary</button><button class="secondary">Secondary</button><button class="ghost">Ghost</button><button class="amber">${icon(I.play)} Game action</button><button disabled>Disabled</button></div>
    <div class="row"><button class="small">Small</button><button class="small secondary">Small secondary</button><a class="button big" href="#buttons">Big link</a><button class="iconbtn secondary" aria-label="Favourite">${icon(I.favourite)}</button></div>
    <div class="row"><div class="seg" role="group" aria-label="Example segmented control"><button type="button" aria-pressed="false">Quiet</button><button type="button" aria-pressed="true">Normal</button><button type="button" aria-pressed="false">Storm</button></div></div></div>`;

  const forms = `<div class="panel stack" style="max-width:720px"><div class="fieldgrid"><label>Text<input placeholder="Title or tag"></label><label>Select<select><option>Sandbox (synthetic)</option><option>Live</option></select></label></div>
    <div class="fieldgrid"><label>Invalid<input aria-invalid="true" value="not a number"></label><label>Range<input type="range" min="0" max="100" value="40"></label></div>
    <label>Textarea<textarea>Notes</textarea></label><div class="row"><label class="check"><input type="checkbox" checked> Reduced motion</label><label class="check"><input type="checkbox"> High contrast</label></div></div>`;

  const status = `<div class="stack"><div class="row"><span class="tag">Neutral</span><span class="tag live">Live</span><span class="tag demo">Sandbox</span><span class="tag warn">Stale</span><span class="tag error">Error</span><span class="tag violet">Info</span><span class="datastate"><span class="dot live"></span>Live configured</span><span class="datastate"><span class="dot demo"></span>Sandbox ready</span></div>
    <div class="notice">An informational notice.</div><div class="notice good">Saved. The change is live.</div><div class="notice warn">Historical proxy: this input uses a labelled stand-in series.</div><div class="notice error">Couldn’t reach the market provider. Nothing was substituted.</div>
    <div class="sg-pair"><div class="empty"><strong>Nothing published yet</strong><span>Create the first game in MOD Studio.</span><a class="button small" href="#status">Open MOD Studio</a></div><div class="stack"><div class="skeleton" style="height:120px"></div><div class="skeleton" style="width:70%"></div><div class="loading" data-sample>Loading…</div></div></div></div>`;

  const data = `<div class="stack"><div class="stats">${[['Credits', '400'], ['Population', '30/50'], ['Happiness', '62'], ['Score', '0']].map(([k, v]) => `<div class="stat"><small>${k}</small><b>${v}</b></div>`).join('')}</div>
    <div class="panel"><div class="tablewrap" tabindex="0" role="region" aria-label="Example table"><table><thead><tr><th>Input</th><th>Source</th><th>Value</th></tr></thead><tbody><tr><td>Density</td><td><code>mo.solana-trending.liquidity</code></td><td>55</td></tr><tr><td>Speed</td><td>Market momentum</td><td>128.4</td></tr></tbody></table></div></div>
    <div class="panel stack objectives" style="position:static;max-width:360px"><div class="kicker">Objectives</div><div class="objective"><div class="row between"><small>${icon(I.check, { size: 14 })}Reach 320 residents</small><small>40%</small></div><div class="track"><div class="bar" style="width:40%"></div></div></div><div class="objective failure-guard"><div class="row between"><small>${icon(I.warn, { size: 14 })}Keep your hull intact</small><small>100%</small></div><div class="track"><div class="bar" style="width:100%"></div></div></div></div></div>`;

  const card = (game: 'city' | 'arcade' | 'wars', title: string) => `<article class="gamecard"><a class="cover" href="#cards" tabindex="-1" aria-hidden="true">${cover({ game })}<span class="playchip" aria-hidden="true">View game</span></a><div class="meta"><span class="kicker">Example card</span><h3><a href="#cards">${esc(title)}</a></h3><span class="byline">by an example creator</span><span class="facts"><span>Not rated yet</span><span><b>0</b> plays</span></span></div></article>`;
  const cards = `<div class="grid">${card('city', 'Market City example')}${card('arcade', 'Volatility example')}${card('wars', 'Narrative Wars example')}</div>`;

  const art = `<div class="sg-art"><div class="cover">${heroScene(25, 7)}</div><div class="cover">${heroScene(85, 7)}</div></div><p class="muted" style="margin-top:12px">The landing stage at debris density 25 (left) and 85 (right). Piece count follows the density parameter.</p>`;

  const dialog = `<div class="sg-dialog"><div class="overlay" style="position:relative;inset:auto"><div class="panel stack gameover"><div class="kicker">Victory</div><h2>You won!</h2><p>All objectives met in 24 months.</p><div class="row"><button>Play again (same seed)</button><button class="secondary">New run (new seed)</button></div></div></div></div>`;

  const sections: [string, string, string, string][] = [
    ['colour', 'Colour', 'Midnight indigo and paper white, gold for scores and prices, rise and fall only for market moves.', colours],
    ['type', 'Type', 'Bricolage Grotesque for display, Geist for everything else. Sentence case throughout.', type],
    ['buttons', 'Buttons', 'Pills. Paper is primary, hairline is secondary, gold is reserved for game actions.', buttons],
    ['forms', 'Forms', 'Well background, hairline border, paper focus halo.', forms],
    ['status', 'Status and feedback', 'Every state is explained in plain language. Nothing is ever silently substituted.', status],
    ['data', 'Data', 'Stats, tables and objective tracks. Numbers use tabular figures.', data],
    ['cards', 'Game cards', 'Art first, then title and creator. The art link is a mouse shortcut; the title is the real link.', cards],
    ['art', 'Procedural art', 'All game art is original SVG drawn in code.', art],
    ['dialog', 'Dialogs', 'Blurred backdrop, fade and rise.', dialog],
  ];
  main.innerHTML = `<div class="sg"><header class="sg-head"><h1>Style guide</h1><p class="lede">Every token and component of the MOD design system, rendered with the live stylesheet. Reference: <code>docs/DESIGN.md</code>.</p>
    <nav class="chips" aria-label="Style guide sections">${sections.map(([id, t]) => `<a class="tag" href="#${id}">${t}</a>`).join('')}</nav></header>
    ${sections.map(([id, t, n, b]) => block(id, t, n, b)).join('')}</div>`;
}
