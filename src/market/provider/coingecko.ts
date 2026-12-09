// CoinGecko / GeckoTerminal provider: request builders, payload validation and mapping.
// Every path, parameter and field here is taken from docs.coingecko.com (read 2026-12-02);
// nothing is inferred beyond what is documented or observed. See docs/MARKET_DATA.md.
import * as z from 'zod';
import { AppError } from '../../platform/errors.ts';
import { median, type Point } from '../sdk/math.ts';

export type Plan = 'pro' | 'demo';
export const BASE_URL: Readonly<Record<Plan, string>> = { pro: 'https://pro-api.coingecko.com/api/v3', demo: 'https://api.coingecko.com/api/v3' };
export const KEY_HEADER: Readonly<Record<Plan, string>> = { pro: 'x-cg-pro-api-key', demo: 'x-cg-demo-api-key' };
export const LIMITS = { coinIdsPerCall: 250, poolAddressesPerCall: 30, poolOhlcvMax: 1000 } as const;
const DAY = 86_400_000;

const num = z.union([z.number(), z.string(), z.null()]).optional();
export const toNum = (x: unknown): number | null => {
  if (x === null || x === undefined || x === '') return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};
const pair = z.tuple([z.number(), z.union([z.number(), z.null()])]);

function parse<T>(schema: z.ZodType<T>, data: unknown, what: string): T {
  const r = schema.safeParse(data);
  if (!r.success) throw new AppError('UPSTREAM_INVALID', `Malformed CoinGecko ${what} response`, { details: r.error.issues.slice(0, 5).map((i) => ({ path: i.path.join('.'), message: i.message })) });
  return r.data;
}

// ---- /coins/markets -------------------------------------------------------------
export const coinMarketsPayload = z.array(z.looseObject({
  id: z.string().min(1).max(200), symbol: z.string().max(50).nullish(), name: z.string().max(200).nullish(),
  current_price: num, market_cap: num, total_volume: num, high_24h: num, low_24h: num,
  price_change_percentage_24h: num, market_cap_change_percentage_24h: num,
  price_change_percentage_1h_in_currency: num, price_change_percentage_24h_in_currency: num,
  price_change_percentage_7d_in_currency: num, price_change_percentage_30d_in_currency: num,
  last_updated: z.string().max(64).nullish(),
})).max(LIMITS.coinIdsPerCall);

export interface CoinValues { values: Record<string, number | null>; name: string; symbol: string; lastUpdated: string | null }

export const coinMarketsPath = (ids: readonly string[], category?: string) =>
  category
    ? `/coins/markets?vs_currency=usd&category=${encodeURIComponent(category)}&per_page=250&page=1&price_change_percentage=1h,24h,7d,30d`
    : `/coins/markets?vs_currency=usd&ids=${ids.map(encodeURIComponent).join(',')}&per_page=${Math.min(250, ids.length)}&price_change_percentage=1h,24h,7d,30d`;

export function mapCoinMarkets(data: unknown): Map<string, CoinValues> {
  const out = new Map<string, CoinValues>();
  for (const x of parse(coinMarketsPayload, data, 'coin markets')) {
    const price = toNum(x.current_price), hi = toNum(x.high_24h), lo = toNum(x.low_24h);
    out.set(x.id, {
      name: x.name ?? x.id, symbol: String(x.symbol ?? x.id).toUpperCase(), lastUpdated: x.last_updated ?? null,
      values: {
        price,
        change_1h: toNum(x.price_change_percentage_1h_in_currency),
        change_24h: toNum(x.price_change_percentage_24h_in_currency) ?? toNum(x.price_change_percentage_24h),
        change_7d: toNum(x.price_change_percentage_7d_in_currency),
        change_30d: toNum(x.price_change_percentage_30d_in_currency),
        volume_24h: toNum(x.total_volume),
        market_cap: toNum(x.market_cap),
        market_cap_change_24h: toNum(x.market_cap_change_percentage_24h),
        range_24h_proxy: price !== null && price > 0 && hi !== null && lo !== null ? (100 * (hi - lo)) / price : null,
      },
    });
  }
  return out;
}

