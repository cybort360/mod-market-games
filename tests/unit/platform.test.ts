import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEnv } from '../../src/platform/env.ts';
import { createRateLimiter } from '../../src/platform/rate-limit.ts';
import { createLogger } from '../../src/platform/logger.ts';
import { AppError, toErrorBody } from '../../src/platform/errors.ts';
import { createRouter, parseCookies } from '../../src/platform/http.ts';

test('env: defaults, coercion and empty strings', () => {
  const e = loadEnv({ PORT: '4000', CG_API_KEY: '', DATABASE_URL: '' });
  assert.equal(e.port, 4000);
  assert.equal(e.coingecko.apiKey, undefined);
  assert.equal(e.databaseUrl, undefined);
  assert.equal(e.allowAnonymousPublish, true);
  assert.equal(e.autoMigrate, true);
});

test('env: invalid values are reported together; production requires PostgreSQL', () => {
  assert.throws(() => loadEnv({ PORT: 'abc', CG_PLAN: 'gold' }), (e: AppError) => e.details!.length === 2);
  assert.throws(() => loadEnv({ NODE_ENV: 'production' }), /DATABASE_URL is required in production/);
  const prod = loadEnv({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x@y/z', PUBLIC_ORIGIN: 'https://mod.example', ATTESTOR_PRIVATE_KEY: 'pem' });
  assert.equal(prod.allowAnonymousPublish, false);
  assert.equal(prod.autoMigrate, false);
  assert.throws(() => loadEnv({ DATABASE_URL: 'mysql://nope' }));
});

test('rate limiter enforces limits, resets windows and bounds memory', () => {
  let t = 0;
  const rl = createRateLimiter({ limit: 2, windowMs: 1000, maxKeys: 3, now: () => t });
  rl.consume('a'); rl.consume('a');
  assert.throws(() => rl.consume('a'), (e: AppError) => e.code === 'RATE_LIMITED' && e.retryAfterSeconds === 1);
  t = 1000;
  rl.consume('a');
  for (const k of ['b', 'c', 'd', 'e', 'f']) rl.consume(k);
  assert.ok(rl.size() <= 3);
});

test('logger emits JSON lines and redacts secrets', () => {
  const lines: string[] = [];
  const log = createLogger({ level: 'info', write: (l) => lines.push(l) }).child({ requestId: 'r1' });
  log.debug('hidden');
  log.info('hello', { apiKey: 'sk-123', password: 'x', n: 1 });
  assert.equal(lines.length, 1);
  const o = JSON.parse(lines[0]!);
  assert.equal(o.msg, 'hello');
  assert.equal(o.requestId, 'r1');
  assert.equal(o.apiKey, '[redacted]');
  assert.equal(o.password, '[redacted]');
  assert.equal(o.n, 1);
});

test('unknown errors never leak internal messages', () => {
  const { status, body } = toErrorBody(new Error('ECONNREFUSED 10.0.0.5:5432'), 'rid');
  assert.equal(status, 500);
  assert.equal(body.error, 'Internal server error');
  assert.equal(body.requestId, 'rid');
  assert.equal(toErrorBody(new AppError('NOT_FOUND', 'Publication not found')).status, 404);
});

test('router matches params, maps HEAD to GET and signals 405', () => {
  const r = createRouter<null>();
  r.get('/api/x/:id', () => {});
  r.post('/api/y', () => {});
  assert.deepEqual(r.match('GET', '/api/x/abc')!.params, { id: 'abc' });
  assert.ok(r.match('HEAD', '/api/x/abc'));
  assert.equal(r.match('GET', '/api/z'), null);
  assert.throws(() => r.match('GET', '/api/y'), (e: AppError) => e.status === 405);
  assert.equal(r.match('GET', '/api/x/%E0%A4%A'), null);
});

test('cookie parsing tolerates malformed values', () => {
  assert.deepEqual(parseCookies('a=1; b=%E0%A4%A; c = x%20y'), { a: '1', c: 'x y' });
});

test('revenue splits: 85/15 for sales, 95/5 for tips, integer cents that always sum', async () => {
  const { split, SPLITS } = await import('../../src/community/revenue.ts');
  assert.deepEqual(SPLITS, { paid_game: 0.85, premium_template: 0.85, cosmetic: 0.85, tip: 0.95 });
  assert.deepEqual(split('paid_game', 1000), { creatorCents: 850, platformCents: 150 });
  assert.deepEqual(split('tip', 1000), { creatorCents: 950, platformCents: 50 });
  for (const k of ['paid_game', 'premium_template', 'cosmetic', 'tip'] as const) for (const amt of [1, 7, 99, 199, 999, 12345]) {
    const s = split(k, amt);
    assert.equal(s.creatorCents + s.platformCents, amt);
    assert.ok(s.creatorCents <= amt * SPLITS[k] + 1e-9);
  }
  assert.throws(() => split('tip', 0));
  assert.throws(() => split('tip', 1.5));
});

test('env: payments must stay disabled in production', () => {
  assert.throws(() => loadEnv({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x@y/z', PAYMENTS_MODE: 'test' }), /PAYMENTS_MODE must be disabled in production/);
  assert.equal(loadEnv({}).paymentsMode, 'disabled');
  assert.deepEqual(loadEnv({ ADMIN_EMAILS: ' A@x.com, b@y.com ' }).adminEmails, ['a@x.com', 'b@y.com']);
});
