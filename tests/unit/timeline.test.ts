// Historical replay timelines: one upstream fetch per asset for the whole window, labelled proxies,
// day-by-day variation, and validation of the window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createIngestion } from '../../src/market/ingestion/ingestion.ts';
import { createCoinGeckoSource } from '../../src/market/ingestion/source.ts';
import { createRecorder } from '../../src/market/ingestion/recorder.ts';
import { createMarketEngine } from '../../src/market/engine.ts';
import { templates } from '../../src/spec/templates.ts';
import { modeBlockers } from '../../src/market/sdk/support.ts';
import type { AppError } from '../../src/platform/errors.ts';
import { NOW, mockFetcher } from './cg-mock.ts';

function engine() {
  const now = () => NOW;
  const m = mockFetcher();
  const ing = createIngestion({ key: 'k-123456789', plan: 'demo', fetcher: m.fetcher, now });
  return { e: createMarketEngine({ source: createCoinGeckoSource(ing, { batchWindowMs: 1, now }), recorder: createRecorder({ now }), now, historyMaxDays: 365 }), log: m.log };
}

test('flagships run historically through labelled proxies (no blockers)', () => {
  for (const t of templates) assert.deepEqual(modeBlockers(t, 'historical'), [], t.title);
});

test('timeline: N days from ONE history request per asset; every input proxied or real; params vary by day', async () => {
  const { e, log } = engine();
  const tl = await e.resolveTimeline(templates[2]!, { end: '2026-11-30', days: 30 });
  assert.equal(tl.days.length, 30);
  assert.equal(tl.start, '2026-11-01');
  assert.ok(tl.days.every((d) => d.unavailable.length === 0), 'every day resolved');
  const ranges = log.urls.filter((u) => u.includes('/market_chart/range'));
  const perAsset = new Map<string, number>();
  for (const u of ranges) { const id = u.split('/coins/')[1]!.split('/')[0]!; perAsset.set(id, (perAsset.get(id) ?? 0) + 1); }
  assert.ok([...perAsset.values()].every((n) => n === 1), `one range request per asset for 30 days: ${JSON.stringify([...perAsset])}`);
  assert.ok(tl.bindings.filter((b) => b.reading.proxy).length >= 4, 'category inputs are labelled proxies');
  for (const b of tl.bindings.filter((x) => x.reading.proxy)) assert.match(b.reading.reasons[0]!, /^historical proxy: /);
  const l1 = new Set(tl.days.map((d) => d.params.l1));
  assert.ok(l1.size > 1, 'economies change from day to day');
});

test('timeline validation: window bounds and dates', async () => {
  const { e } = engine();
  await assert.rejects(e.resolveTimeline(templates[1]!, { end: '2026-11-30', days: 0 }), (x: AppError) => x.code === 'VALIDATION_FAILED');
  await assert.rejects(e.resolveTimeline(templates[1]!, { end: '2026-11-30', days: 400 }), (x: AppError) => x.code === 'VALIDATION_FAILED');
  await assert.rejects(e.resolveTimeline(templates[1]!, { end: 'yesterday', days: 7 }), (x: AppError) => x.code === 'VALIDATION_FAILED');
  await assert.rejects(e.resolveTimeline(templates[1]!, { end: '2025-01-10', days: 7 }), (x: AppError) => /within the last 365 days/.test(x.message));
});
