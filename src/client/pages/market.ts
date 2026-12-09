import { api, ApiError, type Catalog, type MarketObject } from '../api.ts';
import { ATTRIBUTION_HTML, attributionFor, modeControls, modeLabel, provenanceTable, readModeControls, readingSummary, syncModeControls } from '../provenance.ts';
import { esc, h } from '../ui.ts';

const OPS: readonly [op: string, sig: string, what: string][] = [
  ['metric', '{op, source, metric}', 'Reads one catalogued metric from a source (scalar or series).'],
  ['const', '{op, value}', 'A constant.'],
  ['last', '{op, input: series}', 'Latest point of a series.'],
  ['sma / ema', '{op, input: series, periods}', 'Simple / exponential moving average (EMA α = 2/(n+1), SMA-seeded).'],
  ['returns', '{op, input: series, method: log|simple}', 'Period-over-period returns.'],
  ['pctChange', '{op, input: series, periods?}', 'Percent change from n periods before the last point (default: first point).'],
  ['realizedVolatility', '{op, input: daily series, periods, annualizationDays}', 'stdev(daily log returns) × √annualization × 100. Requires daily spacing.'],
  ['normalize', '{op, input, min, max, scale?}', 'Clamp into 0…1. scale: "log" measures position on log10 (min > 0) for values that span orders of magnitude. Objects accept the same option on input: {min, max, scale}.'],
  ['invert', '{op, input, min, max}', 'min + max − x.'],
  ['clamp', '{op, input, min, max}', 'Bound a value.'],
  ['scale', '{op, input, factor, offset}', 'x × factor + offset.'],
  ['threshold', '{op, input, steps:[{min,value}], below}', 'Step function over ascending minimums.'],
  ['weighted', '{op, inputs:[{input,weight}], missing: reject|renormalize}', 'Weighted mean; optionally renormalize over available components.'],
  ['relative', '{op, a, b, method: difference|ratio|percentDifference}', 'Compare two values (relative performance).'],
];

