import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppError, toErrorBody } from './errors.ts';

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

/** Production behind HTTPS: HSTS and upgrade-insecure-requests. Called once at startup. */
export function enableProductionHeaders(): void {
  SECURITY_HEADERS['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  if (!SECURITY_HEADERS['Content-Security-Policy']!.includes('upgrade-insecure-requests')) SECURITY_HEADERS['Content-Security-Policy'] += '; upgrade-insecure-requests';
}

export function sendJson(res: ServerResponse, status: number, data: unknown, headers: Record<string, string> = {}): void {
  const body = JSON.stringify(data);
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(res.req?.method === 'HEAD' ? undefined : body);
}

export function sendError(res: ServerResponse, e: unknown, requestId?: string): void {
  const { status, body } = toErrorBody(e, requestId);
  const headers: Record<string, string> = {};
  if (e instanceof AppError && e.retryAfterSeconds) headers['Retry-After'] = String(e.retryAfterSeconds);
  if (status === 405) headers['Allow'] = 'GET, HEAD, POST';
  sendJson(res, status, body, headers);
}

/** Reads a JSON body with a hard size cap. Requires application/json (forces CORS preflight cross-origin). */
export async function readJson(req: IncomingMessage, maxBytes = 64 * 1024): Promise<unknown> {
  const type = String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json') throw new AppError('UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json');
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) throw new AppError('PAYLOAD_TOO_LARGE', `Payload exceeds ${maxBytes / 1024} KB`);
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxBytes) throw new AppError('PAYLOAD_TOO_LARGE', `Payload exceeds ${maxBytes / 1024} KB`);
    parts.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch {
    throw new AppError('INVALID_JSON', 'Request body is not valid JSON');
  }
}

/** Same-origin guard for state-changing requests. */
export function assertSameOrigin(req: IncomingMessage): void {
  const site = req.headers['sec-fetch-site'];
  if (site === 'cross-site') throw new AppError('FORBIDDEN', 'Cross-site request rejected');
  const origin = req.headers.origin;
  if (!origin) return;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    throw new AppError('FORBIDDEN', 'Origin mismatch');
  }
  if (host !== req.headers.host) throw new AppError('FORBIDDEN', 'Origin mismatch');
}

export function clientKey(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const fwd = req.headers['x-forwarded-for'];
    const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.socket.remoteAddress ?? 'unknown';
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* ignore malformed cookie */
    }
  }
  return out;
}

// ---- Tiny router -------------------------------------------------------------
export type Handler<C> = (ctx: C, params: Record<string, string>) => Promise<void> | void;
interface Route<C> { method: string; path: string; parts: string[]; handler: Handler<C> }

export function createRouter<C>() {
  const routes: Route<C>[] = [];
  const add = (method: string, path: string, handler: Handler<C>) => routes.push({ method, path, parts: path.split('/').filter(Boolean), handler });
  return {
    get: (p: string, h: Handler<C>) => add('GET', p, h),
    post: (p: string, h: Handler<C>) => add('POST', p, h),
    /** Returns the handler for the request, `null` when no path matches, or throws 405. */
    match(method: string, pathname: string): { handler: Handler<C>; params: Record<string, string>; pattern: string } | null {
      const segs = pathname.split('/').filter(Boolean);
      let pathMatched = false;
      for (const r of routes) {
        if (r.parts.length !== segs.length) continue;
        const params: Record<string, string> = {};
        const ok = r.parts.every((p, i) => {
          if (p.startsWith(':')) {
            try { params[p.slice(1)] = decodeURIComponent(segs[i]!); } catch { return false; }
            return true;
          }
          return p === segs[i];
        });
        if (!ok) continue;
        pathMatched = true;
        const m = method === 'HEAD' ? 'GET' : method;
        if (r.method === m) return { handler: r.handler, params, pattern: r.path };
      }
      if (pathMatched) throw new AppError('METHOD_NOT_ALLOWED', 'Method not allowed');
      return null;
    },
  };
}
