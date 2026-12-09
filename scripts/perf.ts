// Performance measurement against a production-mode server (local machine; numbers are indicative).
//   PERF_DATABASE_URL=postgres://…/mod_test npm run perf      (the schema is RESET and seeded)
// Seeds 300 games, 6,000 plays and 900 ratings, then measures API latency (sequential requests)
// and page loads in Chromium (transferred bytes, requests, FCP, DOMContentLoaded).
import { generateKeyPairSync } from 'node:crypto';
import { chromium } from '@playwright/test';
import { createPool } from '../src/persistence/postgres.ts';
import { migrate } from '../src/persistence/migrate.ts';
import { templates } from '../src/spec/templates.ts';
import { startServer } from '../tests/integration/helpers.ts';

const url = process.env.PERF_DATABASE_URL;
if (!url) { console.error('PERF_DATABASE_URL is required (its schema is reset)'); process.exit(1); }
const pool = createPool(url);
await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
await migrate(pool);

// ---- Seed -------------------------------------------------------------------------------
const owner = crypto.randomUUID();
await pool.query("INSERT INTO users (id, email, display_name, password_hash, created_at, handle) VALUES ($1,'perf@example.com','Perf Creator','x',now(),'perf-creator')", [owner]);
const cats = ['economy', 'arcade', 'strategy', 'casual'];
for (let i = 0; i < 300; i++) {
  const t = templates[i % 3]!, gid = crypto.randomUUID(), vid = crypto.randomUUID();
  const spec = { ...t, title: `${t.title} ${i}` };
  await pool.query("INSERT INTO games (id, slug, owner_id, title, archetype, category, tags, visibility, preview_token, published_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'public',md5(random()::text), now() - ($8 || ' minutes')::interval)", [gid, `perf-${i}`, owner, spec.title, t.game, cats[i % 4], ['perf'], String(i)]);
  await pool.query('INSERT INTO publications (id, created_at, owner_id, schema_version, game, title, spec, game_id) VALUES ($1, now(), $2, 4, $3, $4, $5, $6)', [vid, owner, t.game, spec.title, JSON.stringify(spec), gid]);
  await pool.query('UPDATE games SET current_version = $2 WHERE id = $1', [gid, vid]);
}
await pool.query("INSERT INTO plays (id, game_id, version_id, guest_id, started_at, ended_at, outcome, score, duration_ms) SELECT gen_random_uuid(), g.id, g.current_version, 'guest-' || (n % 500), now() - (n % 9 || ' days')::interval, now(), 'won', 100, 60000 FROM generate_series(1, 6000) n JOIN LATERAL (SELECT id, current_version FROM games OFFSET (n % 300) LIMIT 1) g ON true");
const raters = Array.from({ length: 30 }, () => crypto.randomUUID());
for (const [i, u] of raters.entries()) await pool.query("INSERT INTO users (id, email, display_name, password_hash, created_at, handle) VALUES ($1,$2,'Rater','x',now(),$3)", [u, `r${i}@example.com`, `rater-${i}`]);
await pool.query('INSERT INTO ratings (user_id, game_id, stars) SELECT u, g.id, 1 + (abs(hashtext(u::text || g.id::text)) % 5) FROM unnest($1::uuid[]) u CROSS JOIN (SELECT id FROM games LIMIT 30) g', [raters]);
await pool.end();

const s = await startServer({
  NODE_ENV: 'production', DATABASE_URL: url, PUBLIC_ORIGIN: 'https://mod.example', LOG_LEVEL: 'warn', API_RATE_LIMIT_PER_MINUTE: '100000',
  ATTESTOR_PRIVATE_KEY: generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
});
const out: string[] = [];
try {
  // ---- API latency -------------------------------------------------------------------------
  const pct = (xs: number[], p: number) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))]!;
  out.push('| Endpoint | n | p50 ms | p95 ms |', '|---|---|---|---|');
  for (const path of ['/api/config', '/api/discover', '/api/games?sort=trending', '/api/games?q=Market', '/api/games/perf-7', '/api/market/catalog', '/api/game-types']) {
    const xs: number[] = [];
    for (let i = 0; i < 60; i++) { const t = performance.now(); const r = await fetch(s.base + path); await r.arrayBuffer(); if (!r.ok) throw new Error(`${path} ${r.status}`); xs.push(performance.now() - t); }
    out.push(`| \`${path}\` | ${xs.length} | ${pct(xs, 0.5).toFixed(1)} | ${pct(xs, 0.95).toFixed(1)} |`);
  }
  // ---- Page loads (cold cache, then warm) ----------------------------------------------------
  const browser = await chromium.launch();
  out.push('', '| Page | Viewport | Requests | Transferred (KB) | JS transferred (KB) | FCP ms | DOMContentLoaded ms | Warm reload transferred (KB) |', '|---|---|---|---|---|---|---|---|');
  for (const [name, path] of [['Landing', '/mod'], ['Game details', '/mod/g/perf-7'], ['Volatility play', '/mod/play/1'], ['Market City play', '/mod/play/0'], ['Studio', '/mod/studio']] as const) {
    for (const vp of [{ width: 1440, height: 900, label: 'desktop' }, { width: 390, height: 844, label: 'mobile' }]) {
      const ctx = await browser.newContext({ viewport: vp });
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      let bytes = 0, js = 0, reqs = 0;
      const types = new Map<string, string>();
      cdp.on('Network.responseReceived', (e) => types.set(e.requestId, e.response.mimeType));
      cdp.on('Network.loadingFinished', (e) => { reqs++; bytes += e.encodedDataLength; if (/javascript/.test(types.get(e.requestId) ?? '')) js += e.encodedDataLength; });
      await page.goto(s.base + path, { waitUntil: 'networkidle' });
      const t = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
        const fcp = performance.getEntriesByName('first-contentful-paint')[0];
        return { fcp: fcp ? fcp.startTime : -1, dcl: nav.domContentLoadedEventEnd };
      });
      const cold = { bytes, js, reqs };
      bytes = 0; js = 0; reqs = 0;
      await page.reload({ waitUntil: 'networkidle' });
      out.push(`| ${name} | ${vp.label} | ${cold.reqs} | ${(cold.bytes / 1024).toFixed(1)} | ${(cold.js / 1024).toFixed(1)} | ${t.fcp.toFixed(0)} | ${t.dcl.toFixed(0)} | ${(bytes / 1024).toFixed(1)} |`);
      await ctx.close();
    }
  }
  await browser.close();
  console.log(out.join('\n'));
} finally {
  await s.stop();
}
