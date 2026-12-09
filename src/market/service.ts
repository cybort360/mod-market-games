import * as z from 'zod';
import { AppError } from '../platform/errors.ts';
import { demoSnapshot, coinIds } from './fixtures.ts';
import { gameSnapshot } from './snapshot.ts';
import type { CoinGeckoSource } from './ingestion/source.ts';
import type { MarketRow, MarketSnapshot } from './types.ts';

// Legacy v0.2/v0.3 snapshot endpoint (/api/market). Now served through the central ingestion
// gateway, so it shares cache, batching, budget and backoff with Market Object evaluation.
export const marketQuery = z.object({
  source: z.enum(['coins', 'pools', 'game']).default('coins'),
  mode: z.preprocess((v) => (v === 'demo' ? 'sandbox' : v), z.enum(['sandbox', 'live']).default('sandbox')),
  scenario: z.enum(['normal', 'storm', 'quiet']).default('normal'),
});
export type MarketQuery = z.infer<typeof marketQuery>;

export function parseMarketQuery(params: URLSearchParams): MarketQuery {
  const r = marketQuery.safeParse(Object.fromEntries([...params].filter(([k]) => ['source', 'mode', 'scenario'].includes(k))));
  if (!r.success) throw new AppError('VALIDATION_FAILED', 'Invalid source, mode or scenario', { details: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
  return r.data;
}

export function createSnapshotService(source: CoinGeckoSource | null) {
  async function live(kind: 'coins' | 'pools'): Promise<MarketSnapshot> {
    if (!source) throw new AppError('LIVE_DATA_NOT_CONFIGURED', 'Set CG_API_KEY on the server to use live data');
    if (kind === 'coins') {
      const got = await Promise.all(coinIds.map((id) => source.coin(id, 60_000, 0)));
      const rows: MarketRow[] = got.flatMap((c, i) => (c.value ? [{ id: coinIds[i]!, name: c.value.symbol, price: c.value.values.price!, change: c.value.values.change_24h ?? null, volume: c.value.values.volume_24h ?? null, marketCap: c.value.values.market_cap ?? null, range: c.value.values.range_24h_proxy ?? null, liquidity: null, updatedAt: c.value.lastUpdated }] : []));
      if (!rows.length) throw new AppError('UPSTREAM_UNAVAILABLE', 'No market observations returned');
      const oldest = Math.min(...got.map((c) => c.retrievedAt));
      return { source: 'coins', mode: 'live', asOf: new Date(oldest).toISOString(), provider: 'CoinGecko', rows, cached: got.every((c) => c.cached), ageSeconds: Math.round((Date.now() - oldest) / 1000) };
    }
    const s = await source.poolSample('trending-24h', 60_000, 0);
    const rows: MarketRow[] = s.value.pools.map((p) => ({ id: p.address, name: p.name, price: p.values.base_token_price_usd ?? null, change: p.values.price_change_h24 ?? null, volume: p.values.volume_usd_h24 ?? null, liquidity: p.values.reserve_usd ?? null, marketCap: p.values.market_cap_usd ?? null, range: null, network: 'solana' }));
    return { source: 'pools', mode: 'live', asOf: new Date(s.retrievedAt).toISOString(), provider: 'CoinGecko (GeckoTerminal on-chain)', rows, cached: s.cached, ageSeconds: Math.round((Date.now() - s.retrievedAt) / 1000) };
  }
  return {
    async snapshot({ source: src, mode, scenario }: MarketQuery): Promise<MarketSnapshot> {
      const load = (k: 'coins' | 'pools') => (mode === 'live' ? live(k) : Promise.resolve(demoSnapshot(k, scenario)));
      if (src === 'game') { const [c, p] = await Promise.all([load('coins'), load('pools')]); return gameSnapshot(c, p); }
      return load(src);
    },
  };
}
export type SnapshotService = ReturnType<typeof createSnapshotService>;