// ---- /coins/{id}/market_chart  and  /market_chart/range ---------------------------
export const marketChartPayload = z.looseObject({ prices: z.array(pair).max(5000), market_caps: z.array(pair).max(5000), total_volumes: z.array(pair).max(5000) });
export const marketChartPath = (id: string, days: number) => `/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}&interval=daily`;
/** Documented formats for from/to include YYYY-MM-DD; we use that (the UNIX unit is not documented). */
export const marketChartRangePath = (id: string, from: string, to: string) => `/coins/${encodeURIComponent(id)}/market_chart/range?vs_currency=usd&from=${from}&to=${to}&interval=daily`;

export interface DailySeries { price: Point[]; market_cap: Point[]; volume: Point[] }

/**
 * Keeps only completed 00:00 UTC daily points. The API appends a final intraday point
 * (observed 2026-12-02); it is dropped so returns are computed on equal daily spacing.
 */
export function mapMarketChart(data: unknown): DailySeries {
  const d = parse(marketChartPayload, data, 'market chart');
  const clean = (rows: [number, number | null][]): Point[] => {
    const seen = new Set<number>();
    return rows
      .filter((r): r is [number, number] => r[1] !== null && Number.isFinite(r[1]) && r[0] % DAY === 0)
      .filter((r) => (seen.has(r[0]) ? false : (seen.add(r[0]), true)))
      .sort((a, b) => a[0] - b[0])
      .map((r) => [r[0], r[1]] as const);
  };
  return { price: clean(d.prices), market_cap: clean(d.market_caps), volume: clean(d.total_volumes) };
}

// ---- /coins/categories ----------------------------------------------------------
export const categoriesPayload = z.array(z.looseObject({
  id: z.string().min(1).max(200), name: z.string().max(300).nullish(),
  market_cap: num, market_cap_change_24h: num, volume_24h: num, updated_at: z.string().max(64).nullish(),
})).max(5000);
export const CATEGORIES_PATH = '/coins/categories';
export function mapCategories(data: unknown): Map<string, { name: string; values: Record<string, number | null>; updatedAt: string | null }> {
  return new Map(parse(categoriesPayload, data, 'categories').map((c) => [c.id, {
    name: c.name ?? c.id, updatedAt: c.updated_at ?? null,
    values: { market_cap: toNum(c.market_cap), market_cap_change_24h: toNum(c.market_cap_change_24h), volume_24h: toNum(c.volume_24h) },
  }]));
}

// ---- On-chain pools ---------------------------------------------------------------
const windows = z.looseObject({ m5: num, h1: num, h6: num, h24: num }).nullish();
const tx = z.looseObject({ buys: num, sells: num, buyers: num, sellers: num }).nullish();
export const poolAttributes = z.looseObject({
  address: z.string().min(1).max(200), name: z.string().max(300).nullish(),
  base_token_price_usd: num, reserve_in_usd: num, fdv_usd: num, market_cap_usd: num,
  pool_created_at: z.string().max(64).nullish(),
  price_change_percentage: windows, volume_usd: windows,
  transactions: z.looseObject({ h1: tx, h24: tx }).nullish(),
});
export const poolListPayload = z.looseObject({ data: z.array(z.looseObject({ id: z.string().max(300).optional(), attributes: poolAttributes })).max(100) });

export const trendingPoolsPath = (duration: '5m' | '1h' | '6h' | '24h') => `/onchain/networks/solana/trending_pools?duration=${duration}&page=1`;
export const NEW_POOLS_PATH = '/onchain/networks/solana/new_pools?page=1';
export const poolsMultiPath = (addresses: readonly string[]) => `/onchain/networks/solana/pools/multi/${addresses.map(encodeURIComponent).join(',')}`;
export const poolOhlcvPath = (address: string, limit: number, beforeSeconds?: number) =>
  `/onchain/networks/solana/pools/${encodeURIComponent(address)}/ohlcv/day?aggregate=1&limit=${limit}&currency=usd&token=base${beforeSeconds ? `&before_timestamp=${beforeSeconds}` : ''}`;

export interface PoolValues { address: string; name: string; createdAt: string | null; values: Record<string, number | null> }
type PoolAttrs = z.infer<typeof poolAttributes>;

