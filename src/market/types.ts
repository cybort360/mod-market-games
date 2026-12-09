import type { MetricId } from './metrics.ts';

export type MarketSource = 'coins' | 'pools';
export type SnapshotSource = MarketSource | 'game';
/** Legacy snapshot modes. `sandbox` was called `demo` before v0.4 (still accepted as input). */
export type DataMode = 'sandbox' | 'live';
export type Scenario = 'normal' | 'storm' | 'quiet';

export type MarketRow = { id: string; name: string; network?: string; updatedAt?: string | null } & Record<MetricId, number | null>;

export interface MarketSnapshot {
  source: SnapshotSource;
  mode: DataMode;
  scenario?: Scenario;
  /** Retrieval time for live data; null for synthetic fixtures. */
  asOf: string | null;
  provider: string;
  rows: MarketRow[];
  cached?: boolean;
  ageSeconds?: number;
  poolSampleSize?: number;
}
