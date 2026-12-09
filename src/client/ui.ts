import type { MarketSnapshot } from '../market/types.ts';
import type { Theme } from '../spec/schema.ts';

export const esc = (x: unknown): string =>
  String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const fmt = (n: number | null | undefined, unit = ''): string =>
  n === null || n === undefined || !Number.isFinite(n)
    ? '—'
    : unit === '%'
      ? `${n.toFixed(2)}%`
      : unit === 'USD'
        ? `$${Intl.NumberFormat('en-US', { notation: Math.abs(n) >= 1e6 ? 'compact' : 'standard', maximumFractionDigits: Math.abs(n) < 1 ? 8 : 2 }).format(n)}`
        : Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);

export const accentFor = (spec: { theme: Theme; appearance?: { accent?: string | undefined } | undefined }) => spec.appearance?.accent ?? THEME_ACCENT[spec.theme];
export const THEME_ACCENT: Readonly<Record<Theme, string>> = { violet: '#a08fff', amber: '#f5a524', mint: '#7fd6c2', blue: '#7fb6ff' };

/** Provenance label. Live data always shows retrieval time and cache age; fixtures are never called live. */
export function describeSnapshot(s: MarketSnapshot, style: 'short' | 'studio' = 'short'): string {
  if (s.mode === 'live') {
    const age = s.cached && s.ageSeconds !== undefined ? ` · cached ${s.ageSeconds}s` : '';
    return style === 'studio'
      ? `COINGECKO LIVE RESPONSE · retrieved ${s.asOf}${age} · ${s.rows.length} markets`
      : `CoinGecko response received ${s.asOf}${age} · ${s.rows.length} markets`;
  }
  return style === 'studio' ? `DEMO FIXTURES — not live · ${s.scenario} scenario · ${s.rows.length} markets` : `Synthetic demo data · ${s.scenario} · ${s.rows.length} markets`;
}

export function h<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element ${selector}`);
  return el;
}