const sumTx = (t: z.infer<typeof tx>) => { const b = toNum(t?.buys), s = toNum(t?.sells); return b === null && s === null ? null : (b ?? 0) + (s ?? 0); };
export function mapPoolAttributes(a: PoolAttrs): PoolValues {
  const values: Record<string, number | null> = {
    reserve_usd: toNum(a.reserve_in_usd), base_token_price_usd: toNum(a.base_token_price_usd), fdv_usd: toNum(a.fdv_usd), market_cap_usd: toNum(a.market_cap_usd),
    transactions_h1: sumTx(a.transactions?.h1), transactions_h24: sumTx(a.transactions?.h24),
    buyers_h24: toNum(a.transactions?.h24?.buyers), sellers_h24: toNum(a.transactions?.h24?.sellers),
  };
  for (const w of ['m5', 'h1', 'h6', 'h24'] as const) {
    values[`volume_usd_${w}`] = toNum(a.volume_usd?.[w]);
    values[`price_change_${w}`] = toNum(a.price_change_percentage?.[w]);
  }
  return { address: a.address, name: a.name ?? a.address, createdAt: a.pool_created_at ?? null, values };
}

export function mapPoolList(data: unknown): PoolValues[] {
  return parse(poolListPayload, data, 'pool list').data.map((d) => mapPoolAttributes(d.attributes));
}

/** Aggregates over a pool sample. Sums ignore missing values; null if no pool reports the field. */
export function aggregatePoolSample(pools: readonly PoolValues[]): Record<string, number | null> {
  const sum = (k: string) => { const v = pools.map((p) => p.values[k]).filter((x): x is number => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
  return {
    pool_count: pools.length,
    sum_reserve_usd: sum('reserve_usd'),
    sum_volume_usd_h1: sum('volume_usd_h1'),
    sum_volume_usd_h24: sum('volume_usd_h24'),
    sum_transactions_h1: sum('transactions_h1'),
    sum_transactions_h24: sum('transactions_h24'),
    median_price_change_h24: median(pools.map((p) => p.values.price_change_h24).filter((x): x is number => x !== null)),
  };
}

export const ohlcvPayload = z.looseObject({
  data: z.looseObject({ attributes: z.looseObject({ ohlcv_list: z.array(z.array(z.union([z.number(), z.null()])).min(6).max(6)).max(LIMITS.poolOhlcvMax) }) }),
});
/** [timestamp(s), open, high, low, close, volume]; sorted ascending; incomplete current day removed. */
export function mapPoolOhlcv(data: unknown, retrievedAtMs: number): { close: Point[]; volume: Point[] } {
  const rows = parse(ohlcvPayload, data, 'pool OHLCV').data.attributes.ohlcv_list
    .map((r) => ({ t: (r[0] ?? NaN) * 1000, close: r[4], volume: r[5] }))
    .filter((r) => Number.isFinite(r.t) && r.t % DAY === 0 && r.t + DAY <= retrievedAtMs)
    .sort((a, b) => a.t - b.t);
  return {
    close: rows.filter((r) => typeof r.close === 'number').map((r) => [r.t, r.close as number] as const),
    volume: rows.filter((r) => typeof r.volume === 'number').map((r) => [r.t, r.volume as number] as const),
  };
}

// ---- Error classification ---------------------------------------------------------
const errorBody = z.looseObject({ status: z.looseObject({ error_code: z.number().optional(), error_message: z.string().optional() }).optional(), error: z.unknown().optional() });

/** Maps an HTTP failure to a MOD error. Upstream messages are not forwarded to clients. */
export function classifyFailure(status: number, body: unknown, retryAfterSeconds?: number): AppError {
  const b = errorBody.safeParse(body);
  const code = b.success ? b.data.status?.error_code : undefined;
  if (code === 10005) return new AppError('PLAN_RESTRICTED', 'This CoinGecko endpoint is not included in the configured plan');
  if (status === 401 || status === 403 || code === 10002 || code === 10010 || code === 10011)
    return new AppError('PROVIDER_REJECTED', `CoinGecko rejected the API key (HTTP ${status}${code ? `, code ${code}` : ''}). Check CG_API_KEY and CG_PLAN.`);
  if (status === 429) return new AppError('UPSTREAM_UNAVAILABLE', 'CoinGecko rate limit reached (HTTP 429)', retryAfterSeconds ? { retryAfterSeconds } : {});
  if (status === 400 || code === 10014) return new AppError('UPSTREAM_INVALID', `CoinGecko rejected the request parameters (HTTP ${status})`);
  return new AppError('UPSTREAM_UNAVAILABLE', `CoinGecko responded ${status}`);
}
