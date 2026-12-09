import type { GameSpec } from './schema.ts';

/** Studio originals. The v0.2 inline rules are unchanged; v0.4+ adds Market Object bindings for new parameters. */
export const templates: readonly GameSpec[] = [
  {
    schemaVersion: 4, type: 'mod', title: 'Market City',
    description: 'Build a resilient city. Market activity powers production; volatility creates storms.',
    author: 'MOD Studio', theme: 'violet', game: 'city',
    rules: [
      { target: 'production', object: 'mo.solana-trending.volume-24h', low: 60, high: 200 },
      { target: 'storm', object: 'mo.solana.range-proxy-24h', low: 0, high: 100 },
      { target: 'capacity', object: 'mo.solana-trending.liquidity', low: 0, high: 100 },
      { target: 'sector', object: 'mo.category.artificial-intelligence.change-24h', low: 60, high: 140 },
    ],
  },
  {
    schemaVersion: 4, type: 'mod', title: 'Volatility',
    description: 'Pilot a ship through a changing field of debris. Market conditions set the course; your reflexes win.',
    author: 'MOD Studio', theme: 'amber', game: 'arcade',
    rules: [
      { target: 'density', object: 'mo.solana-trending.liquidity', low: 90, high: 20 },
      { target: 'speed', asset: 'solana', metric: 'change', min: -20, max: 20, low: 80, high: 160 },
      { target: 'intensity', object: 'mo.solana.realized-vol-30d', low: 10, high: 90 },
      { target: 'events', object: 'mo.solana-trending.transactions-24h', low: 10, high: 90 },
    ],
  },
  {
    schemaVersion: 4, type: 'mod', title: 'Narrative Wars',
    description: 'Lead a faction in a war of market narratives. Category performance shifts the economy; strategy wins the map.',
    author: 'MOD Studio', theme: 'blue', game: 'wars',
    rules: [
      { target: 'economy', object: 'mo.solana-trending.volume-24h', low: 70, high: 130 },
      { target: 'l1', object: 'mo.category.layer-1.change-24h', low: 50, high: 150 },
      { target: 'defi', object: 'mo.category.decentralized-finance-defi.change-24h', low: 50, high: 150 },
      { target: 'meme', object: 'mo.category.meme-token.change-24h', low: 50, high: 150 },
      { target: 'rwa', object: 'mo.rwa.market-cap-change-24h', low: 50, high: 150 },
    ],
  },
];