/** Market Intelligence: discover metrics, inspect Market Objects, view provenance, test transformations. */
export async function market(main: HTMLElement): Promise<void> {
  const cat: Catalog = await api.catalog();
  const modes = cat.modes;
  main.innerHTML = `<section class="hero"><div><div class="kicker">Market intelligence</div><h1>Market Objects</h1><p class="lede">Versioned, programmable game inputs built from CoinGecko market data. Inspect where every value comes from, how it is transformed, and test changes before you bind them to a game.</p><div class="attributions">${ATTRIBUTION_HTML.coingecko} · ${ATTRIBUTION_HTML.geckoterminal}</div></div><div class="stack">${[
    ['Live', modes.live, 'Genuine CoinGecko responses through MOD’s shared, cached, budgeted gateway.'],
    ['Historical', modes.historical, `Values as of 00:00 UTC on a past day (≤ ${modes.historyMaxDays} days), computed from CoinGecko daily history. Datasets without history are reported missing.`],
    ['Sandbox', true, 'Deterministic synthetic data for testing. Never presented as market data.'],
  ].map(([t, on, d]) => `<div class="panel"><div class="row between"><b>${t}</b><span class="tag ${on ? 'live' : 'demo'}">${on ? 'available' : 'needs CG_API_KEY'}</span></div><small class="muted">${d}</small></div>`).join('')}</div></section>
  <section class="section"><div class="section-head"><div><div class="kicker">Ingestion</div><h2>Gateway status</h2></div><button class="secondary" id="status-refresh">Refresh</button></div><div id="ingestion" class="panel"><div class="empty">Loading…</div></div></section>
  <section class="section"><div class="section-head"><div><div class="kicker">Catalogue</div><h2>Built-in Market Objects</h2></div><span class="muted">${cat.objects.length} objects</span></div><div class="grid" id="objects">${cat.objects.map((o) => objectCard(o)).join('')}</div></section>
  <section class="section" id="lab-section"><div class="section-head"><div><div class="kicker">Transformation lab</div><h2 id="lab-title">Test a Market Object</h2></div></div><div class="studio"><div class="panel stack"><div class="toolbar">${modeControls('lab-', modes)}</div><label>Definition (JSON)<textarea id="lab-json" class="code" spellcheck="false" rows="22"></textarea></label><div class="row"><button id="lab-run">Evaluate</button><button class="secondary" id="lab-reset">Reset to selected</button></div></div><div class="panel stack" id="lab-result"><div class="empty">Select an object and press Evaluate.</div></div></div></section>
  <section class="section"><div class="section-head"><div><div class="kicker">Reference</div><h2>Transform operations</h2></div></div><div class="panel tablewrap"><table><thead><tr><th>Op</th><th>Shape</th><th>Meaning</th></tr></thead><tbody>${OPS.map(([o, s, w]) => `<tr><td><code>${esc(o)}</code></td><td><code>${esc(s)}</code></td><td>${esc(w)}</td></tr>`).join('')}</tbody></table></div></section>
  <section class="section"><div class="section-head"><div><div class="kicker">Data sources</div><h2>Datasets and metrics</h2></div></div><div class="stack">${cat.datasets.map((d) => `<div class="panel stack"><div class="row between"><h3>${esc(d.label)} <code>${esc(d.id)}</code></h3><span class="tag">${esc(d.provider)} · ${esc(d.kind)}</span></div><small class="muted">${esc(d.description)}</small><small>Endpoint <code>${esc(d.endpoint)}</code> · asset: ${esc(d.assetHint)}</small><div class="tablewrap" tabindex="0" role="region" aria-label="Scrollable table"><table><thead><tr><th>Metric</th><th>Label</th><th>Unit</th><th>Source / calculation</th><th>Modes</th></tr></thead><tbody>${cat.metrics.filter((m) => m.dataset === d.id).map((m) => `<tr><td><code>${esc(m.id)}</code></td><td>${esc(m.label)}${m.notes ? `<br><small class="muted">${esc(m.notes)}</small>` : ''}</td><td>${esc(m.unit)}</td><td><code>${esc(m.source)}</code></td><td>${esc(m.modes.join(', '))}</td></tr>`).join('')}</tbody></table></div></div>`).join('')}<small class="muted">Suggested coins: ${cat.suggestions.coins.map(esc).join(', ')} · Tokenized real-world-asset categories: ${cat.suggestions.categories.map(esc).join(', ')}</small></div></section>`;

  const lab = h<HTMLTextAreaElement>(main, '#lab-json'), result = h(main, '#lab-result');
  let selected: MarketObject = cat.objects.find((o) => o.id === location.hash.slice(1)) ?? cat.objects[0]!;
  const select = (o: MarketObject) => { selected = o; lab.value = JSON.stringify(o, null, 2); h(main, '#lab-title').textContent = o.name; };
  syncModeControls(main, 'lab-');
  for (const k of ['mode', 'scenario', 'asof']) h(main, `#lab-${k}`).onchange = () => syncModeControls(main, 'lab-');
  main.querySelectorAll<HTMLButtonElement>('[data-inspect]').forEach((b) => {
    b.onclick = () => { select(cat.objects.find((o) => o.id === b.dataset.inspect)!); h(main, '#lab-section').scrollIntoView({ behavior: 'smooth' }); void run(); };
  });
  h<HTMLButtonElement>(main, '#lab-reset').onclick = () => select(selected);

  async function run() {
    result.innerHTML = '<div class="empty">Evaluating…</div>';
    let def: unknown;
    try { def = JSON.parse(lab.value); } catch { result.innerHTML = '<div class="notice error">Definition is not valid JSON.</div>'; return; }
    const mode = readModeControls(main, 'lab-');
    try {
      const { object, reading: r } = await api.evaluate(def, mode);
      result.innerHTML = `<div class="kicker">${esc(modeLabel(mode))}</div><h3>${esc(object.name)}</h3><div class="notice" id="lab-summary">${readingSummary(r)}</div><div class="stats"><div class="stat"><small>Raw (${esc(r.unit)})</small><b>${r.raw === null ? '—' : esc(Number(r.raw.toPrecision(6)))}</b></div><div class="stat"><small>Normalized</small><b>${r.normalized === null ? '—' : r.normalized.toFixed(3)}</b></div><div class="stat"><small>Output</small><b id="lab-output">${r.output === null ? '—' : r.output.toFixed(2)}</b></div><div class="stat"><small>Age</small><b>${r.ageSeconds === null ? '—' : `${r.ageSeconds}s`}</b></div></div><small class="muted">${esc(object.methodology)} · window ${esc(object.window)} · refresh ${object.refreshSeconds}s · stale after ${object.stalenessSeconds}s · on provider failure: ${esc(object.policy.onProviderFailure)}</small><h3>Provenance</h3>${provenanceTable(r)}${attributionFor([r])}<h3>Calculation trace</h3><div class="tablewrap" tabindex="0" role="region" aria-label="Scrollable table"><table id="lab-trace"><thead><tr><th>Node</th><th>Op</th><th>Value</th></tr></thead><tbody>${(r.trace ?? []).map((t) => `<tr><td><code>${esc(t.path)}</code></td><td>${esc(t.op)}</td><td>${esc(t.value)}</td></tr>`).join('')}</tbody></table></div>`;
    } catch (e) {
      const details = e instanceof ApiError && e.details.length ? `<ul>${e.details.map((d) => `<li><code>${esc(d.path)}</code> ${esc(d.message)}</li>`).join('')}</ul>` : '';
      result.innerHTML = `<div class="notice error" id="lab-error">${esc((e as Error).message)}${details}</div>`;
    }
  }
  h<HTMLButtonElement>(main, '#lab-run').onclick = () => void run();
  select(selected);

  async function status() {
    const el = h(main, '#ingestion');
    try {
      const s = (await api.marketStatus()) as { configured: boolean; plan: string; budget: Record<string, number | string>; rateLimit: Record<string, number>; cache: Record<string, number>; backoff: { group: string; code: string; retryAt: string }[]; stats: Record<string, number> };
      el.innerHTML = s.configured
        ? `<div class="stats">${[['Credits today', `${s.budget.dailyUsed} / ${s.budget.dailyLimit}`], ['Credits this month', `${s.budget.monthlyUsed} / ${s.budget.monthlyLimit}`], ['Calls last minute', `${s.rateLimit.usedLastMinute} / ${s.rateLimit.perMinute}`], ['Upstream calls', s.stats.upstreamCalls], ['Cache hits', s.stats.cacheHits], ['De-duplicated', s.stats.deduplicated], ['Served last-good', s.stats.servedAfterFailure], ['Cache entries', s.cache.entries]].map(([k, v]) => `<div class="stat"><small>${k}</small><b>${esc(v)}</b></div>`).join('')}</div>${s.backoff.length ? `<div class="notice error">Backing off: ${s.backoff.map((b) => `${esc(b.group)} (${esc(b.code)}) until ${esc(b.retryAt)}`).join(', ')}</div>` : ''}<small class="muted">Plan ${esc(s.plan)} · responses retained ≤ ${s.cache.retentionHours} h · credentials stay on the server.</small>`
        : '<div class="notice">Live data is not configured on this server (no CG_API_KEY). Live and historical modes are unavailable; sandbox mode works.</div>';
    } catch (e) { el.textContent = (e as Error).message; }
  }
  h<HTMLButtonElement>(main, '#status-refresh').onclick = () => void status();
  void status();
}

function objectCard(o: MarketObject): string {
  return `<article class="panel stack" id="${esc(o.id)}"><div class="row between"><span class="kicker">${esc(o.asset.kind)}</span><span class="tag">${esc(o.metric.unit)} · ${esc(o.window)}</span></div><h3>${esc(o.name)}</h3><small><code>${esc(o.id)}</code> v${o.schemaVersion}</small><small class="muted">${esc(o.methodology)}</small><div class="row"><button class="secondary" data-inspect="${esc(o.id)}">Inspect & test</button></div></article>`;
}
