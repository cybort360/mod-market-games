// In-process operational metrics (Prometheus text exposition) and threshold alerts.
// Single-process by design: each instance reports its own counters; scrape every instance.
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { Logger } from './logger.ts';

const BUCKETS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000] as const;

export function createMetrics() {
  const requests = new Map<string, number>();          // `${route}|${method}|${status}`
  const latency = new Map<string, number[]>();         // route → bucket counts (+Inf last)
  const latencySum = new Map<string, number>();
  const counters = new Map<string, number>();          // free-form named counters
  const loop = monitorEventLoopDelay({ resolution: 20 });
  loop.enable();
  let windowReq = 0, window5xx = 0;
  const started = Date.now();
  return {
    observe(route: string, method: string, status: number, ms: number) {
      const k = `${route}|${method}|${status}`;
      requests.set(k, (requests.get(k) ?? 0) + 1);
      const b = latency.get(route) ?? Array(BUCKETS.length + 1).fill(0);
      const i = BUCKETS.findIndex((x) => ms <= x);
      b[i === -1 ? BUCKETS.length : i]++;
      latency.set(route, b);
      latencySum.set(route, (latencySum.get(route) ?? 0) + ms);
      windowReq++;
      if (status >= 500) window5xx++;
    },
    inc(name: string, by = 1) { counters.set(name, (counters.get(name) ?? 0) + by); },
    /** Returns and resets the alert window counters. */
    takeWindow() { const w = { requests: windowReq, errors5xx: window5xx }; windowReq = 0; window5xx = 0; return w; },
    eventLoopP99Ms: () => loop.percentile(99) / 1e6,
    render(extra: Record<string, number> = {}): string {
      const out: string[] = [];
      out.push('# TYPE mod_http_requests_total counter');
      for (const [k, n] of requests) { const [route, method, status] = k.split('|'); out.push(`mod_http_requests_total{route="${route}",method="${method}",status="${status}"} ${n}`); }
      out.push('# TYPE mod_http_request_duration_ms histogram');
      for (const [route, b] of latency) {
        let cum = 0;
        BUCKETS.forEach((le, i) => { cum += b[i]!; out.push(`mod_http_request_duration_ms_bucket{route="${route}",le="${le}"} ${cum}`); });
        cum += b[BUCKETS.length]!;
        out.push(`mod_http_request_duration_ms_bucket{route="${route}",le="+Inf"} ${cum}`, `mod_http_request_duration_ms_count{route="${route}"} ${cum}`, `mod_http_request_duration_ms_sum{route="${route}"} ${Math.round(latencySum.get(route) ?? 0)}`);
      }
      for (const [name, n] of counters) out.push(`# TYPE mod_${name} counter`, `mod_${name} ${n}`);
      const mem = process.memoryUsage();
      const gauges: Record<string, number> = { process_uptime_seconds: Math.round((Date.now() - started) / 1000), process_rss_bytes: mem.rss, process_heap_used_bytes: mem.heapUsed, event_loop_delay_p99_ms: Math.round(this.eventLoopP99Ms() * 10) / 10, ...extra };
      for (const [name, v] of Object.entries(gauges)) out.push(`# TYPE mod_${name} gauge`, `mod_${name} ${v}`);
      return out.join('\n') + '\n';
    },
  };
}
export type Metrics = ReturnType<typeof createMetrics>;

export interface AlertInputs { metrics: Metrics; log: Logger; webhook?: string | undefined; probes: () => Promise<{ dbOk: boolean; upstreamBudgetUsed: number | null; upstreamBackoff: boolean }> }

/**
 * Evaluates alert rules every interval. Alerts are structured log lines (`alert.*`, level error) —
 * route them with your log shipper — and, if ALERT_WEBHOOK_URL is set, a JSON POST (rate-limited per rule).
 */
export function startAlerts(o: AlertInputs, intervalMs = 60_000) {
  const lastSent = new Map<string, number>();
  const fire = (rule: string, detail: Record<string, unknown>) => {
    o.log.error(`alert.${rule}`, detail);
    if (!o.webhook || Date.now() - (lastSent.get(rule) ?? 0) < 15 * 60_000) return;
    lastSent.set(rule, Date.now());
    fetch(o.webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ service: 'mod', alert: rule, ...detail, at: new Date().toISOString() }), signal: AbortSignal.timeout(5000) })
      .catch((e) => o.log.warn('alert.webhook.failed', { error: (e as Error).message }));
  };
  const tick = async () => {
    const w = o.metrics.takeWindow();
    if (w.requests >= 20 && w.errors5xx / w.requests > 0.05) fire('error_rate', { requests: w.requests, errors5xx: w.errors5xx });
    const p99 = o.metrics.eventLoopP99Ms();
    if (p99 > 250) fire('event_loop_lag', { p99Ms: Math.round(p99) });
    try {
      const p = await o.probes();
      if (!p.dbOk) fire('database_unavailable', {});
      if (p.upstreamBudgetUsed !== null && p.upstreamBudgetUsed >= 0.8) fire('upstream_budget', { usedFraction: Math.round(p.upstreamBudgetUsed * 100) / 100 });
      if (p.upstreamBackoff) fire('upstream_backoff', {});
    } catch (e) { fire('probe_failed', { error: (e as Error).message }); }
  };
  const t = setInterval(() => void tick(), intervalMs);
  t.unref();
  return { stop: () => clearInterval(t), tick };
}
