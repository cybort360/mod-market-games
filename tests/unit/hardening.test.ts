// Production hardening: static asset serving, metrics/alerts, env release gates, hashing limits,
// licensing gate on stored provider data and rules-version integrity of challenges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { createStaticAssets } from '../../src/server/static.ts';
import { createMetrics, startAlerts } from '../../src/platform/metrics.ts';
import { createLogger } from '../../src/platform/logger.ts';
import { loadEnv } from '../../src/platform/env.ts';
import { hashPassword, verifyPassword } from '../../src/auth/password.ts';
import { createCaptureService } from '../../src/market/captures.ts';
import { createMarketEngine } from '../../src/market/engine.ts';
import { createRecorder } from '../../src/market/ingestion/recorder.ts';
import { createFileRepository } from '../../src/persistence/file.ts';
import { createCompetitionService } from '../../src/competition/service.ts';
import { templates } from '../../src/spec/templates.ts';
import { gameRegistry } from '../../src/game/registry.ts';
import { completeParams } from '../../src/game/runtime/session.ts';
import { warsPassive } from './bots.ts';
import type { AppError } from '../../src/platform/errors.ts';

function fakeRes() {
  const r = { status: 0, headers: {} as Record<string, string | number>, body: undefined as Buffer | undefined,
    writeHead(s: number, h: Record<string, string | number>) { r.status = s; r.headers = h; return r; }, end(b?: Buffer) { r.body = b; } };
  return r;
}
function site() {
  const root = mkdtempSync(path.join(tmpdir(), 'mod-static-'));
  mkdirSync(path.join(root, 'public')); mkdirSync(path.join(root, 'dist/client/chunks'), { recursive: true });
  writeFileSync(path.join(root, 'public/index.html'), '<!doctype html><title>x</title>');
  writeFileSync(path.join(root, 'dist/client/style.css'), 'body{}'.repeat(200));
  writeFileSync(path.join(root, 'dist/client/main.js'), 'console.log(1);'.repeat(300));
  writeFileSync(path.join(root, 'dist/client/main.js.map'), '{}');
  writeFileSync(path.join(root, 'dist/client/chunks/app-ABC123.js'), 'export const a=1;'.repeat(100));
  return root;
}

test('static assets (production): compressed, ETag/304, immutable hashed chunks, no source maps, unknown chunks 404', async () => {
  const a = createStaticAssets(site(), { cache: true });
  assert.equal(a.resolve('/main.js.map'), null, 'source maps are not served in production');
  assert.equal(a.resolve('/chunks/app-ABC123.js.map'), null);
  assert.equal(a.resolve('/../package.json'), null);
  assert.equal(a.resolve('/mod/g/anything'), 'index.html');
  const r = fakeRes();
  await a.send(r as never, 'main.js', false, { headers: { 'accept-encoding': 'gzip, br' } } as never);
  assert.equal(r.headers['Content-Encoding'], 'br');
  assert.match(brotliDecompressSync(r.body!).toString(), /^console\.log/);
  assert.ok(Number(r.headers['Content-Length']) < 4500 / 5, 'compressed well');
  assert.equal(r.headers['Cache-Control'], 'public, max-age=300, must-revalidate');
  const etag = String(r.headers.ETag);
  const r304 = fakeRes();
  await a.send(r304 as never, 'main.js', false, { headers: { 'if-none-match': etag } } as never);
  assert.equal(r304.status, 304);
  const c = fakeRes();
  await a.send(c as never, a.resolve('/chunks/app-ABC123.js')!, false, { headers: {} } as never);
  assert.equal(c.headers['Cache-Control'], 'public, max-age=31536000, immutable');
  for (let i = 0; i < 200; i++) {
    const name = a.resolve(`/chunks/missing-${i}.js`)!;
    await assert.rejects(a.send(fakeRes() as never, name, false, { headers: {} } as never), (e: AppError) => e.code === 'NOT_FOUND');
  }
  const html = fakeRes();
  await a.send(html as never, 'index.html', false, { headers: {} } as never);
  assert.equal(html.headers['Cache-Control'], 'no-cache');
  assert.equal(html.headers['X-Frame-Options'], 'DENY');
});

