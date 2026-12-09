// Shared UI for data modes, provenance and provider attribution.
import type { Reading, ModeOptions, Binding } from './api.ts';
import { esc, fmt } from './ui.ts';

export const ATTRIBUTION_HTML = {
  coingecko: '<a class="attribution" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko API</a>',
  geckoterminal: '<a class="attribution" href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">On-chain data provided by GeckoTerminal</a>',
};

/** Attribution for exactly the providers that supplied the shown data. Sandbox data gets none. */
export function attributionFor(readings: readonly Pick<Reading, 'sources'>[]): string {
  const providers = new Set(readings.flatMap((r) => r.sources.map((s) => s.provider)));
  const out: string[] = [];
  if (providers.has('coingecko') || providers.has('mod-recorder')) out.push(ATTRIBUTION_HTML.coingecko);
  if (providers.has('geckoterminal')) out.push(ATTRIBUTION_HTML.geckoterminal);
  return out.length ? `<div class="attributions">${out.join(' · ')}</div>` : '';
}

export function modeLabel(m: ModeOptions): string {
  if (m.mode === 'live') return 'LIVE · CoinGecko';
  if (m.mode === 'historical') return `HISTORICAL · CoinGecko daily data as of ${m.asOf} 00:00 UTC`;
  return `SANDBOX · synthetic ${m.scenario} scenario — not market data`;
}

/** `historicalBlockers`: bindings with no historical source; when non-empty the Historical option is disabled with the reason. */
export function modeControls(prefix: string, cfg: { live: boolean; historical: boolean; historyMaxDays: number; historicalBlockers?: readonly { target: string; source: string }[]; replay?: boolean }): string {
  const blocked = cfg.historicalBlockers ?? [];
  const max = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const min = new Date(Date.now() - cfg.historyMaxDays * 86_400_000).toISOString().slice(0, 10);
  return `<label>Data mode<select id="${prefix}mode"><option value="sandbox">Sandbox (synthetic)</option><option value="live">Live (CoinGecko)${cfg.live ? '' : ' — not configured'}</option><option value="historical" ${blocked.length ? 'disabled' : ''}>Historical (CoinGecko)${blocked.length ? ' — not available for this game' : cfg.historical ? '' : ' — not configured'}</option></select></label><label>Scenario<select id="${prefix}scenario"><option value="normal">Normal</option><option value="storm">Storm</option><option value="quiet">Quiet</option></select></label><label>${cfg.replay ? 'Replay ends on (UTC)' : 'Historical date (UTC)'}<input id="${prefix}asof" type="date" min="${min}" max="${max}" value="${max}"></label>${cfg.replay ? `<label>Replay window<select id="${prefix}window"><option value="1">One day (fixed snapshot)</option><option value="7">7 days</option><option value="30" selected>30 days</option><option value="90">90 days</option><option value="180">180 days</option><option value="365">365 days</option></select></label>` : ''}${blocked.length ? `<small class="muted mode-note" data-testid="historical-unavailable">Historical mode isn’t available for this game: ${esc(blocked.map((b) => b.source).filter((v, i, a) => a.indexOf(v) === i).join(', '))} ${blocked.length === 1 ? 'has' : 'have'} no historical data in the CoinGecko API (trending pools and category changes are point-in-time). Use Live or Sandbox.</small>` : ''}`;
}

export function readModeControls(root: ParentNode, prefix: string): ModeOptions {
  const v = (id: string) => (root.querySelector(`#${prefix}${id}`) as HTMLInputElement | HTMLSelectElement).value;
  const mode = v('mode');
  if (mode === 'live') return { mode: 'live' };
  if (mode === 'historical') return { mode: 'historical', asOf: v('asof') };
  return { mode: 'sandbox', scenario: v('scenario') as 'normal' | 'storm' | 'quiet', seed: 42 };
}

export function syncModeControls(root: ParentNode, prefix: string): void {
  const mode = (root.querySelector(`#${prefix}mode`) as HTMLSelectElement).value;
  (root.querySelector(`#${prefix}scenario`) as HTMLSelectElement).closest('label')!.hidden = mode !== 'sandbox';
  (root.querySelector(`#${prefix}asof`) as HTMLInputElement).closest('label')!.hidden = mode !== 'historical';
  const w = root.querySelector(`#${prefix}window`) as HTMLSelectElement | null;
  if (w) w.closest('label')!.hidden = mode !== 'historical';
}

const time = (s: string | null) => (s ? esc(s.replace('T', ' ').replace(/\.\d+Z$/, 'Z')) : '—');

export function readingSummary(r: Reading): string {
  const cls = r.status === 'ok' ? 'good' : r.status === 'stale' ? 'warn' : 'error';
  return `<span class="tag ${cls}">${esc(r.status)}</span> raw ${fmt(r.raw, r.unit)} → normalized ${r.normalized === null ? '—' : r.normalized.toFixed(3)} → output ${fmt(r.output)}`;
}

export function provenanceTable(r: Reading): string {
  if (!r.sources.length) return `<small class="muted">${r.reasons.map(esc).join(' · ') || 'No sources.'}</small>`;
  return `<div class="tablewrap" tabindex="0" role="region" aria-label="Scrollable table"><table><thead><tr><th>Source</th><th>Provider</th><th>Endpoint</th><th>Data time</th><th>Retrieved</th><th>Cache</th></tr></thead><tbody>${r.sources
    .map((s) => `<tr><td>${esc(s.dataset)} · ${esc(s.assetId)}</td><td>${esc(s.provider)}</td><td><code>${esc(s.endpoint)}</code></td><td>${time(s.dataTimestamp)}</td><td>${time(s.retrievedAt)}</td><td>${s.servedAfterFailure ? 'last good (provider failed)' : s.cached ? 'cached' : s.mode === 'sandbox' ? 'synthetic' : 'fresh'}</td></tr>`)
    .join('')}</tbody></table></div>${r.reasons.length ? `<small class="muted">${r.reasons.map(esc).join(' · ')}</small>` : ''}`;
}

export function bindingsList(bindings: readonly Binding[]): string {
  return `<ul class="bindings">${bindings.map((b) => `<li><b>${esc(b.target)}</b> = ${fmt(b.value)} <small class="muted">(${esc(b.kind === 'object' ? b.objectId : 'inline rule')})</small>${b.reading.proxy ? ` <span class="tag demo" title="${esc(b.reading.proxy.methodology)}">historical proxy</span> <small>${esc(b.reading.proxy.label)}</small>` : ''} · ${readingSummary(b.reading)}${b.reading.reasons.length ? `<br><small class="muted">${b.reading.reasons.map(esc).join(' · ')}</small>` : ''}</li>`).join('')}</ul>`;
}
