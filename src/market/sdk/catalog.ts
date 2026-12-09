// Dataset & metric catalogue: every value a Market Object can read, where it comes from,
// its unit, and which data modes can supply it. Isomorphic (no Node/DOM imports).
// Endpoint facts verified against docs.coingecko.com on 2026-12-02 (see docs/MARKET_DATA.md).

export const DATASETS = ['coin', 'coin-history', 'category', 'pool', 'pool-history', 'pool-sample', 'recorded'] as const;
export type Dataset = (typeof DATASETS)[number];
export type Unit = 'USD' | '%' | 'count' | 'ratio' | 'score';
export type ValueKind = 'scalar' | 'series';
export type Mode = 'live' | 'historical' | 'sandbox';

export interface DatasetInfo {
  id: Dataset;
  label: string;
  kind: ValueKind;
  /** Upstream endpoint(s), relative to the CoinGecko API root. */
  endpoint: string;
  provider: 'coingecko' | 'geckoterminal' | 'mod';
  assetHint: string;
  description: string;
}

export interface MetricInfo {
  dataset: Dataset;
  id: string;
  label: string;
  unit: Unit;
  /** Upstream field the value is read from, or the calculation. */
  source: string;
  modes: readonly Mode[];
  notes?: string;
}

export const datasets: Readonly<Record<Dataset, DatasetInfo>> = {
  coin: { id: 'coin', label: 'Coin market snapshot', kind: 'scalar', provider: 'coingecko', endpoint: '/coins/markets?vs_currency=usd&ids=…&price_change_percentage=1h,24h,7d,30d', assetHint: 'CoinGecko coin id, e.g. solana, bitcoin, pax-gold', description: 'Current price, changes, volume and market cap. Batched: up to 250 ids per upstream call.' },
  'coin-history': { id: 'coin-history', label: 'Coin daily history', kind: 'series', provider: 'coingecko', endpoint: '/coins/{id}/market_chart?vs_currency=usd&days=N&interval=daily', assetHint: 'CoinGecko coin id', description: 'Daily (00:00 UTC) observations. The trailing intraday point the API appends is removed so every point is a completed UTC day.' },
  category: { id: 'category', label: 'Market category', kind: 'scalar', provider: 'coingecko', endpoint: '/coins/categories', assetHint: 'Category id, e.g. real-world-assets-rwa, tokenized-gold, tokenized-treasuries', description: 'Aggregate market cap, 24h market-cap change and 24h volume for a CoinGecko category, including tokenized real-world-asset categories.' },
  pool: { id: 'pool', label: 'Solana DEX pool', kind: 'scalar', provider: 'geckoterminal', endpoint: '/onchain/networks/solana/pools/multi/{addresses}', assetHint: 'Solana pool address', description: 'Liquidity, volume, price change and transaction counts for one pool. Batched: up to 30 addresses per upstream call.' },
  'pool-history': { id: 'pool-history', label: 'Solana pool daily OHLCV', kind: 'series', provider: 'geckoterminal', endpoint: '/onchain/networks/solana/pools/{address}/ohlcv/day?currency=usd&token=base', assetHint: 'Solana pool address', description: 'Daily candles (base-token price in USD). The current, incomplete day is removed. Up to 180 days.' },
  'pool-sample': { id: 'pool-sample', label: 'Solana pool sample', kind: 'scalar', provider: 'geckoterminal', endpoint: '/onchain/networks/solana/trending_pools?duration=… | /new_pools', assetHint: 'trending-5m | trending-1h | trending-6h | trending-24h | new', description: 'Aggregates over the FIRST PAGE (≤ 20 pools) of trending or newly created Solana pools. A sample, not network-wide totals.' },
  recorded: { id: 'recorded', label: 'MOD-recorded live series', kind: 'series', provider: 'mod', endpoint: '(none — built from live observations MOD has already retrieved)', assetHint: 'Wraps another scalar source + metric', description: 'Time series of a scalar live metric, recorded each time MOD refreshes it, retained ≤ 24 h. Used for liquidity and activity changes the API does not provide historically.' },
};

