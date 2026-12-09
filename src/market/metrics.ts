// Market metric catalogue shared by the studio, the runtime and the spec schema.
export const METRIC_IDS = ['change', 'range', 'volume', 'liquidity', 'price', 'marketCap'] as const;
export type MetricId = (typeof METRIC_IDS)[number];
export type MetricUnit = '%' | 'USD';

export interface MetricInfo { label: string; unit: MetricUnit; min: number; max: number }

export const metrics: Readonly<Record<MetricId, MetricInfo>> = {
  change: { label: '24h price change', unit: '%', min: -20, max: 20 },
  range: { label: '24h high-low range proxy', unit: '%', min: 0, max: 25 },
  volume: { label: '24h volume', unit: 'USD', min: 0, max: 1e9 },
  liquidity: { label: 'Pool liquidity', unit: 'USD', min: 0, max: 1e6 },
  price: { label: 'Price', unit: 'USD', min: 0, max: 200 },
  marketCap: { label: 'Market capitalization', unit: 'USD', min: 0, max: 1e10 },
};

/** Assets the studio offers. `solana-pools` is the aggregate of the trending-pool sample. */
export const ASSETS: readonly (readonly [id: string, label: string])[] = [
  ['solana-pools', 'Solana trending pools (sample)'],
  ['solana', 'SOL'],
  ['bitcoin', 'BTC'],
  ['ethereum', 'ETH'],
  ['bonk', 'BONK'],
  ['jupiter-exchange-solana', 'JUP'],
  ['dogwifcoin', 'WIF'],
];
