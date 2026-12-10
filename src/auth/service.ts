import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import * as z from 'zod';
import { AppError } from '../platform/errors.ts';
import type { Repository, UserRecord } from '../persistence/types.ts';
import { hashPassword, verifyPassword } from './password.ts';

export const SESSION_COOKIE = 'mod_session';

export const registerInput = z.object({
  email: z.preprocess((v) => (typeof v === 'string' ? v.trim().toLowerCase() : v), z.email('must be a valid email').max(254)),
  password: z.string().min(10, 'must be at least 10 characters').max(200),
  displayName: z.string().trim().min(1, 'is required').max(40),
});
export const loginInput = z.object({ email: z.string().trim().max(254), password: z.string().max(200) });

export interface PublicUser { id: string; displayName: string }
export const publicUser = (u: UserRecord): PublicUser => ({ id: u.id, displayName: u.displayName });

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const details = r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
  throw new AppError('VALIDATION_FAILED', `${details[0]!.path} ${details[0]!.message}`.trim(), { details });
}

// Dummy hash so failed lookups take as long as wrong passwords (no account enumeration by timing).
const DUMMY = hashPassword('not-a-real-password-placeholder');

/** Creator accounts and opaque server-side sessions. Only a SHA-256 of the token is stored. */
export function createAuthService(repo: Repository, options: { sessionTtlMs: number; now?: () => number }) {
  const now = options.now ?? Date.now;
  async function startSession(user: UserRecord) {
    const token = randomBytes(32).toString('base64url');
    const createdAt = new Date(now());
    const expiresAt = new Date(now() + options.sessionTtlMs);
    await repo.sessions.create({ tokenHash: hashToken(token), userId: user.id, createdAt: createdAt.toISOString(), expiresAt: expiresAt.toISOString() });
    return { token, expiresAt, user: publicUser(user) };
  }
  return {
    async register(input: unknown) {
      const { email, password, displayName } = parse(registerInput, input);
      if (await repo.users.getByEmail(email)) throw new AppError('CONFLICT', 'An account with this email already exists');
      const user = await repo.users.create({ id: randomUUID(), email, displayName, passwordHash: await hashPassword(password), createdAt: new Date(now()).toISOString() });
      return startSession(user);
    },
    async login(input: unknown) {
      const { email, password } = parse(loginInput, input);
      const user = await repo.users.getByEmail(email.toLowerCase());
      const ok = user ? await verifyPassword(password, user.passwordHash) : (await verifyPassword(password, await DUMMY), false);
      if (!user || !ok) throw new AppError('UNAUTHENTICATED', 'Email or password is incorrect');
      return startSession(user);
    },
    async updateSecurity(userId: string, input: unknown) {
      const { currentPassword, password } = parse(z.object({ currentPassword: z.string().max(200), password: registerInput.shape.password.optional() }), input);
      const user = await repo.users.getById(userId);
      if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) throw new AppError('UNAUTHENTICATED', 'Current password is incorrect');
      const recoveryCode = randomBytes(32).toString('base64url');
      const passwordHash = password ? await hashPassword(password) : user.passwordHash;
      if (!(await repo.users.replaceCredentials(user, passwordHash, hashToken(recoveryCode)))) throw new AppError('CONFLICT', 'Account changed. Sign in and try again');
      return { ...await startSession({ ...user, passwordHash }), recoveryCode };
    },
    async recover(input: unknown) {
      const { email, recoveryCode, password } = parse(z.object({ email: z.string().trim().max(254), recoveryCode: z.string().trim().min(1).max(100), password: registerInput.shape.password }), input);
      const user = await repo.users.getByEmail(email.toLowerCase());
      const supplied = Buffer.from(hashToken(recoveryCode));
      const expected = Buffer.from(user?.recoveryHash ?? hashToken('invalid'));
      if (!user || !user.recoveryHash || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new AppError('UNAUTHENTICATED', 'Email or recovery code is incorrect');
      const passwordHash = await hashPassword(password);
      if (!(await repo.users.replaceCredentials(user, passwordHash, null))) throw new AppError('UNAUTHENTICATED', 'Email or recovery code is incorrect');
      return startSession({ ...user, passwordHash });
    },
    async logout(token: string | undefined) {
      if (token) await repo.sessions.delete(hashToken(token));
    },
    /** Returns the signed-in user, or null for missing/expired/unknown sessions. */
    async authenticate(token: string | undefined): Promise<PublicUser | null> {
      if (!token || token.length > 100) return null;
      const s = await repo.sessions.get(hashToken(token));
      if (!s) return null;
      if (new Date(s.expiresAt).getTime() <= now()) {
        await repo.sessions.delete(s.tokenHash);
        return null;
      }
      const user = await repo.users.getById(s.userId);
      return user ? publicUser(user) : null;
    },
    pruneSessions: () => repo.sessions.deleteExpired(new Date(now())),
    /** Session for an already-authenticated identity (e.g. a verified wallet signature). */
    async sessionFor(userId: string) {
      const user = await repo.users.getById(userId);
      if (!user) throw new AppError('UNAUTHENTICATED', 'Account not found');
      return startSession(user);
    },
  };
}
export type AuthService = ReturnType<typeof createAuthService>;

export function sessionCookie(token: string, expiresAt: Date, secure: boolean): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secure ? '; Secure' : ''}`;
}
export function clearedSessionCookie(secure: boolean): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}