test('static assets (development): source maps available, uncompressed', async () => {
  const a = createStaticAssets(site(), { cache: false });
  assert.equal(a.resolve('/main.js.map'), 'main.js.map');
  const r = fakeRes();
  await a.send(r as never, 'main.js', false, { headers: { 'accept-encoding': 'br' } } as never);
  assert.equal(r.headers['Content-Encoding'], undefined);
});

test('metrics: Prometheus output with route templates and histograms; alerts fire on error rate and budget', async () => {
  const m = createMetrics();
  for (let i = 0; i < 30; i++) m.observe('/api/games/:id', 'GET', i < 5 ? 500 : 200, i * 10);
  m.inc('rate_limited_total');
  const text = m.render({ upstream_daily_used: 3 });
  assert.match(text, /mod_http_requests_total\{route="\/api\/games\/:id",method="GET",status="500"\} 5/);
  assert.match(text, /mod_http_request_duration_ms_bucket\{route="\/api\/games\/:id",le="\+Inf"\} 30/);
  assert.match(text, /mod_rate_limited_total 1/);
  assert.match(text, /mod_upstream_daily_used 3/);
  const lines: string[] = [];
  const log = createLogger({ level: 'debug', write: (l) => lines.push(l) });
  const a = startAlerts({ metrics: m, log, probes: async () => ({ dbOk: false, upstreamBudgetUsed: 0.9, upstreamBackoff: true }) }, 1e9);
  await a.tick();
  a.stop();
  const fired = lines.map((l) => JSON.parse(l).msg);
  assert.deepEqual(fired.filter((x: string) => x.startsWith('alert.')).sort(), ['alert.database_unavailable', 'alert.error_rate', 'alert.upstream_backoff', 'alert.upstream_budget']);
});

test('environment: production requires https origin, database, attestor key; tokens and webhooks validated', () => {
  const prod = { NODE_ENV: 'production', DATABASE_URL: 'postgres://x/y' };
  const paths = (env: Record<string, string>) => { try { loadEnv(env); return []; } catch (e) { return ((e as AppError).details ?? []).map((d) => d.path); } };
  assert.deepEqual(paths(prod).sort(), ['ATTESTOR_PRIVATE_KEY', 'PUBLIC_ORIGIN']);
  assert.deepEqual(paths({ ...prod, PUBLIC_ORIGIN: 'http://mod.example', ATTESTOR_PRIVATE_KEY: 'k' }), ['PUBLIC_ORIGIN']);
  assert.deepEqual(paths({ ...prod, PUBLIC_ORIGIN: 'https://mod.example', ATTESTOR_PRIVATE_KEY: 'k' }), []);
  assert.deepEqual(paths({ METRICS_TOKEN: 'short' }), ['METRICS_TOKEN']);
  assert.deepEqual(paths({ ALERT_WEBHOOK_URL: 'http://hooks.example/x' }), ['ALERT_WEBHOOK_URL']);
  assert.equal(loadEnv({}).marketDataLicense, 'unconfirmed', 'stored provider data is gated by default');
  assert.equal(loadEnv({}).apiRatePerMinute, 600);
});

test('password hashing: concurrency is bounded and excess load fails fast; tampered cost parameters rejected', async () => {
  const h = await hashPassword('correct horse battery');
  const results = await Promise.allSettled(Array.from({ length: 90 }, () => verifyPassword('correct horse battery', h)));
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.ok(rejected.length >= 20, `excess requests rejected (${rejected.length})`);
  assert.ok(rejected.every((r) => (r as PromiseRejectedResult).reason.code === 'RATE_LIMITED'));
  assert.ok(results.some((r) => r.status === 'fulfilled' && r.value === true));
  const [alg, , r, p, salt, hash] = h.split('$');
  assert.equal(await verifyPassword('correct horse battery', [alg, 1 << 22, r, p, salt, hash].join('$')), false, 'huge N refused before hashing');
});

test('licensing gate: live/historical challenges are not stored unless provider-data rights are confirmed; sandbox works', async () => {
  const engine = createMarketEngine({ source: null, recorder: createRecorder({ now: Date.now }) });
  const caps = createCaptureService(createFileRepository(null), engine, { retentionMs: 3_600_000, persistProviderData: false });
  await assert.rejects(caps.create(templates[0]!, { mode: 'live' }), (e: AppError) => e.code === 'FORBIDDEN' && /MARKET_DATA_LICENSE/.test(e.message));
  await assert.rejects(caps.create(templates[0]!, { mode: 'historical', asOf: '2026-01-01' } as never), (e: AppError) => e.code === 'FORBIDDEN');
  const ok = await caps.create(templates[0]!, { mode: 'sandbox', scenario: 'normal', seed: 1 });
  assert.equal(ok.play.rulesVersion, gameRegistry.city.rulesVersion, 'rules version locked with the challenge');
});

