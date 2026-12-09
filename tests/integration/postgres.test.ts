// Requires a disposable database: TEST_DATABASE_URL=postgres://.../mod_test npm test
// The schema is dropped and recreated. Skipped (and reported as skipped) when unset.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createPool, createPostgresRepository } from '../../src/persistence/postgres.ts';
import { migrate, loadMigrations, MIGRATIONS_DIR } from '../../src/persistence/migrate.ts';
import { importLegacyPublications } from '../../src/persistence/legacy-import.ts';
import { createAuthService } from '../../src/auth/service.ts';
import { createPublishingService } from '../../src/publishing/service.ts';
import { templates } from '../../src/spec/templates.ts';
import { postJson, startServer } from './helpers.ts';

const url = process.env.TEST_DATABASE_URL;
const opts = { skip: url ? false : 'TEST_DATABASE_URL not set' };
const fixture = new URL('../fixtures/v0.2-publications.json', import.meta.url).pathname;

async function freshPool() {
  const pool = createPool(url!);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  return pool;
}

test('migrations apply in order, are idempotent and recorded with checksums', opts, async () => {
  const pool = await freshPool();
  try {
    const first = await migrate(pool);
    assert.deepEqual(first.applied, loadMigrations().map((m) => m.name));
    const again = await migrate(pool);
    assert.deepEqual(again.applied, []);
    const { rows } = await pool.query('SELECT version, name, checksum FROM schema_migrations ORDER BY version');
    assert.equal(rows.length, first.current);
    assert.equal(rows[0].checksum.length, 64);
    // Concurrent migrators serialize on the advisory lock.
    await Promise.all([migrate(pool), migrate(pool)]);
  } finally { await pool.end(); }
});

test('editing an applied migration is detected', opts, async () => {
  const pool = await freshPool();
  try {
    await migrate(pool);
    const dir = mkdtempSync(path.join(tmpdir(), 'mod-mig-')) + '/';
    cpSync(MIGRATIONS_DIR, dir, { recursive: true });
    appendFileSync(dir + '0001_initial.sql', '\n-- edited\n');
    await assert.rejects(migrate(pool, { dir }), /checksum mismatch/);
  } finally { await pool.end(); }
});

test('repository round-trip, immutability trigger and FK-enforced remix parents', opts, async () => {
  const pool = await freshPool();
  try {
    await migrate(pool);
    const repo = createPostgresRepository(pool);
    const auth = createAuthService(repo, { sessionTtlMs: 60_000 });
    const pub = createPublishingService(repo, { allowAnonymous: true });
    const s = await auth.register({ email: 'pg@example.com', password: 'a-long-password', displayName: 'PG' });
    assert.equal((await auth.authenticate(s.token))?.id, s.user.id);
    await assert.rejects(auth.register({ email: 'PG@example.com', password: 'a-long-password', displayName: 'X' }), /already exists/);
    const a = await pub.publish({ spec: templates[0] }, s.user);
    const b = await pub.publish({ spec: templates[0], parent: a.id }, null);
    assert.equal((await pub.get(b.id)).parent, a.id);
    assert.equal((await pub.get(a.id)).owner?.displayName, 'PG');
    assert.equal((await pub.list()).length, 2);
    await assert.rejects(pool.query(`UPDATE publications SET title = 'hacked' WHERE id = $1`, [a.id]), /immutable/);
    await assert.rejects(pool.query(`DELETE FROM publications WHERE id = $1`, [a.id]), /foreign key/);
    await assert.rejects(pub.get('not-a-uuid'), /not found/);
    await auth.logout(s.token);
    assert.equal(await auth.authenticate(s.token), null);
    const stored = await pool.query('SELECT schema_version, game, title FROM publications WHERE id = $1', [a.id]);
    assert.deepEqual(stored.rows[0], { schema_version: 4, game: 'city', title: 'Market City' });
  } finally { await pool.end(); }
});

test('v0.2 publications import into PostgreSQL with ids, timestamps and parents preserved', opts, async () => {
  const pool = await freshPool();
  try {
    await migrate(pool);
    const repo = createPostgresRepository(pool);
    const r = await importLegacyPublications(fixture, repo);
    assert.equal(r.imported, 3);
    assert.equal((await importLegacyPublications(fixture, repo)).skippedExisting, 3);
    const remix = await repo.publications.get('6f1c2a0e-4b1d-4c55-9a4e-0d6b7c1a2b02');
    assert.equal(remix!.parent, '6f1c2a0e-4b1d-4c55-9a4e-0d6b7c1a2b01');
    assert.equal(remix!.createdAt, '2026-11-30T11:00:00.000Z');
    assert.equal(remix!.spec.schemaVersion, 4);
  } finally { await pool.end(); }
});

