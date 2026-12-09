import { seeded } from '../game/random.ts';
import type { MarketRow, MarketSnapshot, MarketSource, Scenario } from './types.ts';

// Synthetic, clearly-labelled fixtures. Values are invented; never presented as live.
const COINS: readonly [id: string, name: string, price: number, change: number, volume: number, marketCap: number][] = [
  ['solana', 'SOL', 160, 4.2, 3.3e9, 78e9],
  ['bitcoin', 'BTC', 95000, -1.2, 35e9, 1.9e12],
  ['ethereum', 'ETH', 3400, 2.5, 18e9, 400e9],
  ['bonk', 'BONK', 0.000025, 12.1, 2.8e8, 1.8e9],
  ['jupiter-exchange-solana', 'JUP', 0.72, 3.4, 95e6, 1e9],
  ['dogwifcoin', 'WIF', 1.8, -6.4, 130e6, 1.8e9],
];
export const coinIds: readonly string[] = COINS.map((c) => c[0]);
const POOLS = ['SOL / USDC', 'BONK / SOL', 'JUP / USDC', 'WIF / SOL', 'DEMO / SOL', 'ORBIT / SOL'];
const FACTOR: Readonly<Record<Scenario, number>> = { normal: 1, storm: 2.6, quiet: 0.3 };

export function demoSnapshot(source: MarketSource = 'coins', scenario: Scenario = 'normal'): MarketSnapshot {
  const factor = FACTOR[scenario] ?? 1;
  const rand = seeded(42);
  const rows: MarketRow[] =
    source === 'coins'
      ? COINS.map(([id, name, price, change, volume, marketCap]) => ({ id, name, price, change: change * factor, volume: volume * factor, marketCap, range: Math.abs(change) * factor + 2, liquidity: null }))
      : POOLS.map((name, i) => ({
          id: `demo-pool-${i}`, name,
          price: Math.round(rand() * 10000) / 100,
          change: (rand() * 24 - 8) * factor,
          // Magnitudes calibrated 2026-12-03 against live Solana trending-pool samples (Σ liquidity ≈ $13.6M,
          // Σ 24h volume ≈ $55M over 20 pools): six pools here sum to roughly the same under the normal scenario.
          volume: Math.round(rand() * 1.8e7 * factor),
          liquidity: Math.round(rand() * 4.5e6 / factor),
          marketCap: null, range: null,
        }));
  return { source, mode: 'sandbox', scenario, asOf: null, provider: 'Synthetic sandbox fixture — not CoinGecko', rows };
}
