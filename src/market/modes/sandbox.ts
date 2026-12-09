import { seeded } from '../../game/random.ts';
import { aggregatePoolSample, type PoolValues } from '../provider/coingecko.ts';
import { demoSnapshot } from '../fixtures.ts';
import type { Datum, Provenance } from '../sdk/evaluate.ts';
import type { Point } from '../sdk/math.ts';
import { sourceKey, type SourceRef } from '../sdk/schema.ts';
import type { Scenario } from '../types.ts';
import type { DataProvider } from './types.ts';

const DAY = 86_400_000;
/** Fixed anchor so sandbox series are identical on every run and machine. */
export const SANDBOX_EPOCH = Date.UTC(2026, 0, 1);
const FACTOR: Readonly<Record<Scenario, number>> = { normal: 1, storm: 2.6, quiet: 0.3 };
const DAILY_VOL: Readonly<Record<Scenario, number>> = { normal: 0.03, storm: 0.08, quiet: 0.01 };

const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };

/**
 * Synthetic sandbox: deterministic, scenario-driven values for every dataset, for testing
 * game balance. Coins and the trending sample reuse the v0.2 fixtures, so v0.2 games
 * produce identical parameters. Always labelled "Synthetic — not market data".
 */
export function createSandboxProvider(o: { scenario: Scenario; seed?: number }): DataProvider {
  const f = FACTOR[o.scenario], vol = DAILY_VOL[o.scenario], seed = o.seed ?? 42;
  const coinsFixture = demoSnapshot('coins', o.scenario);
  const poolsFixture = demoSnapshot('pools', o.scenario);
  const prov: Provenance = { provider: 'sandbox', endpoint: `synthetic:${o.scenario}`, mode: 'sandbox', dataTimestamp: null, retrievedAt: null, cached: false, servedAfterFailure: false, notes: ['Synthetic sandbox data — not market data, not CoinGecko.'] };

  const coinValues = (id: string): Record<string, number | null> => {
    const row = coinsFixture.rows.find((r) => r.id === id);
    const r = seeded(hash(id) ^ seed);
    const price = row?.price ?? 1 + r() * 99, change24 = row?.change ?? (r() * 10 - 4) * f;
    return {
      price, change_1h: change24 / 6, change_24h: change24, change_7d: change24 * 1.8, change_30d: change24 * 3.1,
      volume_24h: row?.volume ?? r() * 5e8 * f, market_cap: row?.marketCap ?? r() * 5e9,
      market_cap_change_24h: change24 * 0.9, range_24h_proxy: row?.range ?? Math.abs(change24) + 2,
    };
  };
  const walk = (key: string, days: number, last: number, dailyVol: number): Point[] => {
    const r = seeded(hash(key) ^ seed);
    const pts: number[] = [last];
    for (let i = 1; i < days; i++) {
      const z = (r() + r() + r() + r() - 2) * Math.sqrt(3); // ≈ N(0,1), deterministic
      pts.unshift(pts[0]! / Math.exp(z * dailyVol));
    }
    return pts.map((v, i) => [SANDBOX_EPOCH - (days - 1 - i) * DAY, v] as const);
  };
  // New pools are orders of magnitude smaller than trending ones (live 2026-12-03: Σ liquidity $52K vs $13.6M,
  // Σ 24h volume $20K vs $55M), so the "new" sample is the same fixture scaled down.
  const samplePools = (sample: string): PoolValues[] => poolsFixture.rows.slice(0, sample === 'new' ? 4 : 6).map((p, i) => {
    const k = sample === 'new' ? 0.0004 : 1;
    const vol = (p.volume ?? 0) * k;
    return {
      address: p.id, name: p.name, createdAt: null,
      values: {
        reserve_usd: p.liquidity === null ? null : p.liquidity * (sample === 'new' ? 0.004 : 1), base_token_price_usd: p.price, fdv_usd: null, market_cap_usd: null,
        volume_usd_m5: vol / 288, volume_usd_h1: (vol / 24) * (1 + (f - 1) * 0.5), volume_usd_h6: vol / 4, volume_usd_h24: p.volume === null ? null : vol,
        price_change_m5: null, price_change_h1: null, price_change_h6: null, price_change_h24: p.change,
        transactions_h1: Math.round((sample === 'new' ? 2 : 6000) * f + i), transactions_h24: Math.round((sample === 'new' ? 25 : 140_000) * f + i * 10), buyers_h24: Math.round((sample === 'new' ? 10 : 40_000) * f), sellers_h24: Math.round((sample === 'new' ? 9 : 37_000) * f),
      },
    };
  });

  return {
    mode: 'sandbox',
    async fetch(ref: SourceRef): Promise<Datum> {
      switch (ref.dataset) {
        case 'coin': return { kind: 'scalar', values: coinValues(ref.assetId), provenance: prov };
        case 'category': {
          const r = seeded(hash(ref.assetId) ^ seed);
          return { kind: 'scalar', values: { market_cap: 1e9 + r() * 5e10, market_cap_change_24h: (r() * 4 - 1.5) * f, volume_24h: (1e8 + r() * 2e9) * f }, provenance: prov };
        }
        case 'pool': return { kind: 'scalar', values: samplePools('trending-24h')[hash(ref.assetId) % 6]!.values, provenance: prov };
        case 'pool-sample': {
          // Trending sample aggregates equal the v0.2 "solana-pools" fixture row exactly.
          return { kind: 'scalar', values: aggregatePoolSample(samplePools(ref.assetId)), provenance: prov };
        }
        case 'coin-history': {
          const v = coinValues(ref.assetId);
          return { kind: 'series', series: { price: walk(`${ref.assetId}:p`, ref.days, v.price!, vol), market_cap: walk(`${ref.assetId}:m`, ref.days, v.market_cap!, vol), volume: walk(`${ref.assetId}:v`, ref.days, v.volume_24h!, vol * 3) }, provenance: prov };
        }
        case 'pool-history': {
          const v = samplePools('trending-24h')[hash(ref.assetId) % 6]!.values;
          return { kind: 'series', series: { close: walk(`${ref.assetId}:c`, ref.days, v.base_token_price_usd ?? 1, vol * 2), volume: walk(`${ref.assetId}:v`, ref.days, v.volume_usd_h24 ?? 1, vol * 4) }, provenance: prov };
        }
        case 'recorded': {
          const base = await this.fetch(ref.of, { ttlMs: 0, lastGoodMs: 0 });
          const last = base.kind === 'scalar' ? base.values[ref.metric] ?? null : null;
          const steps = ref.hours * 4;
          const pts = last === null ? [] : walk(`${sourceKey(ref.of)}:${ref.metric}`, steps, last, vol / 4).map(([, val], i) => [SANDBOX_EPOCH - (steps - 1 - i) * 900_000, val] as const);
          return { kind: 'series', series: { value: pts }, provenance: prov };
        }
      }
    },
  };
}
