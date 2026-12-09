// Demonstration: Solana on-chain market activity (CoinGecko/GeckoTerminal trending pools) changes gameplay.
// Fixture values are invented test numbers shaped like the documented API response — not market data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createIngestion } from '../../src/market/ingestion/ingestion.ts';
import { createCoinGeckoSource } from '../../src/market/ingestion/source.ts';
import { createRecorder } from '../../src/market/ingestion/recorder.ts';
import { createMarketEngine } from '../../src/market/engine.ts';
import { createCaptureService } from '../../src/market/captures.ts';
import { createFileRepository } from '../../src/persistence/file.ts';
import { templates } from '../../src/spec/templates.ts';
import { arcadeGame, layoutOf } from '../../src/game/games/arcade.ts';
import { completeParams } from '../../src/game/runtime/session.ts';
import { NOW, POOL_A, POOL_B, mockFetcher, pool } from './cg-mock.ts';

function engineWith(reserves: [string, string], tx: number) {
  const trending = () => ({ body: { data: [pool(POOL_A, reserves[0], '500000', '30000'), pool(POOL_B, reserves[1], '900000', '40000')].map((p) => ({ ...p, attributes: { ...p.attributes, transactions: { ...p.attributes.transactions, h24: { buys: tx, sells: tx, buyers: 1, sellers: 1 } } } })) } });
  const m = mockFetcher({ 'trending_pools$': trending });
  const now = () => NOW;
  const ing = createIngestion({ key: 'k-123456789', plan: 'demo', fetcher: m.fetcher, now });
  return createMarketEngine({ source: createCoinGeckoSource(ing, { batchWindowMs: 1, now }), recorder: createRecorder({ now }), now });
}

async function playVolatility(reserves: [string, string], tx: number) {
  const caps = createCaptureService(createFileRepository(null), engineWith(reserves, tx), { retentionMs: 3_600_000, now: () => NOW });
  const c = await caps.create(templates[1]!, { mode: 'live' });
  const { params } = completeParams(arcadeGame, c.params);
  const state = arcadeGame.init({ params: params!, seed: c.seed, difficulty: 'normal', options: {} });
  return { capture: c, params: params!, layout: layoutOf(state) };
}

test('Solana trending-pool activity reshapes the Volatility course (same template, same rules, different chain activity)', async () => {
  const quiet = await playVolatility(['400000', '600000'], 8_000);      // thin liquidity ($1M), few transactions
  const busy = await playVolatility(['12000000', '14000000'], 300_000); // deep liquidity ($26M), heavy trading
  // The template maps liquidity inversely to debris density (deep pools = calmer field) and transactions to events.
  assert.ok(quiet.params.density! > busy.params.density!, `density quiet ${quiet.params.density} vs busy ${busy.params.density}`);
  assert.ok(busy.params.events! > quiet.params.events!, `events quiet ${quiet.params.events} vs busy ${busy.params.events}`);
  assert.notDeepEqual(quiet.layout.obstacles.length, busy.layout.obstacles.length);
  assert.ok(quiet.layout.obstacles.length > busy.layout.obstacles.length, 'thin on-chain liquidity produces a denser debris field');
  // Provenance: the readings say where the values came from; the capture locks them for every player.
  const liq = (quiet.capture.readings as { target: string; reading: { sources: { provider: string }[] } }[]).find((r) => r.target === 'density')!;
  assert.equal(liq.reading.sources[0]!.provider, 'geckoterminal');
  assert.notEqual(quiet.capture.inputHash, busy.capture.inputHash);
});
