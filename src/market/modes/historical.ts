import { AppError } from '../../platform/errors.ts';
import { datasets } from '../sdk/catalog.ts';
import type { Datum } from '../sdk/evaluate.ts';
import type { Point } from '../sdk/math.ts';
import type { SourceRef } from '../sdk/schema.ts';
import type { CoinGeckoSource } from '../ingestion/source.ts';
import type { DataProvider } from './types.ts';

const DAY = 86_400_000;
const LOOKBACK = 366;

/**
 * Historical scenario mode: values as of 00:00 UTC on `asOf`, computed only from historical
 * observations CoinGecko actually provides (market_chart/range daily, pool OHLCV daily).
 * Datasets with no documented history (categories, pool samples, live-only pool fields,
 * 1h change, high-low range) are reported missing — never approximated.
 */
/**
 * `rangeEnd` (replays): fetch history once up to the END of a replay window and read each day from it,
 * so a 30-day replay costs one request per asset instead of thirty.
 */
export function createHistoricalProvider(source: CoinGeckoSource, o: { asOf: string; rangeEnd?: string; rangeStart?: string; now?: () => number; maxDays?: number }): DataProvider {
  const now = o.now ?? Date.now;
  const asOfMs = Date.parse(o.asOf + 'T00:00:00Z');
  const todayMs = Math.floor(now() / DAY) * DAY;
  const maxDays = o.maxDays ?? 365;
  if (!(asOfMs < todayMs)) throw new AppError('VALIDATION_FAILED', 'Historical date must be a completed UTC day before today');
  if (todayMs - asOfMs > maxDays * DAY) throw new AppError('VALIDATION_FAILED', `Historical date must be within the last ${maxDays} days`);

  const at = (pts: Point[], t: number) => pts.find((p) => p[0] === t)?.[1] ?? null;
  const change = (pts: Point[], days: number) => { const a = at(pts, asOfMs - days * DAY), b = at(pts, asOfMs); return a && b !== null ? (b / a - 1) * 100 : null; };
  const unavailable = (ref: SourceRef) => new AppError('DATA_UNAVAILABLE', `${datasets[ref.dataset].label} has no historical data from CoinGecko; use live or sandbox mode`);
  const prov = (ref: SourceRef, retrievedAt: number, cached: boolean) => ({
    provider: datasets[ref.dataset].provider === 'geckoterminal' ? ('geckoterminal' as const) : ('coingecko' as const),
    endpoint: ref.dataset.startsWith('pool') ? '/onchain/networks/solana/pools/{address}/ohlcv/day?before_timestamp=…' : '/coins/{id}/market_chart/range?from=…&to=…&interval=daily',
    mode: 'historical' as const, dataTimestamp: new Date(asOfMs).toISOString(), retrievedAt: new Date(retrievedAt).toISOString(), cached, servedAfterFailure: false,
    notes: [`As of ${o.asOf} 00:00 UTC.`],
  });
  const endMs = o.rangeEnd ? Date.parse(o.rangeEnd + 'T00:00:00Z') : asOfMs;
  const fetchEnd = o.rangeEnd ?? o.asOf;
  // The fetched window is anchored on the replay (start..end), so every day of a replay shares one cache key.
  const extraDays = Math.max(0, Math.round((endMs - (o.rangeStart ? Date.parse(o.rangeStart + 'T00:00:00Z') : asOfMs)) / DAY));
  const beforeSeconds = endMs / 1000 + 86_399; // candle containing the (range) end

  return {
    mode: 'historical',
    async fetch(ref): Promise<Datum> {
      switch (ref.dataset) {
        case 'coin': {
          const c = await source.coinRange(ref.assetId, fetchEnd, LOOKBACK + extraDays);
          const { price, market_cap, volume } = c.value;
          if (at(price, asOfMs) === null) throw new AppError('DATA_UNAVAILABLE', `No daily observation for "${ref.assetId}" on ${o.asOf}`);
          const values = {
            price: at(price, asOfMs), change_1h: null, change_24h: change(price, 1), change_7d: change(price, 7), change_30d: change(price, 30),
            volume_24h: at(volume, asOfMs), market_cap: at(market_cap, asOfMs), market_cap_change_24h: change(market_cap, 1), range_24h_proxy: null,
          };
          return { kind: 'scalar', values, provenance: { ...prov(ref, c.retrievedAt, c.cached), notes: [`As of ${o.asOf} 00:00 UTC. Changes computed from daily observations; 1h change and high-low range are not available historically.`] } };
        }
        case 'coin-history': {
          const c = await source.coinRange(ref.assetId, fetchEnd, LOOKBACK + extraDays);
          const cut = (pts: Point[]) => pts.filter((p) => p[0] <= asOfMs).slice(-ref.days);
          const s = { price: cut(c.value.price), market_cap: cut(c.value.market_cap), volume: cut(c.value.volume) };
          if (!s.price.length) throw new AppError('DATA_UNAVAILABLE', `No history for "${ref.assetId}" before ${o.asOf}`);
          return { kind: 'series', series: s, provenance: prov(ref, c.retrievedAt, c.cached) };
        }
        case 'pool': {
          const c = await source.poolHistory(ref.assetId, 2 + extraDays, { ttlMs: 0, lastGoodMs: 0, beforeSeconds });
          const close = at(c.value.close, asOfMs), vol = at(c.value.volume, asOfMs);
          if (close === null) throw new AppError('DATA_UNAVAILABLE', `No daily candle for pool on ${o.asOf}`);
          const values: Record<string, number | null> = { base_token_price_usd: close, volume_usd_h24: vol };
          return { kind: 'scalar', values, provenance: { ...prov(ref, c.retrievedAt, c.cached), notes: [`Daily candle for ${o.asOf}. Liquidity, transactions and other live pool fields have no history.`] } };
        }
        case 'pool-history': {
          if (todayMs - asOfMs + (ref.days + extraDays) * DAY > 180 * DAY) throw new AppError('DATA_UNAVAILABLE', 'Pool OHLCV history is limited to about 6 months on Demo/Basic plans');
          const c = await source.poolHistory(ref.assetId, ref.days + extraDays, { ttlMs: 0, lastGoodMs: 0, beforeSeconds });
          const cut = (pts: Point[]) => pts.filter((p) => p[0] <= asOfMs).slice(-ref.days);
          return { kind: 'series', series: { close: cut(c.value.close), volume: cut(c.value.volume) }, provenance: prov(ref, c.retrievedAt, c.cached) };
        }
        default:
          throw unavailable(ref);
      }
    },
  };
}
