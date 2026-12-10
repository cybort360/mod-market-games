import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthService } from '../../src/auth/service.ts';
import { createPool, createPostgresRepository } from '../../src/persistence/postgres.ts';
import { migrate } from '../../src/persistence/migrate.ts';

const url = process.env.TEST_DATABASE_URL;
test('PostgreSQL credential replacement is atomic, revokes sessions and rejects concurrent recovery reuse', { skip: !url }, async () => {
  const pool = createPool(url!);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await migrate(pool);
  const repo = createPostgresRepository(pool);
  try {
    const auth = createAuthService(repo, { sessionTtlMs: 60_000 });
    const input = { email: 'secure@example.test', password: 'original-password', displayName: 'Secure Creator' };
    const first = await auth.register(input), other = await auth.login(input);
    const updated = await auth.updateSecurity(first.user.id, { currentPassword: input.password, password: 'replacement-password' });
    assert.equal(await auth.authenticate(first.token), null); assert.equal(await auth.authenticate(other.token), null);
    await assert.rejects(auth.login(input));
    assert.ok(await auth.login({ ...input, password: 'replacement-password' }));
    const results = await Promise.allSettled([1, 2].map(() => auth.recover({ email: input.email, recoveryCode: updated.recoveryCode, password: 'recovered-password' })));
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(await auth.authenticate(updated.token), null);
    assert.equal((await repo.users.getById(first.user.id))?.recoveryHash, null);
  } finally { await pool.end(); }
});
