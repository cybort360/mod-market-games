import * as z from 'zod';
import { AppError } from '../platform/errors.ts';

const slotResponse = z.object({ result: z.number().int().nonnegative() });

/** Read-only slot check with a short cache so the endpoint cannot be used to hammer the RPC. */
export function makeSolanaProbe(options: { url: string; fetcher?: typeof fetch; ttl?: number; now?: () => number }) {
  const { url, fetcher = fetch, ttl = 10_000, now = Date.now } = options;
  let cached: { time: number; value: { slot: number; asOf: string } } | null = null;
  let inflight: Promise<{ slot: number; asOf: string }> | null = null;
  return {
    async slot() {
      if (cached && now() - cached.time < ttl) return cached.value;
      if (inflight) return inflight;
      inflight = (async () => {
        try {
          const res = await fetcher(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSlot', params: [{ commitment: 'confirmed' }] }), signal: AbortSignal.timeout(6000) });
          const parsed = slotResponse.safeParse(await res.json());
          if (!res.ok || !parsed.success) throw new Error('bad response');
          const value = { slot: parsed.data.result, asOf: new Date(now()).toISOString() };
          cached = { time: now(), value };
          return value;
        } catch (cause) {
          throw new AppError('UPSTREAM_UNAVAILABLE', 'Solana RPC unavailable', { cause });
        } finally {
          inflight = null;
        }
      })();
      return inflight;
    },
  };
}
