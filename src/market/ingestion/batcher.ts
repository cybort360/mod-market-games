import { AppError } from '../../platform/errors.ts';
import type { Cached } from './ingestion.ts';

interface Waiter<T> { ttlMs: number; lastGoodMs: number; resolve: (v: Cached<T | null>) => void; reject: (e: unknown) => void }

/**
 * Coalesces per-item lookups (coin ids, pool addresses) arriving within `windowMs` into
 * chunked upstream calls, with a per-item cache. 1,000 players asking for the same or
 * different coins in the same moment produce ⌈distinct ids / chunk⌉ upstream calls.
 * Items the provider does not return resolve to `null` (missing), never to a default.
 */
export function createBatcher<T>(o: { windowMs: number; maxPerCall: number; now: () => number; retentionMs: number; load: (ids: string[]) => Promise<{ items: Map<string, T>; retrievedAt: number }> }) {
  const items = new Map<string, { value: T | null; retrievedAt: number }>();
  const queue = new Map<string, Waiter<T>[]>();
  const inflight = new Map<string, Promise<void>>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stats = { lookups: 0, itemCacheHits: 0, batches: 0 };

  async function runChunk(ids: string[], waiters: Map<string, Waiter<T>[]>) {
    stats.batches++;
    try {
      const { items: got, retrievedAt } = await o.load(ids);
      for (const id of ids) {
        const value = got.get(id) ?? null;
        items.set(id, { value, retrievedAt });
        for (const w of waiters.get(id) ?? []) w.resolve({ value, retrievedAt, cached: false, servedAfterFailure: false });
      }
    } catch (e) {
      for (const id of ids) {
        const last = items.get(id);
        for (const w of waiters.get(id) ?? []) {
          const allow = Math.min(w.lastGoodMs, o.retentionMs);
          if (last && allow > 0 && o.now() - last.retrievedAt <= allow && !(e instanceof AppError && (e.code === 'PROVIDER_REJECTED' || e.code === 'LIVE_DATA_NOT_CONFIGURED')))
            w.resolve({ value: last.value, retrievedAt: last.retrievedAt, cached: true, servedAfterFailure: true });
          else w.reject(e);
        }
      }
    }
  }

  function flush() {
    timer = null;
    const batch = new Map(queue);
    queue.clear();
    const ids = [...batch.keys()];
    for (let i = 0; i < ids.length; i += o.maxPerCall) {
      const chunk = ids.slice(i, i + o.maxPerCall);
      const p = runChunk(chunk, batch);
      for (const id of chunk) inflight.set(id, p);
      void p.finally(() => { for (const id of chunk) if (inflight.get(id) === p) inflight.delete(id); });
    }
  }

  function get(id: string, ttlMs: number, lastGoodMs: number): Promise<Cached<T | null>> {
      stats.lookups++;
      const hit = items.get(id);
      const age = hit ? o.now() - hit.retrievedAt : Infinity;
      if (hit && age < ttlMs && age <= o.retentionMs) {
        stats.itemCacheHits++;
        return Promise.resolve({ value: hit.value, retrievedAt: hit.retrievedAt, cached: true, servedAfterFailure: false });
      }
      const flying = inflight.get(id);
      if (flying) return flying.then(() => get(id, Infinity, lastGoodMs));
      return new Promise((resolve, reject) => {
        const list = queue.get(id) ?? [];
        list.push({ ttlMs, lastGoodMs, resolve, reject });
        queue.set(id, list);
        if (!timer) timer = setTimeout(flush, o.windowMs);
      });
  }

  return {
    get,
    sweep() { const t = o.now(); for (const [k, v] of items) if (t - v.retrievedAt > o.retentionMs) items.delete(k); },
    stats: () => ({ ...stats, cachedItems: items.size }),
  };
}
