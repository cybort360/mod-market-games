import { AppError } from './errors.ts';

/**
 * Fixed-window limiter with bounded memory. v0.2 kept one Map entry per client forever;
 * this version prunes expired windows and caps the number of tracked keys.
 */
export function createRateLimiter(options: { limit: number; windowMs: number; maxKeys?: number; now?: () => number; name?: string }) {
  const { limit, windowMs, maxKeys = 10_000, now = Date.now, name = 'Request' } = options;
  const windows = new Map<string, { start: number; count: number }>();
  const prune = (t: number) => {
    for (const [k, w] of windows) if (t - w.start >= windowMs) windows.delete(k);
    // Still too many live keys: drop oldest (Map preserves insertion order).
    while (windows.size >= maxKeys) windows.delete(windows.keys().next().value!);
  };
  return {
    /** Records one hit; throws RATE_LIMITED when the window is exhausted. */
    consume(key: string): void {
      const t = now();
      let w = windows.get(key);
      if (!w || t - w.start >= windowMs) {
        if (!w && windows.size >= maxKeys) prune(t);
        w = { start: t, count: 0 };
        windows.delete(key);
        windows.set(key, w);
      }
      w.count++;
      if (w.count > limit) {
        const retryAfterSeconds = Math.max(1, Math.ceil((w.start + windowMs - t) / 1000));
        throw new AppError('RATE_LIMITED', `${name} rate exceeded`, { retryAfterSeconds });
      }
    },
    size: () => windows.size,
  };
}
export type RateLimiter = ReturnType<typeof createRateLimiter>;
