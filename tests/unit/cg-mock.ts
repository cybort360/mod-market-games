// Documentation-shaped CoinGecko fixtures and a routing mock fetcher for tests.
// Field names follow docs.coingecko.com; values are invented test numbers, not market data.
const DAY = 86_400_000;
export const NOW = Date.UTC(2026, 11, 2, 12, 0, 0);
export const TODAY = Math.floor(NOW / DAY) * DAY;
export const POOL_A = '5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9';
export const POOL_B = 'E6RbuozUjZshXH3sRKgCaoXPzfc7EMFiyu4HRxf6ERrH';

export const coin = (id: string, price: number, extra: Record<string, unknown> = {}) => ({
  id, symbol: id.slice(0, 3), name: id, image: 'x', current_price: price, market_cap: price * 1e6, market_cap_rank: 1, fully_diluted_valuation: null,
  total_volume: price * 1e4, high_24h: price * 1.05, low_24h: price * 0.95, price_change_24h: 1, price_change_percentage_24h: 2,
  market_cap_change_24h: 1, market_cap_change_percentage_24h: 1.5, circulating_supply: 1, total_supply: 1, max_supply: null,
  ath: 1, ath_change_percentage: 1, ath_date: '2025-01-01T00:00:00.000Z', atl: 1, atl_change_percentage: 1, atl_date: '2020-01-01T00:00:00.000Z', roi: null,
  last_updated: new Date(NOW - 30_000).toISOString(),
  price_change_percentage_1h_in_currency: 0.1, price_change_percentage_24h_in_currency: 2, price_change_percentage_7d_in_currency: 7, price_change_percentage_30d_in_currency: 30,
  ...extra,
});

/** Daily points at 00:00 UTC ending today, plus the trailing intraday point the API appends. */
export function chart(days: number, endMs = TODAY, f = (i: number) => 100 * Math.exp(0.01 * Math.sin(i))) {
  const pts = Array.from({ length: days + 1 }, (_, i) => [endMs - (days - i) * DAY, f(i)] as [number, number]);
  const intraday: [number, number] = [endMs + 3_600_000 * 7 + 123, f(days + 1)];
  const series = [...pts, intraday];
  return { prices: series, market_caps: series.map(([t, v]) => [t, v * 1e6]), total_volumes: series.map(([t, v]) => [t, v * 1e4]) };
}

export const pool = (address: string, reserve: string, vol24: string, vol1: string) => ({
  id: `solana_${address}`, type: 'pool',
  attributes: {
    base_token_price_usd: '1.5', quote_token_price_usd: '150', address, name: 'TEST / SOL', pool_created_at: '2026-11-01T00:00:00Z', fdv_usd: '1000000', market_cap_usd: null,
    price_change_percentage: { m5: '0.1', m15: '0.2', m30: '0.3', h1: '1', h6: '2', h24: '-3.5' },
    transactions: { m5: { buys: 1, sells: 1, buyers: 1, sellers: 1 }, h1: { buys: 10, sells: 5, buyers: 8, sellers: 4 }, h24: { buys: 200, sells: 150, buyers: 90, sellers: 70 } },
    volume_usd: { m5: '10', m15: '20', m30: '30', h1: vol1, h6: '400', h24: vol24 },
    reserve_in_usd: reserve,
  },
  relationships: {},
});

export const categories = [
  { id: 'real-world-assets-rwa', name: 'Real World Assets (RWA)', market_cap: 2.5e10, market_cap_change_24h: 1.25, content: '', top_3_coins_id: [], top_3_coins: [], volume_24h: 9e8, updated_at: new Date(NOW - 120_000).toISOString() },
  { id: 'tokenized-gold', name: 'Tokenized Gold', market_cap: 2e9, market_cap_change_24h: -0.4, content: '', top_3_coins_id: [], top_3_coins: [], volume_24h: 1e8, updated_at: new Date(NOW - 120_000).toISOString() },
];

type Handler = (url: URL) => { status?: number; body: unknown; headers?: Record<string, string> };
export interface MockLog { urls: string[]; headers: Record<string, string>[] }

/** Routes by documented path. Override any route; unknown paths return 404. */
export function mockFetcher(overrides: Record<string, Handler> = {}, log: MockLog = { urls: [], headers: [] }) {
  const routes: [RegExp, Handler][] = [
    [/\/coins\/markets$/, (u) => ({ body: (u.searchParams.get('ids') ?? '').split(',').filter((id) => id && id !== 'unknown-coin').map((id, i) => coin(id, 10 * (i + 1))) })],
    [/\/coins\/[^/]+\/market_chart\/range$/, (u) => ({ body: chart(Math.round((Date.parse(u.searchParams.get('to')!) - Date.parse(u.searchParams.get('from')!)) / DAY) - 1, Date.parse(u.searchParams.get('to')!) - DAY) })],
    [/\/coins\/[^/]+\/market_chart$/, (u) => ({ body: chart(Number(u.searchParams.get('days'))) })],
    [/\/coins\/categories$/, () => ({ body: categories })],
    [/\/onchain\/networks\/solana\/trending_pools$/, () => ({ body: { data: [pool(POOL_A, '1000000', '500000', '30000'), pool(POOL_B, '2000000.5', '1500000', '90000')] } })],
    [/\/onchain\/networks\/solana\/new_pools$/, () => ({ body: { data: [pool(POOL_B, '1000', '2000', '100')] } })],
    [/\/onchain\/networks\/solana\/pools\/multi\/.+$/, (u) => ({ body: { data: decodeURIComponent(u.pathname.split('/').at(-1)!).split(',').filter((a) => a !== POOL_B).map((a) => pool(a, '123456', '7890', '300')) } })],
    [/\/ohlcv\/day$/, (u) => {
      const before = Number(u.searchParams.get('before_timestamp')) || NOW / 1000;
      const endDay = Math.floor(before / 86400) * 86400;
      const n = Number(u.searchParams.get('limit'));
      return { body: { data: { id: 'x', type: 'ohlcv_request_response', attributes: { ohlcv_list: Array.from({ length: n }, (_, i) => [endDay - i * 86400, 1, 1.1, 0.9, 1 + i / 100, 1000 + i]) } }, meta: {} } };
    }],
  ];
  const fetcher = async (url: string, init: { headers: Record<string, string> }) => {
    log.urls.push(url);
    log.headers.push(init.headers);
    const u = new URL(url);
    const path = u.pathname.replace(/^\/api\/v3/, '');
    const handler = Object.entries(overrides).find(([k]) => new RegExp(k).test(path))?.[1] ?? routes.find(([r]) => r.test(path))?.[1];
    const r = handler ? handler(u) : { status: 404, body: { status: { error_code: 404, error_message: 'not found' } } };
    const status = r.status ?? 200;
    return { ok: status >= 200 && status < 300, status, headers: { get: (n: string) => r.headers?.[n.toLowerCase()] ?? null }, json: async () => r.body };
  };
  return { fetcher, log };
}
