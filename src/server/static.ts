import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { brotliCompressSync, gzipSync, constants as zc } from 'node:zlib';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppError } from '../platform/errors.ts';
import { SECURITY_HEADERS } from '../platform/http.ts';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.map': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const MAX_CACHED = 64; // bounded asset cache (the bundle has ~10 files)

interface Entry { raw: Buffer; br: Buffer; gz: Buffer; etag: string }

/**
 * Explicit allowlist: request path → file on disk. Nothing else is ever served.
 * Production: assets are read once, pre-compressed (brotli + gzip) and served with ETags.
 * Content-hashed chunks are immutable; entry files revalidate. Source maps are not served in production.
 */
export function createStaticAssets(root: string, options: { cache: boolean; sourceMaps?: boolean }) {
  const sourceMaps = options.sourceMaps ?? !options.cache;
  const fixed: Record<string, string> = {
    'index.html': path.join(root, 'public/index.html'),
    'style.css': path.join(root, 'dist/client/style.css'), // bundled from src/client/styles/
    'main.js': path.join(root, 'dist/client/main.js'),
    'xyflow.css': path.join(root, 'dist/client/xyflow.css'),
    ...Object.fromEntries(['mod-logo.svg', 'mod-logo-light.svg', 'mod-logo-mono.svg', 'mod-symbol.svg', 'favicon.svg', 'LICENSE-Space-Grotesk.txt'].map((name) => [`brand/${name}`, path.join(root, 'dist/client/brand', name)])),
    ...(sourceMaps ? { 'main.js.map': path.join(root, 'dist/client/main.js.map') } : {}),
  };
  /** Code-split chunks emitted by the bundler: strict name pattern, served only from dist/client/chunks. */
  const CHUNK = sourceMaps ? /^chunks\/[A-Za-z0-9_-]{1,80}\.js(\.map)?$/ : /^chunks\/[A-Za-z0-9_-]{1,80}\.js$/;
  /** Self-hosted, open-licensed fonts (and their licence texts), copied in by the build. */
  const FONT = /^fonts\/(?:[a-z][a-z-]{0,39}\.woff2|LICENSE-[a-z][a-z-]{0,39}\.txt)$/;
  const memo = new Map<string, Entry>();
  const isAppRoute = (p: string) => p === '/' || /^\/mod(\/.*)?$/.test(p);
  const fileFor = (name: string) => fixed[name] ?? (CHUNK.test(name) || FONT.test(name) ? path.join(root, 'dist/client', name) : null);

  async function load(name: string): Promise<Entry> {
    const hit = memo.get(name);
    if (hit) return hit;
    let raw: Buffer;
    try {
      raw = await readFile(fileFor(name)!);
    } catch {
      // Unknown chunk names are a plain 404 and are never remembered (no unbounded growth).
      if (name.startsWith('chunks/') || name.startsWith('fonts/')) throw new AppError('NOT_FOUND', 'Not found');
      throw new AppError('SERVICE_UNAVAILABLE', name.startsWith('main.js') ? 'Client bundle missing — run `npm run build`' : 'Asset unavailable');
    }
    const packed = name.endsWith('.woff2'); // already compressed
    const e: Entry = {
      raw,
      br: options.cache && !packed ? brotliCompressSync(raw, { params: { [zc.BROTLI_PARAM_QUALITY]: 10 } }) : raw,
      gz: options.cache && !packed ? gzipSync(raw, { level: 9 }) : raw,
      etag: `"${createHash('sha256').update(raw).digest('base64url').slice(0, 22)}"`,
    };
    if (options.cache && memo.size < MAX_CACHED) memo.set(name, e);
    return e;
  }

  return {
    resolve(pathname: string): string | null {
      if (isAppRoute(pathname)) return 'index.html';
      const name = pathname.slice(1);
      return fileFor(name) ? name : null;
    },
    async send(res: ServerResponse, name: string, head: boolean, req?: IncomingMessage): Promise<void> {
      const e = await load(name);
      const immutable = options.cache && (name.startsWith('chunks/') || name.endsWith('.woff2'));
      const cache = !options.cache || name === 'index.html' ? 'no-cache' : immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=300, must-revalidate';
      const headers: Record<string, string | number> = { ...SECURITY_HEADERS, 'Content-Type': TYPES[path.extname(name)] ?? 'application/octet-stream', 'Cache-Control': cache, ETag: e.etag, Vary: 'Accept-Encoding' };
      if (req?.headers['if-none-match'] === e.etag) { res.writeHead(304, headers); res.end(); return; }
      const accept = String(req?.headers['accept-encoding'] ?? '');
      let body = e.raw;
      if (name.endsWith('.woff2')) { /* serve as-is */ }
      else if (options.cache && /\bbr\b/.test(accept)) { body = e.br; headers['Content-Encoding'] = 'br'; }
      else if (options.cache && /\bgzip\b/.test(accept)) { body = e.gz; headers['Content-Encoding'] = 'gzip'; }
      headers['Content-Length'] = body.length;
      res.writeHead(200, headers);
      res.end(head ? undefined : body);
    },
  };
}