test('market captures: stored immutably; only expired raw values may be cleared', opts, async () => {
  const pool = await freshPool();
  try {
    await migrate(pool);
    const repo = createPostgresRepository(pool);
    const id = '7a1c2a0e-4b1d-4c55-9a4e-0d6b7c1a2b99';
    await repo.captures.create({ id, createdAt: new Date().toISOString(), mode: 'live', modeOptions: { mode: 'live' }, spec: templates[0]!, params: { production: 100, storm: 10 }, readings: [{ target: 'production' }], raw: { production: 123 }, rawExpiresAt: new Date(Date.now() - 1000).toISOString(), inputHash: 'a'.repeat(64), play: { difficulty: 'normal', options: {} } });
    assert.deepEqual((await repo.captures.get(id))!.params, { production: 100, storm: 10 });
    await assert.rejects(pool.query(`UPDATE market_captures SET params = '{}' WHERE id = $1`, [id]), /immutable/);
    await assert.rejects(pool.query(`UPDATE market_captures SET raw = '{"x":1}' WHERE id = $1`, [id]), /immutable/);
    assert.equal(await repo.captures.purgeExpiredRaw(new Date()), 1);
    assert.equal((await repo.captures.get(id))!.raw, null);
    assert.equal(await repo.captures.purgeExpiredRaw(new Date()), 0);
  } finally { await pool.end(); }
});

test('scores and daily challenges on PostgreSQL: ordering, first-writer-wins, cascade', opts, async () => {
  const pool = await freshPool();
  try {
    await migrate(pool);
    const repo = createPostgresRepository(pool);
    const cap = { id: '8a1c2a0e-4b1d-4c55-9a4e-0d6b7c1a2b01', createdAt: new Date().toISOString(), mode: 'sandbox', modeOptions: { mode: 'sandbox' }, spec: templates[1]!, params: { density: 50, speed: 120 }, readings: [], raw: null, rawExpiresAt: null, inputHash: 'b'.repeat(64), play: { difficulty: 'normal', options: { course: 'sprint' } } };
    await repo.captures.create(cap);
    assert.deepEqual((await repo.captures.get(cap.id))!.play, cap.play);
    await assert.rejects(pool.query(`UPDATE market_captures SET play = '{}' WHERE id = $1`, [cap.id]), /immutable/);
    for (const [i, score] of [[1, 300], [2, 900], [3, 600]] as const)
      await repo.scores.create({ id: `9a1c2a0e-4b1d-4c55-9a4e-0d6b7c1a2b0${i}`, createdAt: new Date(Date.now() + i).toISOString(), challengeId: cap.id, game: 'arcade', rulesVersion: 2, score, outcome: 'lost', reason: 'x', summary: [], actions: [{ type: 'run', dir: 0, n: 1 }], userId: null, playerName: `p${i}` });
    assert.deepEqual((await repo.scores.top(cap.id, 10)).map((x) => x.score), [900, 600, 300]);
    assert.equal(await repo.daily.claim('2026-12-02', 'arcade', cap.id), cap.id);
    const cap2 = { ...cap, id: '8a1c2a0e-4b1d-4c55-9a4e-0d6b7c1a2b02', inputHash: 'c'.repeat(64) };
    await repo.captures.create(cap2);
    assert.equal(await repo.daily.claim('2026-12-02', 'arcade', cap2.id), cap.id, 'first writer wins');
    assert.equal(await repo.daily.get('2026-12-02', 'arcade'), cap.id);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM scores');
    assert.equal(rows[0].n, 3);
  } finally { await pool.end(); }
});

test('server on PostgreSQL: auto-migrates, publishes, remixes and persists across restart', opts, async () => {
  const pool = await freshPool();
  await pool.end();
  let s = await startServer({ DATABASE_URL: url! });
  try {
    assert.deepEqual(await (await fetch(s.base + '/api/health')).json(), { status: 'ok', storage: 'postgres' });
    const a = await (await postJson(s.base, '/api/publications', { spec: templates[1] })).json();
    const b = await (await postJson(s.base, '/api/publications', { spec: templates[1], parent: a.id })).json();
    assert.equal(b.parent, a.id);
    await s.stop();
    s = await startServer({ DATABASE_URL: url! });
    const all = await (await fetch(s.base + '/api/publications')).json();
    assert.equal(all.length, 2);
    assert.equal((await fetch(s.base + '/api/publications/' + a.id)).status, 200);
  } finally { await s.stop(); }
});