const ALL: readonly Mode[] = ['live', 'historical', 'sandbox'];
const LIVE: readonly Mode[] = ['live', 'sandbox'];

export const metricCatalog: readonly MetricInfo[] = [
  // coin
  { dataset: 'coin', id: 'price', label: 'Price', unit: 'USD', source: 'current_price', modes: ALL },
  { dataset: 'coin', id: 'change_1h', label: '1h price change', unit: '%', source: 'price_change_percentage_1h_in_currency', modes: LIVE },
  { dataset: 'coin', id: 'change_24h', label: '24h price change', unit: '%', source: 'price_change_percentage_24h_in_currency', modes: ALL, notes: 'Historical: computed from consecutive 00:00 UTC daily prices.' },
  { dataset: 'coin', id: 'change_7d', label: '7d price change', unit: '%', source: 'price_change_percentage_7d_in_currency', modes: ALL, notes: 'Historical: computed from daily prices 7 days apart.' },
  { dataset: 'coin', id: 'change_30d', label: '30d price change', unit: '%', source: 'price_change_percentage_30d_in_currency', modes: ALL, notes: 'Historical: computed from daily prices 30 days apart.' },
  { dataset: 'coin', id: 'volume_24h', label: '24h trading volume', unit: 'USD', source: 'total_volume', modes: ALL },
  { dataset: 'coin', id: 'market_cap', label: 'Market capitalization', unit: 'USD', source: 'market_cap', modes: ALL },
  { dataset: 'coin', id: 'market_cap_change_24h', label: '24h market-cap change', unit: '%', source: 'market_cap_change_percentage_24h', modes: ALL, notes: 'Historical: computed from consecutive daily market caps.' },
  { dataset: 'coin', id: 'range_24h_proxy', label: '24h high-low range (proxy — NOT volatility)', unit: '%', source: '100 × (high_24h − low_24h) / current_price', modes: LIVE, notes: 'A single-day range proxy. For realized volatility use the realizedVolatility transform on coin-history.' },
  // coin-history
  { dataset: 'coin-history', id: 'price', label: 'Daily price', unit: 'USD', source: 'prices[]', modes: ALL },
  { dataset: 'coin-history', id: 'market_cap', label: 'Daily market cap', unit: 'USD', source: 'market_caps[]', modes: ALL },
  { dataset: 'coin-history', id: 'volume', label: 'Daily 24h volume', unit: 'USD', source: 'total_volumes[]', modes: ALL },
  // category
  { dataset: 'category', id: 'market_cap', label: 'Category market cap', unit: 'USD', source: 'market_cap', modes: LIVE },
  { dataset: 'category', id: 'market_cap_change_24h', label: 'Category 24h market-cap change', unit: '%', source: 'market_cap_change_24h', modes: LIVE },
  { dataset: 'category', id: 'volume_24h', label: 'Category 24h volume', unit: 'USD', source: 'volume_24h', modes: LIVE },
  // pool
  { dataset: 'pool', id: 'reserve_usd', label: 'Pool liquidity (reserve)', unit: 'USD', source: 'attributes.reserve_in_usd', modes: LIVE },
  { dataset: 'pool', id: 'base_token_price_usd', label: 'Base token price', unit: 'USD', source: 'attributes.base_token_price_usd', modes: ALL, notes: 'Historical: daily candle close.' },
  { dataset: 'pool', id: 'fdv_usd', label: 'Fully diluted valuation', unit: 'USD', source: 'attributes.fdv_usd', modes: LIVE },
  { dataset: 'pool', id: 'market_cap_usd', label: 'Market cap (if verified)', unit: 'USD', source: 'attributes.market_cap_usd', modes: LIVE, notes: 'Null for unverified tokens.' },
  ...(['m5', 'h1', 'h6', 'h24'] as const).map((w) => ({ dataset: 'pool' as const, id: `volume_usd_${w}`, label: `Volume (${w})`, unit: 'USD' as const, source: `attributes.volume_usd.${w}`, modes: w === 'h24' ? ALL : LIVE, notes: w === 'h24' ? 'Historical: daily candle volume.' : undefined })),
  ...(['m5', 'h1', 'h6', 'h24'] as const).map((w) => ({ dataset: 'pool' as const, id: `price_change_${w}`, label: `Price change (${w})`, unit: '%' as const, source: `attributes.price_change_percentage.${w}`, modes: LIVE })),
  ...(['h1', 'h24'] as const).map((w) => ({ dataset: 'pool' as const, id: `transactions_${w}`, label: `Transactions (${w})`, unit: 'count' as const, source: `attributes.transactions.${w}.buys + sells`, modes: LIVE })),
  { dataset: 'pool', id: 'buyers_h24', label: 'Unique buyers (24h)', unit: 'count', source: 'attributes.transactions.h24.buyers', modes: LIVE },
  { dataset: 'pool', id: 'sellers_h24', label: 'Unique sellers (24h)', unit: 'count', source: 'attributes.transactions.h24.sellers', modes: LIVE },
  // pool-history
  { dataset: 'pool-history', id: 'close', label: 'Daily close (base token, USD)', unit: 'USD', source: 'ohlcv_list[][4]', modes: ALL },
  { dataset: 'pool-history', id: 'volume', label: 'Daily volume', unit: 'USD', source: 'ohlcv_list[][5]', modes: ALL },
  // pool-sample
  { dataset: 'pool-sample', id: 'pool_count', label: 'Pools in sample', unit: 'count', source: 'data.length (≤ 20, first page)', modes: LIVE },
  { dataset: 'pool-sample', id: 'sum_reserve_usd', label: 'Sample liquidity', unit: 'USD', source: 'Σ reserve_in_usd', modes: LIVE },
  { dataset: 'pool-sample', id: 'sum_volume_usd_h1', label: 'Sample 1h volume', unit: 'USD', source: 'Σ volume_usd.h1', modes: LIVE },
  { dataset: 'pool-sample', id: 'sum_volume_usd_h24', label: 'Sample 24h volume', unit: 'USD', source: 'Σ volume_usd.h24', modes: LIVE },
  { dataset: 'pool-sample', id: 'sum_transactions_h1', label: 'Sample 1h transactions', unit: 'count', source: 'Σ transactions.h1.buys + sells', modes: LIVE },
  { dataset: 'pool-sample', id: 'sum_transactions_h24', label: 'Sample 24h transactions', unit: 'count', source: 'Σ transactions.h24.buys + sells', modes: LIVE },
  { dataset: 'pool-sample', id: 'median_price_change_h24', label: 'Sample median 24h price change', unit: '%', source: 'median(price_change_percentage.h24)', modes: LIVE },
  // recorded
  { dataset: 'recorded', id: 'value', label: 'Recorded value of the wrapped metric', unit: 'score', source: 'MOD observation log', modes: ['live', 'sandbox'], notes: 'Unit is that of the wrapped metric. Needs ≥ 2 observations inside the window.' },
];

