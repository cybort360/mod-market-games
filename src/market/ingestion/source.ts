import type { Logger } from '../../platform/logger.ts';
import {
  CATEGORIES_PATH, LIMITS, NEW_POOLS_PATH, aggregatePoolSample, coinMarketsPath, mapCategories, mapCoinMarkets, mapMarketChart, mapPoolList,
  mapPoolOhlcv, marketChartPath, marketChartRangePath, poolOhlcvPath, poolsMultiPath, trendingPoolsPath,
  type CoinValues, type DailySeries, type PoolValues,
} from '../provider/coingecko.ts';
import { createBatcher } from './batcher.ts';
import type { Cached, Ingestion } from './ingestion.ts';

const DAY = 86_400_000;
/** History requests are bucketed so objects asking for 8, 20 or 31 days share one upstream call. */
export const HISTORY_BUCKETS = [8, 31, 61, 91, 181, 366] as const;
export const bucketDays = (days: number) => HISTORY_BUCKETS.find((b) => b >= days + 1) ?? 366;

export const TTL = { coins: 60_000, pools: 60_000, sample: 60_000, categories: 300_000, history: 3_600_000, historical: 6 * 3_600_000 } as const;

/**
 * Dataset-level access to CoinGecko through the central ingestion gateway.
 * Coins and pools are batched; everything else is single-flight + cached per request key.
 */
export function createCoinGeckoSource(ingestion: Ingestion, o: { batchWindowMs?: number; now?: () => number; retentionMs?: number; log?: Logger } = {}) {
  const now = o.now ?? Date.now;
  const retentionMs = o.retentionMs ?? 86_400_000;
  const coins = createBatcher<CoinValues>({
    windowMs: o.batchWindowMs ?? 15, maxPerCall: LIMITS.coinIdsPerCall, now, retentionMs,
    load: async (ids) => {
      const sorted = [...ids].sort();
      const r = await ingestion.request({ key: `coins/markets:${sorted.join(',')}`, group: 'coins/markets', path: coinMarketsPath(sorted), ttlMs: 0, map: mapCoinMarkets });
      return { items: r.value, retrievedAt: r.retrievedAt };
    },
  });
  const pools = createBatcher<PoolValues>({
    windowMs: o.batchWindowMs ?? 15, maxPerCall: LIMITS.poolAddressesPerCall, now, retentionMs,
    load: async (ids) => {
      const sorted = [...ids].sort();
      const r = await ingestion.request({ key: `pools/multi:${sorted.join(',')}`, group: 'onchain', path: poolsMultiPath(sorted), ttlMs: 0, map: (j) => new Map(mapPoolList(j).map((p) => [p.address, p])) });
      return { items: r.value, retrievedAt: r.retrievedAt };
    },
  });

  return {
    coin: (id: string, ttlMs: number, lastGoodMs: number) => coins.get(id, Math.max(ttlMs, TTL.coins), lastGoodMs),
    pool: (address: string, ttlMs: number, lastGoodMs: number) => pools.get(address, Math.max(ttlMs, TTL.pools), lastGoodMs),
    categories: (ttlMs: number, lastGoodMs: number) =>
      ingestion.request({ key: 'categories', group: 'coins/categories', path: CATEGORIES_PATH, ttlMs: Math.max(ttlMs, TTL.categories), lastGoodMs, map: mapCategories }),
    poolSample(sample: string, ttlMs: number, lastGoodMs: number): Promise<Cached<{ pools: PoolValues[]; aggregate: Record<string, number | null> }>> {
      const path = sample === 'new' ? NEW_POOLS_PATH : trendingPoolsPath(sample.replace('trending-', '') as '5m' | '1h' | '6h' | '24h');
      return ingestion.request({ key: `pool-sample:${sample}`, group: 'onchain', path, ttlMs: Math.max(ttlMs, TTL.sample), lastGoodMs, map: (j) => { const p = mapPoolList(j); return { pools: p, aggregate: aggregatePoolSample(p) }; } });
    },
    coinHistory(id: string, days: number, ttlMs: number, lastGoodMs: number): Promise<Cached<DailySeries>> {
      const b = bucketDays(days);
      return ingestion.request({ key: `market_chart:${id}:${b}`, group: 'coins/history', path: marketChartPath(id, b), ttlMs: Math.max(ttlMs, TTL.history), lastGoodMs, map: mapMarketChart });
    },
    /** Daily history window ending at `asOf` (YYYY-MM-DD, inclusive) covering `lookbackDays` before it. */
    coinRange(id: string, asOf: string, lookbackDays: number): Promise<Cached<DailySeries>> {
      const end = Date.parse(asOf + 'T00:00:00Z');
      const from = new Date(end - lookbackDays * DAY).toISOString().slice(0, 10);
      const to = new Date(end + DAY).toISOString().slice(0, 10);
      return ingestion.request({ key: `market_chart/range:${id}:${from}:${to}`, group: 'coins/history', path: marketChartRangePath(id, from, to), ttlMs: TTL.historical, lastGoodMs: 0, map: mapMarketChart });
    },
    poolHistory(address: string, days: number, opts: { ttlMs: number; lastGoodMs: number; beforeSeconds?: number }) {
      const limit = Math.min(days + 1, 181);
      return ingestion.request({
        key: `ohlcv:${address}:${limit}:${opts.beforeSeconds ?? 'now'}`, group: 'onchain', path: poolOhlcvPath(address, limit, opts.beforeSeconds),
        ttlMs: Math.max(opts.ttlMs, opts.beforeSeconds ? TTL.historical : TTL.history), lastGoodMs: opts.lastGoodMs,
        map: (j, retrievedAt) => mapPoolOhlcv(j, opts.beforeSeconds ? Math.min(retrievedAt, (opts.beforeSeconds + 1) * 1000) : retrievedAt),
      });
    },
    sweep() { coins.sweep(); pools.sweep(); ingestion.sweep(); },
    stats: () => ({ coinBatcher: coins.stats(), poolBatcher: pools.stats() }),
  };
}
export type CoinGeckoSource = ReturnType<typeof createCoinGeckoSource>;
