import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { hashPassword, verifyPassword } from '../../src/auth/password.ts';
import { createAuthService } from '../../src/auth/service.ts';
import { createPublishingService } from '../../src/publishing/service.ts';
import { createFileRepository } from '../../src/persistence/file.ts';
import { importLegacyPublications } from '../../src/persistence/legacy-import.ts';
import { templates } from '../../src/spec/templates.ts';
import type { AppError } from '../../src/platform/errors.ts';

const fixture = new URL('../fixtures/v0.2-publications.json', import.meta.url).pathname;

test('password hashing: salted, verifiable, rejects wrong passwords', async () => {
  const a = await hashPassword('correct horse battery');
  const b = await hashPassword('correct horse battery');
  assert.notEqual(a, b);
  assert.match(a, /^scrypt\$16384\$8\$1\$/);
  assert.equal(await verifyPassword('correct horse battery', a), true);
  assert.equal(await verifyPassword('wrong horse battery', a), false);
  assert.equal(await verifyPassword('x', 'garbage'), false);
});

test('auth: register, login, duplicate email, session expiry and logout', async () => {
  let t = Date.now();
  const repo = createFileRepository(null);
  const auth = createAuthService(repo, { sessionTtlMs: 1000, now: () => t });
  const reg = await auth.register({ email: ' Ada@Example.com ', password: 'long-enough-pw', displayName: 'Ada' });
  assert.equal((await auth.authenticate(reg.token))?.displayName, 'Ada');
  await assert.rejects(auth.register({ email: 'ada@example.com', password: 'long-enough-pw', displayName: 'Ada2' }), (e: AppError) => e.code === 'CONFLICT');
  await assert.rejects(auth.register({ email: 'bad', password: 'short', displayName: '' }), (e: AppError) => e.code === 'VALIDATION_FAILED' && e.details!.length === 3);
  await assert.rejects(auth.login({ email: 'ada@example.com', password: 'nope-nope-nope' }), (e: AppError) => e.code === 'UNAUTHENTICATED');
  await assert.rejects(auth.login({ email: 'nobody@example.com', password: 'whatever-pw' }), (e: AppError) => e.code === 'UNAUTHENTICATED');
  const login = await auth.login({ email: 'ADA@example.com', password: 'long-enough-pw' });
  await auth.logout(login.token);
  assert.equal(await auth.authenticate(login.token), null);
  t += 1001;
  assert.equal(await auth.authenticate(reg.token), null, 'expired session rejected');
  assert.equal(await auth.authenticate(undefined), null);
});

test('publishing: anonymous policy, author override for accounts, remix rules', async () => {
  const repo = createFileRepository(null);
  const closed = createPublishingService(repo, { allowAnonymous: false });
  await assert.rejects(closed.publish({ spec: templates[0] }, null), (e: AppError) => e.code === 'UNAUTHENTICATED');
  const svc = createPublishingService(repo, { allowAnonymous: true });
  const user = { id: '11111111-1111-4111-8111-111111111111', displayName: 'Ada' };
  await repo.users.create({ ...user, email: 'a@b.co', passwordHash: 'x', createdAt: new Date().toISOString() });
  const mine = await svc.publish({ spec: { ...templates[0], author: 'Someone Famous' } }, user);
  assert.equal(mine.spec.author, 'Ada');
  assert.deepEqual(mine.owner, user);
  const anon = await svc.publish({ spec: templates[0], parent: mine.id }, null);
  assert.equal(anon.parent, mine.id);
  assert.equal(anon.owner, null);
  await assert.rejects(svc.publish({ spec: templates[1], parent: mine.id }, null), /Invalid remix parent/);
  await assert.rejects(svc.publish({ spec: templates[0], parent: 'missing' }, null), /Invalid remix parent/);
  await assert.rejects(svc.publish('nope', null), (e: AppError) => e.code === 'VALIDATION_FAILED');
  await assert.rejects(svc.get('missing'), (e: AppError) => e.code === 'NOT_FOUND');
  assert.equal((await svc.list()).length, 2);
});

test('file repository reads a v0.2 .storage/publications.json in place', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mod-legacy-'));
  copyFileSync(fixture, path.join(dir, 'publications.json'));
  const repo = createFileRepository(dir);
  const all = await repo.publications.list(100);
  assert.equal(all.length, 3);
  assert.ok(all.every((p) => p.spec.schemaVersion === 4));
  assert.equal(all.find((p) => p.spec.title === 'Legacy City remix')!.parent, '6f1c2a0e-4b1d-4c55-9a4e-0d6b7c1a2b01');
  // New writes stay readable after reload.
  await repo.publications.create({ id: 'new', createdAt: new Date().toISOString(), parent: null, ownerId: null, spec: templates[1]! });
  assert.equal((await createFileRepository(dir).publications.list(100)).length, 4);
});

test('legacy importer is idempotent and preserves ids and parents', async () => {
  const repo = createFileRepository(null);
  const first = await importLegacyPublications(fixture, repo);
  assert.equal(first.imported, 3);
  assert.deepEqual(first.invalid, []);
  const second = await importLegacyPublications(fixture, repo);
  assert.equal(second.imported, 0);
  assert.equal(second.skippedExisting, 3);
});
