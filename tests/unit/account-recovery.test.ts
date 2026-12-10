import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthService } from '../../src/auth/service.ts';
import { createFileRepository } from '../../src/persistence/file.ts';

test('security updates require password, rotate recovery codes, revoke sessions, and recovery is single-use', async () => {
  const repo = createFileRepository(null);
  const auth = createAuthService(repo, { sessionTtlMs: 60_000 });
  const input = { email: 'recovery@example.com', password: 'original-password', displayName: 'Creator' };
  const first = await auth.register(input);
  const other = await auth.login(input);
  await assert.rejects(auth.updateSecurity(first.user.id, { currentPassword: 'wrong' }));
  const secured = await auth.updateSecurity(first.user.id, { currentPassword: input.password });
  assert.equal(await auth.authenticate(first.token), null);
  assert.equal(await auth.authenticate(other.token), null);
  assert.equal((await auth.authenticate(secured.token))?.id, first.user.id);
  const stored = await repo.users.getById(first.user.id);
  assert.notEqual(stored?.recoveryHash, secured.recoveryCode);
  assert.equal(stored?.recoveryHash?.length, 64);
  await assert.rejects(auth.recover({ email: input.email, recoveryCode: 'wrong', password: 'replacement-password' }));
  const reset = await auth.recover({ email: input.email, recoveryCode: secured.recoveryCode, password: 'replacement-password' });
  assert.equal(await auth.authenticate(secured.token), null);
  assert.ok(await auth.authenticate(reset.token));
  await assert.rejects(auth.login(input));
  await assert.rejects(auth.recover({ email: input.email, recoveryCode: secured.recoveryCode, password: 'another-password' }));
  await auth.login({ ...input, password: 'replacement-password' });
  assert.equal((await repo.users.getById(first.user.id))?.recoveryHash, null);
});

test('concurrent resets admit one winner and rotated codes stop working', async () => {
  const repo = createFileRepository(null), auth = createAuthService(repo, { sessionTtlMs: 60_000 });
  const input = { email: 'race@example.com', password: 'original-password', displayName: 'Creator' };
  const account = await auth.register(input);
  const a = await auth.updateSecurity(account.user.id, { currentPassword: input.password });
  const b = await auth.updateSecurity(account.user.id, { currentPassword: input.password });
  await assert.rejects(auth.recover({ email: input.email, recoveryCode: a.recoveryCode, password: 'replacement-password' }));
  const results = await Promise.allSettled([1, 2].map(() => auth.recover({ email: input.email, recoveryCode: b.recoveryCode, password: 'replacement-password' })));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
});
