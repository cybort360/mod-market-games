import type { MetricId } from '../metrics.ts';
import { MARKET_OBJECT_SCHEMA_VERSION, parseMarketObject, type MarketObject, type SourceRef } from './schema.ts';

/**
 * Compiles a v0.2/v0.3 inline rule {asset, metric, min, max, low, high} into an equivalent
 * Market Object, so all game bindings go through one evaluation path.
 *   asset "solana-pools" → Solana trending-pool sample (24h); otherwise a CoinGecko coin.
 * Unsupported combinations return a reason instead of an object (the game then refuses to play),
 * exactly as v0.2 produced null for those inputs.
 */
const COIN_METRIC: Readonly<Record<MetricId, string | null>> = { change: 'change_24h', range: 'range_24h_proxy', volume: 'volume_24h', price: 'price', marketCap: 'market_cap', liquidity: null };
const POOL_METRIC: Readonly<Record<MetricId, string | null>> = { volume: 'sum_volume_usd_h24', liquidity: 'sum_reserve_usd', change: null, range: null, price: null, marketCap: null };

export interface LegacyRule { target: string; asset: string; metric: MetricId; min: number; max: number; low: number; high: number }

export function compileLegacyRule(rule: LegacyRule, id = `rule.${rule.target}`): { object: MarketObject } | { error: string } {
  const pool = rule.asset === 'solana-pools';
  const metric = (pool ? POOL_METRIC : COIN_METRIC)[rule.metric];
  if (!metric) return { error: `${rule.metric} is not available for ${pool ? 'the Solana pool sample' : 'coins'}` };
  if (!pool && !/^[a-z0-9][a-z0-9-]{0,99}$/.test(rule.asset)) return { error: `invalid asset id ${rule.asset}` };
  const source: SourceRef = pool ? { dataset: 'pool-sample', network: 'solana', assetId: 'trending-24h' } : { dataset: 'coin', assetId: rule.asset };
  try {
    const object = parseMarketObject({
      schemaVersion: MARKET_OBJECT_SCHEMA_VERSION,
      id: id.toLowerCase().replace(/[^a-z0-9.-]/g, '-').padEnd(3, '-').slice(0, 64),
      name: `${rule.asset} ${rule.metric} → ${rule.target}`,
      provider: 'coingecko',
      asset: { id: pool ? 'trending-24h' : rule.asset, kind: pool ? 'pool-sample' : 'coin' },
      metric: { label: rule.metric, unit: rule.metric === 'change' || rule.metric === 'range' ? '%' : 'USD' },
      window: rule.metric === 'price' || rule.metric === 'marketCap' || rule.metric === 'liquidity' ? 'point-in-time' : '24h',
      refreshSeconds: 60,
      methodology: 'Inline studio rule (spec v1/v2 form): metric normalized over the input range and mapped linearly to the output range.',
      transform: { op: 'metric', source, metric },
      input: { min: rule.min, max: rule.max },
      output: { low: rule.low, high: rule.high },
      stalenessSeconds: 900,
      policy: { onMissing: 'reject', onStale: 'flag', onProviderFailure: 'reject', maxLastGoodSeconds: 0 },
    });
    return { object };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
