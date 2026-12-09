import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { templates } from '../../src/spec/templates.ts';
import { postJson, startServer, type TestServer } from './helpers.ts';

// Ported from v0.2 tests/http.test.js, then extended. Runs against JSON file storage.
test('HTTP lifecycle: serve apps, fixtures, reject live without key, publish and remix, validate and persist', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mod-test-'));
  let s: TestServer | undefined;
  const post = (spec: unknown, parent: string | null = null) => postJson(s!.base, '/api/publications', { spec, parent });
  try {
    s = await startServer({ STORAGE_DIR: dir });
    for (const url of ['/', '/mod', '/mod/studio', '/mod/play/0', '/main.js', '/style.css']) assert.equal((await fetch(s.base + url)).status, 200, url);
    const demo = await (await fetch(s.base + '/api/market?source=pools')).json();
    assert.equal(demo.mode, 'sandbox');
    assert.equal(demo.rows.length, 6);
    const live = await fetch(s.base + '/api/market?mode=live');
    assert.equal(live.status, 502);
    assert.equal((await live.json()).code, 'LIVE_DATA_NOT_CONFIGURED');
    const response = await post(templates[0]);
    assert.equal(response.status, 201);
    const original = await response.json();
    const remix = await (await post({ ...templates[0], title: 'Remixed creation' }, original.id)).json();
    assert.equal(remix.parent, original.id);
    assert.equal((await post({ ...templates[0], type: 'foundry' }, original.id)).status, 400);
    assert.equal((await fetch(s.base + '/foundry/studio')).status, 404);
    assert.equal((await post({ ...templates[0], rules: [] })).status, 400);
    assert.equal((await fetch(s.base + '/api/publications/' + original.id)).status, 200);
    assert.equal((await fetch(s.base + '/api/publications/unknown')).status, 404);
    // v0.2 clients sent specs without schemaVersion; they must still publish.
    const { schemaVersion: _v, ...legacySpec } = templates[0]!;
    assert.equal((await post(legacySpec)).status, 201);
    await s.stop();
    s = await startServer({ STORAGE_DIR: dir });
    const all = await (await fetch(s.base + '/api/publications')).json();
    assert.equal(all.length, 3);
    assert.equal(all.find((x: { id: string }) => x.id === original.id).spec.title, templates[0]!.title);
  } finally {
    await s?.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('HTTP hardening: content type, origin, structured errors, HEAD, limits, headers', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mod-test-'));
  const s = await startServer({ STORAGE_DIR: dir });
  try {
    const plain = await fetch(s.base + '/api/publications', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ spec: templates[0] }) });
    assert.equal(plain.status, 415, 'text/plain (CORS-simple) bodies are refused');
    assert.equal((await postJson(s.base, '/api/publications', { spec: templates[0] }, { origin: 'https://evil.example' })).status, 403);
    assert.equal((await postJson(s.base, '/api/publications', { spec: templates[0] }, { 'sec-fetch-site': 'cross-site' })).status, 403);
    const bad = await fetch(s.base + '/api/publications', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
    const badBody = await bad.json();
    assert.equal(bad.status, 400);
    assert.equal(badBody.code, 'INVALID_JSON');
    assert.ok(badBody.requestId);
    assert.equal(bad.headers.get('x-request-id'), badBody.requestId);
    const invalid = await (await postJson(s.base, '/api/publications', { spec: { ...templates[1], rules: [{ ...templates[1]!.rules[0], high: 999 }, templates[1]!.rules[1]] } })).json();
    assert.equal(invalid.code, 'VALIDATION_FAILED');
    assert.equal(invalid.details[0].path, 'rules.0.high');
    const big = await postJson(s.base, '/api/publications', { spec: templates[0], pad: 'x'.repeat(400_000) });
    assert.equal(big.status, 413);
    const head = await fetch(s.base + '/mod', { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal((await fetch(s.base + '/api/publications', { method: 'DELETE' })).status, 405);
    assert.equal((await fetch(s.base + '/api/nope')).status, 404);
    assert.equal((await fetch(s.base + '/../package.json')).status, 404);
    assert.equal((await fetch(s.base + '/server.js')).status, 404);
    const home = await fetch(s.base + '/');
    assert.match(home.headers.get('content-security-policy')!, /script-src 'self'/);
    assert.equal(home.headers.get('x-frame-options'), 'DENY');
    assert.equal((await fetch(s.base + '/api/market?source=bogus')).status, 400);
    const health = await (await fetch(s.base + '/api/health')).json();
    assert.deepEqual(health, { status: 'ok', storage: 'file' });
    const status = await (await fetch(s.base + '/api/market/status')).json();
    assert.equal(status.configured, false);
  } finally {
    await s.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('HTTP auth: register, cookie session, publish as account, logout, anonymous publishing off', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mod-test-'));
  const s = await startServer({ STORAGE_DIR: dir, ALLOW_ANONYMOUS_PUBLISH: 'false' });
  try {
    assert.equal((await postJson(s.base, '/api/publications', { spec: templates[0] })).status, 401);
    const reg = await postJson(s.base, '/api/auth/register', { email: 'ada@example.com', password: 'a-long-password', displayName: 'Ada' });
    assert.equal(reg.status, 201);
    const cookie = reg.headers.get('set-cookie')!;
    assert.match(cookie, /mod_session=[\w-]{20,}; Path=\/; HttpOnly; SameSite=Lax/);
    const session = cookie.split(';')[0]!;
    assert.deepEqual((await (await fetch(s.base + '/api/auth/me', { headers: { cookie: session } })).json()).user.displayName, 'Ada');
    const pub = await (await postJson(s.base, '/api/publications', { spec: { ...templates[0], author: 'Impersonated' } }, { cookie: session })).json();
    assert.equal(pub.spec.author, 'Ada');
    assert.equal(pub.owner.displayName, 'Ada');
    assert.equal((await postJson(s.base, '/api/auth/register', { email: 'ADA@example.com', password: 'a-long-password', displayName: 'Copy' })).status, 409);
    assert.equal((await postJson(s.base, '/api/auth/login', { email: 'ada@example.com', password: 'wrong-password' })).status, 401);
    const out = await postJson(s.base, '/api/auth/logout', {}, { cookie: session });
    assert.match(out.headers.get('set-cookie')!, /Max-Age=0/);
    assert.equal((await (await fetch(s.base + '/api/auth/me', { headers: { cookie: session } })).json()).user, null);
  } finally {
    await s.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('startup fails fast with a clear message on invalid environment', async () => {
  await assert.rejects(startServer({ PORT: 'not-a-port' }), /Invalid environment: PORT/);
  await assert.rejects(startServer({ NODE_ENV: 'production' }), /DATABASE_URL is required in production/);
});

test('HTTP market intelligence: catalog, object readings, evaluation lab, resolve, challenges', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mod-test-'));
  const s = await startServer({ STORAGE_DIR: dir });
  try {
    const cat = await (await fetch(s.base + '/api/market/catalog')).json();
    assert.ok(cat.objects.length >= 15);
    assert.ok(cat.metrics.some((m: { id: string }) => m.id === 'range_24h_proxy'));
    assert.deepEqual(cat.modes, { live: false, historical: false, sandbox: true, historyMaxDays: 365 });
    assert.equal(cat.attribution.coingecko.href, 'https://www.coingecko.com/en/api');

    const obj = await (await fetch(s.base + '/api/market/objects/mo.solana.realized-vol-30d?mode=sandbox&scenario=storm')).json();
    assert.equal(obj.reading.status, 'ok');
    assert.ok(obj.reading.trace.length > 1);
    assert.equal(obj.reading.sources[0].provider, 'sandbox');
    const demoAlias = await (await fetch(s.base + '/api/market/objects/mo.solana.change-24h?mode=demo')).json();
    assert.equal(demoAlias.reading.mode, 'sandbox');
    const live = await fetch(s.base + '/api/market/objects/mo.solana.change-24h?mode=live');
    assert.equal(live.status, 502);
    assert.equal((await live.json()).code, 'LIVE_DATA_NOT_CONFIGURED');
    const hist = await (await fetch(s.base + '/api/market/objects/mo.solana.change-24h?mode=historical&asOf=2026-06-01')).json();
    assert.equal(hist.code, 'LIVE_DATA_NOT_CONFIGURED');
    assert.equal((await fetch(s.base + '/api/market/objects/nope')).status, 404);
    assert.equal((await fetch(s.base + '/api/market/objects/mo.solana.change-24h?mode=historical&asOf=bad')).status, 400);

    const def = { ...obj.object, id: 'my.test-object', transform: { op: 'invert', input: { op: 'normalize', input: { op: 'metric', source: { dataset: 'coin', assetId: 'solana' }, metric: 'change_24h' }, min: -20, max: 20 }, min: 0, max: 1 }, input: { min: 0, max: 1 } };
    const ev = await (await postJson(s.base, '/api/market/evaluate', { object: def, mode: { mode: 'sandbox', scenario: 'normal' } })).json();
    assert.equal(ev.reading.status, 'ok');
    assert.ok(Math.abs(ev.reading.raw - (1 - (4.2 + 20) / 40)) < 1e-9);
    const bad = await (await postJson(s.base, '/api/market/evaluate', { object: { ...def, transform: { op: 'last', input: def.transform.input.input } } })).json();
    assert.equal(bad.code, 'VALIDATION_FAILED');
    assert.ok(bad.details.some((d: { path: string }) => d.path.startsWith('transform')));

    const spec = { ...templates[0], rules: [{ target: 'production', object: 'mo.solana-trending.volume-24h', low: 60, high: 200 }, templates[0]!.rules[1]] };
    const res = await (await postJson(s.base, '/api/market/resolve', { spec, mode: { mode: 'sandbox', scenario: 'storm' } })).json();
    assert.equal(res.bindings.length, 2);
    assert.ok(res.params.production >= 60 && res.params.production <= 200);
    const ch = await postJson(s.base, '/api/challenges', { spec, mode: { mode: 'sandbox', scenario: 'storm' } });
    assert.equal(ch.status, 201);
    const c = await ch.json();
    assert.deepEqual(c.params, res.params);
    const again = await (await fetch(s.base + '/api/challenges/' + c.id)).json();
    assert.equal(again.inputHash, c.inputHash);
    assert.equal((await fetch(s.base + '/api/challenges/missing')).status, 404);
    assert.equal((await fetch(s.base + '/mod/market')).status, 200);
    assert.equal((await fetch(s.base + '/mod/c/' + c.id)).status, 200);
    const status = await (await fetch(s.base + '/api/market/status')).json();
    assert.equal(status.configured, false);
    assert.equal(status.cache.retentionHours, 24);
  } finally {
    await s.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('environment: retention above 24 h is refused at startup', async () => {
  await assert.rejects(startServer({ CG_RETENTION_HOURS: '48' }), /CG_RETENTION_HOURS must not exceed 24/);
});

test('HTTP competition: challenge play settings, server-replayed scores, tamper rejection, leaderboard, daily, progress', async () => {
  const { gameRegistry } = await import('../../src/game/registry.ts');
  const { completeParams } = await import('../../src/game/runtime/session.ts');
  const { cityStrategist, arcadePlanner, warsPassive } = await import('../unit/bots.ts');
  const dir = await mkdtemp(join(tmpdir(), 'mod-test-'));
  const s = await startServer({ STORAGE_DIR: dir });
  try {
    const games = await (await fetch(s.base + '/api/game-types')).json();
    assert.deepEqual(games.map((g: { id: string }) => g.id), ['city', 'arcade', 'wars']);
    assert.equal((await postJson(s.base, '/api/challenges', { spec: templates[1], mode: { mode: 'sandbox' }, play: { difficulty: 'impossible', options: {} } })).status, 400);
    assert.equal((await postJson(s.base, '/api/challenges', { spec: templates[1], mode: { mode: 'sandbox' }, play: { difficulty: 'normal', options: { course: 'moon' } } })).status, 400);

    const play = async (tpl: number, bot: (st: never) => { state: unknown; actions: unknown[] }, playSettings: { difficulty: string; options: Record<string, string> }) => {
      const c = await (await postJson(s.base, '/api/challenges', { spec: templates[tpl], mode: { mode: 'sandbox', scenario: 'normal' }, play: playSettings })).json();
      const def = gameRegistry[c.spec.game as 'city'];
      const init = def.init({ params: completeParams(def, c.params).params!, seed: c.seed, difficulty: c.play.difficulty, options: c.play.options });
      const run = bot(init as never);
      return { c, def, run, score: def.score(run.state).total };
    };
    const a = await play(1, arcadePlanner as never, { difficulty: 'normal', options: { course: 'sprint', assist: 'off' } });
    const ok = await postJson(s.base, `/api/challenges/${a.c.id}/scores`, { actions: a.run.actions, clientScore: a.score, playerName: 'Pilot' });
    assert.equal(ok.status, 201);
    const okBody = await ok.json();
    assert.equal(okBody.score, a.score);
    assert.equal(okBody.verified, true);
    assert.equal(okBody.rank, 1);
    const lie = await postJson(s.base, `/api/challenges/${a.c.id}/scores`, { actions: a.run.actions, clientScore: a.score + 1000 });
    assert.equal(lie.status, 409);
    assert.match((await lie.json()).error, /Replay mismatch/);
    const unfinished = await postJson(s.base, `/api/challenges/${a.c.id}/scores`, { actions: a.run.actions.slice(0, 1) });
    assert.match((await unfinished.json()).error, /not finished/);
    const forged = await postJson(s.base, `/api/challenges/${a.c.id}/scores`, { actions: [{ type: 'run', dir: 0, n: 100000 }] });
    assert.match((await forged.json()).error, /malformed/);

    const c = await play(0, cityStrategist as never, { difficulty: 'easy', options: {} });
    assert.equal((await postJson(s.base, `/api/challenges/${c.c.id}/scores`, { actions: c.run.actions, clientScore: c.score })).status, 201);
    const w = await play(2, warsPassive as never, { difficulty: 'normal', options: { faction: 'vaults' } });
    assert.equal((await postJson(s.base, `/api/challenges/${w.c.id}/scores`, { actions: w.run.actions, clientScore: w.score })).status, 201);
    // Same actions against a challenge with different settings do not verify to the same score.
    const other = await (await postJson(s.base, '/api/challenges', { spec: templates[2], mode: { mode: 'sandbox', scenario: 'storm' }, play: { difficulty: 'hard', options: { faction: 'vaults' } } })).json();
    const r2 = await postJson(s.base, `/api/challenges/${other.id}/scores`, { actions: w.run.actions, clientScore: w.score });
    assert.ok(r2.status === 409 || r2.status === 400);

    const board = await (await fetch(s.base + `/api/challenges/${a.c.id}/scores`)).json();
    assert.equal(board.length, 1);
    assert.equal(board[0].playerName, 'Pilot');
    assert.equal(board[0].actions, undefined, 'replay logs are not exposed on leaderboards');

    const d1 = await (await fetch(s.base + '/api/daily/arcade')).json();
    const d2 = await (await fetch(s.base + '/api/daily/arcade')).json();
    assert.equal(d1.id, d2.id);
    assert.equal(d1.mode.mode, 'sandbox');
    assert.equal(d1.day, new Date().toISOString().slice(0, 10));
    assert.equal((await fetch(s.base + '/api/daily/chess')).status, 404);
    const dw = await (await fetch(s.base + '/api/daily/wars')).json();
    assert.ok(['builders', 'yield', 'memes', 'vaults'].includes(dw.play.options.faction));
    assert.equal((await fetch(s.base + '/mod/daily/city')).status, 200);

    const reg = await postJson(s.base, '/api/auth/register', { email: 'player@example.com', password: 'a-long-password', displayName: 'Player' });
    const cookie = reg.headers.get('set-cookie')!.split(';')[0]!;
    await postJson(s.base, `/api/challenges/${a.c.id}/scores`, { actions: a.run.actions, clientScore: a.score }, { cookie });
    const prog = await (await fetch(s.base + '/api/progress', { headers: { cookie } })).json();
    assert.equal(prog.games.arcade.runs, 1);
    assert.equal(prog.games.arcade.best, a.score);
    assert.equal((await (await fetch(s.base + '/api/progress')).json()).games, null);
  } finally {
    await s.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

test('HTTP studio specs: v4 publish with rules graph and cover; invalid graphs/images rejected; rules-driven challenges verify', async () => {
  const { gameRegistry } = await import('../../src/game/registry.ts');
  const { completeParams } = await import('../../src/game/runtime/session.ts');
  const { compileSpecMod } = await import('../../src/spec/mod.ts');
  const { validateSpec } = await import('../../src/spec/schema.ts');
  const { cityStrategist } = await import('../unit/bots.ts');
  const dir = await mkdtemp(join(tmpdir(), 'mod-test-'));
  const s = await startServer({ STORAGE_DIR: dir });
  try {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const graph = { nodes: [
      { id: 'vol', type: 'market', params: { object: 'mo.solana.realized-vol-30d' }, position: { x: 0, y: 0 } },
      { id: 'hi', type: 'threshold', params: { above: 50 }, position: { x: 200, y: 0 } },
      { id: 'storm', type: 'environment', params: { target: 'stormIntensity', amount: 50 }, position: { x: 400, y: 0 } },
    ], edges: [{ id: 'e1', from: { node: 'vol', port: 'value' }, to: { node: 'hi', port: 'in' } }, { id: 'e2', from: { node: 'hi', port: 'above' }, to: { node: 'storm', port: 'when' } }] };
    const spec = { ...templates[0], title: 'Rules City', graph, scene: { objectiveMode: 'extend', targetPopulation: 150 }, appearance: { accent: '#ff8800', cover: png, tagline: 'Rules!' } };
    const pub = await postJson(s.base, '/api/publications', { spec });
    assert.equal(pub.status, 201);
    const p = await pub.json();
    assert.equal(p.spec.schemaVersion, 4);
    assert.equal(p.spec.graph.nodes.length, 3);
    assert.equal(p.spec.appearance.cover, png);
    const bad = await (await postJson(s.base, '/api/publications', { spec: { ...spec, graph: { ...graph, edges: [...graph.edges, { id: 'e3', from: { node: 'storm', port: 'x' }, to: { node: 'vol', port: 'y' } }] } } })).json();
    assert.equal(bad.code, 'VALIDATION_FAILED');
    assert.ok(bad.details.some((d: { path: string }) => d.path.startsWith('graph')));
    const svg = await (await postJson(s.base, '/api/publications', { spec: { ...spec, appearance: { cover: 'data:image/svg+xml;base64,PHN2Zz4=' } } })).json();
    assert.match(svg.details[0].message, /PNG, JPEG or WebP/);
    const evalNode = await (await postJson(s.base, '/api/publications', { spec: { ...spec, graph: { nodes: [{ id: 'x', type: 'script', params: { code: 'process.exit()' }, position: { x: 0, y: 0 } }], edges: [] } } })).json();
    assert.match(JSON.stringify(evalNode.details), /Unknown node type/);

    const r = await (await postJson(s.base, '/api/market/resolve', { spec: p.spec, mode: { mode: 'sandbox', scenario: 'storm' } })).json();
    assert.equal(typeof r.params['m:mo.solana.realized-vol-30d'], 'number');
    const c = await (await postJson(s.base, '/api/challenges', { spec: p.spec, mode: { mode: 'sandbox', scenario: 'storm' }, play: { difficulty: 'easy', options: {} } })).json();
    const def = gameRegistry.city;
    const mod = compileSpecMod(validateSpec(c.spec));
    const run = cityStrategist(def.init({ params: completeParams(def, c.params).params!, seed: c.seed, difficulty: 'easy', options: {}, ...(mod ? { mod } : {}) }) as never);
    const score = def.score(run.state).total;
    const ok = await postJson(s.base, `/api/challenges/${c.id}/scores`, { actions: run.actions, clientScore: score });
    assert.equal(ok.status, 201, JSON.stringify(await ok.clone().json()));
    // The same inputs replayed without the creator's rules give a different result, so rules are part of verification.
    const noRules = cityStrategist(def.init({ params: completeParams(def, c.params).params!, seed: c.seed, difficulty: 'easy', options: {} }) as never);
    assert.notDeepEqual((noRules.state as { stats: unknown }).stats, (run.state as { stats: unknown }).stats);
  } finally {
    await s.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
