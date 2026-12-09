import type { MarketRow, MarketSnapshot } from './types.ts';

/**
 * Game dataset: coin rows plus ONE aggregate row over the returned Solana trending-pool
 * sample (not network-wide totals). asOf is the older of the two retrieval times.
 */
export function gameSnapshot(coins: MarketSnapshot, pools: Pick<MarketSnapshot, 'rows'> & Partial<MarketSnapshot>): MarketSnapshot {
  const sum = (metric: 'volume' | 'liquidity') => {
    const v = pools.rows.map((r) => r[metric]).filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
    return v.length ? v.reduce((a, b) => a + b, 0) : null;
  };
  const aggregate: MarketRow = { id: 'solana-pools', name: 'Solana trending pools (sample)', price: null, change: null, range: null, marketCap: null, volume: sum('volume'), liquidity: sum('liquidity') };
  const asOf = coins.asOf && pools.asOf ? [coins.asOf, pools.asOf].sort()[0]! : null;
  const ages = [coins.ageSeconds, pools.ageSeconds].filter((x): x is number => typeof x === 'number');
  const out: MarketSnapshot = { ...coins, source: 'game', asOf, rows: [...coins.rows, aggregate], poolSampleSize: pools.rows.length };
  if (ages.length) out.ageSeconds = Math.max(...ages);
  return out;
}