export function metricInfo(dataset: Dataset, metric: string): MetricInfo | undefined {
  return metricCatalog.find((m) => m.dataset === dataset && m.id === metric);
}

export const POOL_SAMPLES = ['trending-5m', 'trending-1h', 'trending-6h', 'trending-24h', 'new'] as const;
export const RECORDABLE: readonly Dataset[] = ['coin', 'category', 'pool', 'pool-sample'];

/** Curated asset suggestions. Coin and category ids were confirmed against live CoinGecko responses on 2026-12-02. */
export const SUGGESTED_COINS = ['solana', 'bitcoin', 'ethereum', 'bonk', 'jupiter-exchange-solana', 'dogwifcoin', 'pax-gold', 'tether-gold'] as const;
export const RWA_CATEGORIES = ['real-world-assets-rwa', 'tokenized-gold', 'tokenized-stock', 'tokenized-treasuries', 'tokenized-commodities', 'tokenized-t-bills', 'tokenized-private-credit', 'real-estate'] as const;

export const ATTRIBUTION = {
  coingecko: { text: 'Data by CoinGecko API', href: 'https://www.coingecko.com/en/api' },
  geckoterminal: { text: 'On-chain data provided by GeckoTerminal', href: 'https://www.geckoterminal.com' },
} as const;
export type AttributionKey = keyof typeof ATTRIBUTION;
