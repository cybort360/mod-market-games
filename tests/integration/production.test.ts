// The real server process in NODE_ENV=production against PostgreSQL: headers, secrets, metrics,
// health probes, compression, release gates, quotas and request-flood protection.
// Requires TEST_DATABASE_URL (schema is reset). The CoinGecko key below is a fake test value; no live
// request is made (the licensing gate refuses live challenges before any provider call).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createPool } from '../../src/persistence/postgres.ts';
import { migrate } from '../../src/persistence/migrate.ts';
import { templates } from '../../src/spec/templates.ts';
import { startServer, type TestServer } from './helpers.ts';

const url = process.env.TEST_DATABASE_URL;
const opts = { skip: url ? false : 'TEST_DATABASE_URL not set' };
const FAKE_KEY = 'test-cg-key-not-real-0123456789';
const METRICS_TOKEN = 'metrics-token-for-tests-0123456789';

test('production server: headers, no secrets, metrics auth, health, compression, gates, quotas, flood limit', opts, async () => {
  const pool = createPool(url!);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(pool);
  let s: TestServer | undefined;
  try {
    s = await startServer({
      NODE_ENV: 'production', DATABASE_URL: url!, PUBLIC_ORIGIN: 'https://mod.example', CG_API_KEY: FAKE_KEY,
      ATTESTOR_PRIVATE_KEY: generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
      METRICS_TOKEN, API_RATE_LIMIT_PER_MINUTE: '400', LOG_LEVEL: 'info',
    });
    const get = (p: string, h: Record<string, string> = {}) => fetch(s!.base + p, { headers: h });
    const post = (p: string, b: unknown, h: Record<string, string> = {}) => fetch(s!.base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });

    // ---- Security headers on API and documents ----
    for (const path of ['/api/config', '/mod']) {
      const r = await get(path);
      assert.equal(r.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains', path);
      assert.match(r.headers.get('content-security-policy')!, /default-src 'self'; script-src 'self'.*frame-ancestors 'none'.*upgrade-insecure-requests/);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(r.headers.get('x-frame-options'), 'DENY');
      assert.equal(r.headers.get('cross-origin-resource-policy'), 'same-origin');
    }
    // ---- Static: compressed, cached, no source maps ----
    const js = await get('/main.js', { 'accept-encoding': 'br' });
    assert.equal(js.headers.get('content-encoding'), 'br');
    assert.equal((await get('/main.js.map')).status, 404);
    assert.equal((await get('/chunks/nope-123.js')).status, 404);
    assert.equal((await get('/.env')).status, 404);
    assert.equal((await get('/package.json')).status, 404);

    // ---- Secrets never reach clients; errors are generic ----
    for (const p of ['/api/config', '/api/market/status', '/api/market/catalog', '/api/health/ready', '/mod', '/main.js']) {
      const text = await (await get(p)).text();
      assert.ok(!text.includes(FAKE_KEY), `key leaked in ${p}`);
      assert.ok(!text.includes('PRIVATE KEY'), `attestor key leaked in ${p}`);
    }
    const bad = await fetch(s.base + '/api/publications', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"spec":' });
    assert.equal(bad.status, 400);
    assert.deepEqual(Object.keys(await bad.json()).sort(), ['code', 'error', 'requestId']);
    assert.ok(!s.output.join('').includes(FAKE_KEY), 'key never logged');

    // ---- Health and metrics ----
    assert.equal((await get('/api/health/live')).status, 200);
    const ready = await (await get('/api/health/ready')).json();
    assert.deepEqual(ready, { status: 'ready', storage: 'postgres', checks: { storage: true, clientBundle: true } });
    assert.equal((await get('/api/metrics')).status, 401);
    assert.equal((await get('/api/metrics', { authorization: 'Bearer wrong-token-wrong-token-wrong' })).status, 401);
    const metrics = await (await get('/api/metrics', { authorization: `Bearer ${METRICS_TOKEN}` })).text();
    assert.match(metrics, /mod_http_requests_total\{route="\/api\/config",method="GET",status="200"\} \d+/);
    assert.match(metrics, /mod_upstream_daily_limit \d+/);
    assert.ok(!metrics.includes(FAKE_KEY));

    // ---- Release gates ----
    const cfg = await (await get('/api/config')).json();
    assert.equal(cfg.paymentsMode, 'disabled');
    assert.equal(cfg.anonymousPublishing, false);
    const live = await post('/api/challenges', { spec: templates[0], mode: { mode: 'live' } });
    assert.equal(live.status, 403);
    assert.match((await live.json()).error, /MARKET_DATA_LICENSE/);
    assert.equal((await post('/api/challenges', { spec: templates[0], mode: { mode: 'sandbox', scenario: 'normal' } })).status, 201);
    const daily = await (await get('/api/daily/city')).json();
    assert.equal(daily.mode.mode, 'sandbox', 'daily challenges use sandbox data while the licence is unconfirmed');
    assert.equal((await post('/api/publications', { spec: templates[0] })).status, 401, 'no anonymous publishing in production');
    const reg = await post('/api/auth/register', { email: 'prod@example.com', password: 'a-long-password', displayName: 'Prod' });
    assert.match(reg.headers.get('set-cookie')!, /HttpOnly; SameSite=Lax; .*Secure/);
    const cookie = reg.headers.get('set-cookie')!.split(';')[0]!;
    assert.equal((await post('/api/shop/products', { kind: 'cosmetic', title: 'x', priceCents: 199 }, { cookie })).status, 403, 'marketplace disabled');
    assert.equal((await post('/api/payments/intents', { kind: 'tip', creator: 'prod', amountCents: 500 }, { cookie })).status, 403, 'no payments in production');
    // CSRF: cross-site and foreign-origin writes are refused.
    assert.equal((await post('/api/games', { spec: templates[0], visibility: 'public' }, { cookie, 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await post('/api/games', { spec: templates[0], visibility: 'public' }, { cookie, origin: 'https://evil.example' })).status, 403);
    assert.equal((await fetch(s.base + '/api/games', { method: 'POST', headers: { 'content-type': 'text/plain', cookie }, body: JSON.stringify({ spec: templates[0] }) })).status, 415);

    // ---- Storage quota ----
    await pool.query("INSERT INTO games (id, slug, owner_id, title, archetype, category, visibility, preview_token) SELECT gen_random_uuid(), 'q-' || g, (SELECT id FROM users WHERE handle = 'prod'), 'Q', 'city', 'economy', 'private', md5(random()::text) FROM generate_series(1, 100) g");
    const over = await post('/api/games', { spec: templates[0], visibility: 'public' }, { cookie });
    assert.equal(over.status, 409);
    assert.match((await over.json()).error, /at most 100 games/);

    // ---- Request flood: per-client API budget ----
    let limited = 0;
    for (let i = 0; i < 420 && !limited; i++) if ((await get('/api/config')).status === 429) limited = i;
    assert.ok(limited > 0, 'API flood limit reached');
    const r429 = await get('/api/config');
    assert.equal(r429.status, 429);
    assert.ok(Number(r429.headers.get('retry-after')) >= 1);
    assert.equal((await get('/api/health/live')).status, 200, 'health probes are exempt');
  } finally {
    await s?.stop();
    await pool.end();
  }
});