test('game version integrity: a challenge locked under other rules cannot be scored; rules version is in the input hash', async () => {
  const repo = createFileRepository(null);
  const engine = createMarketEngine({ source: null, recorder: createRecorder({ now: Date.now }) });
  const caps = createCaptureService(repo, engine, { retentionMs: 3_600_000 });
  const comp = createCompetitionService(repo, caps, { liveAvailable: false });
  const c = await caps.create(templates[2]!, { mode: 'sandbox', scenario: 'normal', seed: 3 }, { difficulty: 'normal', options: { faction: 'vaults' } });
  const def = gameRegistry.wars;
  const run = warsPassive(def.init({ params: completeParams(def, c.params).params!, seed: c.seed, difficulty: 'normal', options: { faction: 'vaults' } }) as never);
  assert.equal((await comp.submit(c.id, { actions: run.actions }, null)).verified, true);
  // Simulate a capture stored under a previous rules version.
  const stored = (await repo.captures.get(c.id))!;
  const old = { ...stored, id: crypto.randomUUID(), play: { ...stored.play, rulesVersion: def.rulesVersion - 1 } };
  await repo.captures.create(old);
  await assert.rejects(comp.submit(old.id, { actions: run.actions }, null), (e: AppError) => e.code === 'CONFLICT' && /locked under/.test(e.message));
  const again = await caps.create(templates[2]!, { mode: 'sandbox', scenario: 'normal', seed: 3 }, { difficulty: 'normal', options: { faction: 'vaults' } });
  assert.equal(again.inputHash, c.inputHash, 'same inputs + same rules version ⇒ same hash');
});

test('font assets: allowlisted woff2 + licences only, served as fonts with immutable caching', async () => {
  const root = site();
  mkdirSync(path.join(root, 'dist/client/fonts'), { recursive: true });
  writeFileSync(path.join(root, 'dist/client/fonts/geist.woff2'), 'wOF2'.repeat(50));
  writeFileSync(path.join(root, 'dist/client/fonts/LICENSE-geist.txt'), 'OFL');
  const a = createStaticAssets(root, { cache: true });
  assert.equal(a.resolve('/fonts/geist.woff2'), 'fonts/geist.woff2');
  assert.equal(a.resolve('/fonts/LICENSE-geist.txt'), 'fonts/LICENSE-geist.txt');
  for (const bad of ['/fonts/../package.json', '/fonts/x.ttf', '/fonts/a/b.woff2', '/fonts/.woff2']) assert.equal(a.resolve(bad), null, bad);
  const res = fakeRes();
  await a.send(res as never, 'fonts/geist.woff2', false, { headers: { 'accept-encoding': 'br' } } as never);
  assert.equal(res.headers['Content-Type'], 'font/woff2');
  assert.match(String(res.headers['Cache-Control']), /immutable/);
  assert.equal(res.headers['Content-Encoding'], undefined, 'woff2 is already compressed');
});

test('brand assets: explicit logo allowlist serves SVG and rejects unknown or nested files', async () => {
  const root = site();
  mkdirSync(path.join(root, 'dist/client/brand'), { recursive: true });
  writeFileSync(path.join(root, 'dist/client/brand/favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"></svg>');
  const assets = createStaticAssets(root, { cache: true });
  assert.equal(assets.resolve('/brand/favicon.svg'), 'brand/favicon.svg');
  assert.equal(assets.resolve('/brand/mod-logo.svg'), 'brand/mod-logo.svg');
  for (const name of ['/brand/arbitrary.svg', '/brand/../index.html', '/brand/sub/mod-logo.svg']) assert.equal(assets.resolve(name), null);
  const res = fakeRes();
  await assets.send(res as never, 'brand/favicon.svg', false, { headers: {} } as never);
  assert.equal(res.status, 200);
  assert.equal(res.headers['Content-Type'], 'image/svg+xml');
  assert.match(res.body!.toString(), /^<svg /);
});
