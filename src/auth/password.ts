import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';

import { AppError } from '../platform/errors.ts';

// scrypt is deliberately expensive. Cap concurrent hashes and the waiting queue so a sign-in flood
// cannot exhaust CPU/memory (each hash uses ~16 MB); excess requests fail fast with 429.
const MAX_CONCURRENT = 4, MAX_QUEUED = 64;
let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) {
    if (waiting.length >= MAX_QUEUED) throw new AppError('RATE_LIMITED', 'Sign-in is busy, try again shortly', { retryAfterSeconds: 2 });
    await new Promise<void>((r) => waiting.push(r));
  }
  active++;
  try { return await fn(); } finally { active--; waiting.shift()?.(); }
}
const scrypt = (pw: string, salt: Buffer, len: number, opts: ScryptOptions) =>
  slot(() => new Promise<Buffer>((resolve, reject) => scryptCb(pw, salt, len, opts, (e, key) => (e ? reject(e) : resolve(key)))));

const PARAMS = { N: 16384, r: 8, p: 1, len: 32 } as const;

/** Format: scrypt$N$r$p$saltB64$hashB64 — parameters are stored so they can be raised later. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, PARAMS.len, { N: PARAMS.N, r: PARAMS.r, p: PARAMS.p, maxmem: 64 * 1024 * 1024 });
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, saltB64, hashB64] = stored.split('$');
  if (alg !== 'scrypt' || !saltB64 || !hashB64) return false;
  // Stored parameters are trusted only within sane bounds (a tampered row must not trigger a huge hash).
  if (!(Number(n) <= 1 << 17 && Number(r) <= 16 && Number(p) <= 4)) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const key = await scrypt(password.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 });
  return key.length === expected.length && timingSafeEqual(key, expected);
}
