import { AppError } from '../../platform/errors.ts';
import { datasets } from '../sdk/catalog.ts';
import type { Datum, Provenance } from '../sdk/evaluate.ts';
import { sourceKey, type SourceRef } from '../sdk/schema.ts';
import type { Cached } from '../ingestion/ingestion.ts';
import type { Recorder } from '../ingestion/recorder.ts';
import type { CoinGeckoSource } from '../ingestion/source.ts';
import type { DataProvider, FetchOptions } from './types.ts';

const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString());

/** Live mode: genuine CoinGecko responses via the shared ingestion gateway. */
export function createLiveProvider(source: CoinGeckoSource, recorder: Recorder): DataProvider {
  const prov = (ref: SourceRef, c: Cached<unknown>, dataTimestamp: string | null, notes: string[] = []): Provenance => ({
    provider: datasets[ref.dataset].provider === 'geckoterminal' ? 'geckoterminal' : 'coingecko',
    endpoint: datasets[ref.dataset].endpoint, mode: 'live', dataTimestamp, retrievedAt: iso(c.retrievedAt), cached: c.cached, servedAfterFailure: c.servedAfterFailure, notes,
  });
  const scalar = (ref: SourceRef, c: Cached<unknown>, values: Record<string, number | null>, dataTimestamp: string | null, notes?: string[]): Datum => {
    if (!c.cached && !c.servedAfterFailure) recorder.record(sourceKey(ref), values, c.retrievedAt);
    return { kind: 'scalar', values, provenance: prov(ref, c, dataTimestamp, notes) };
  };
  const missing = (what: string) => new AppError('DATA_UNAVAILABLE', `${what} was not returned by CoinGecko`);

  const provider: DataProvider = {
    mode: 'live',
    async fetch(ref: SourceRef, opts: FetchOptions): Promise<Datum> {
      switch (ref.dataset) {
        case 'coin': {
          const c = await source.coin(ref.assetId, opts.ttlMs, opts.lastGoodMs);
          if (!c.value) throw missing(`Coin "${ref.assetId}"`);
          return scalar(ref, c, c.value.values, c.value.lastUpdated);
        }
        case 'category': {
          const c = await source.categories(opts.ttlMs, opts.lastGoodMs);
          const cat = c.value.get(ref.assetId);
          if (!cat) throw missing(`Category "${ref.assetId}"`);
          return scalar(ref, c, cat.values, cat.updatedAt);
        }
        case 'pool': {
          const c = await source.pool(ref.assetId, opts.ttlMs, opts.lastGoodMs);
          if (!c.value) throw missing(`Pool "${ref.assetId}"`);
          return scalar(ref, c, c.value.values, null, ['Per-pool observation time is not documented; retrieval time is used.']);
        }
        case 'pool-sample': {
          const c = await source.poolSample(ref.assetId, opts.ttlMs, opts.lastGoodMs);
          return scalar(ref, c, c.value.aggregate, null, [`Sample of ${c.value.pools.length} pools (first page only).`]);
        }
        case 'coin-history': {
          const c = await source.coinHistory(ref.assetId, ref.days, opts.ttlMs, opts.lastGoodMs);
          const s = { price: c.value.price.slice(-ref.days), market_cap: c.value.market_cap.slice(-ref.days), volume: c.value.volume.slice(-ref.days) };
          if (!s.price.length) throw missing(`History for "${ref.assetId}"`);
          return { kind: 'series', series: s, provenance: prov(ref, c, iso(s.price.at(-1)![0]), ['Completed 00:00 UTC daily observations only.']) };
        }
        case 'pool-history': {
          const c = await source.poolHistory(ref.assetId, ref.days, opts);
          const s = { close: c.value.close.slice(-ref.days), volume: c.value.volume.slice(-ref.days) };
          if (!s.close.length) throw missing(`OHLCV for pool "${ref.assetId}"`);
          return { kind: 'series', series: s, provenance: prov(ref, c, iso(s.close.at(-1)![0]), ['Completed daily candles only.']) };
        }
        case 'recorded': {
          const underlying = await provider.fetch(ref.of, opts); // refresh (and record) the wrapped metric
          const pts = recorder.read(sourceKey(ref.of), ref.metric, ref.hours);
          const p = underlying.provenance;
          return {
            kind: 'series', series: { value: pts },
            provenance: { ...p, provider: 'mod-recorder', endpoint: `recorded ${sourceKey(ref.of)} ${ref.metric}`, dataTimestamp: iso(pts.at(-1)?.[0] ?? null), notes: [`${pts.length} MOD observation(s) in the last ${ref.hours}h.`] },
          };
        }
      }
    },
  };
  return provider;
}
