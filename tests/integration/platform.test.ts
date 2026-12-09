// Distribution platform, end to end over HTTP with several independent accounts.
// Requires PostgreSQL: TEST_DATABASE_URL=postgres://.../mod_test npm test (schema is reset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../../src/persistence/postgres.ts';
import { templates } from '../../src/spec/templates.ts';
import { startServer, type TestServer } from './helpers.ts';

const url = process.env.TEST_DATABASE_URL;
const opts = { skip: url ? false : 'TEST_DATABASE_URL not set' };

/** A user agent with its own cookie jar (session or guest cookie). */
function agent(base: string) {
  let cookie = '';
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0]!.includes('=;') ? '' : set.split(';')[0]!;
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  };
  return {
    get: (p: string) => call('GET', p),
    post: (p: string, b: unknown = {}) => call('POST', p, b),
    async register(name: string, email = `${name.toLowerCase()}@example.com`) {
      const r = await call('POST', '/api/auth/register', { email, password: 'a-long-password', displayName: name });
      assert.equal(r.status, 201, JSON.stringify(r.data));
      const me = await call('GET', '/api/auth/me');
      return { id: r.data.user.id as string, handle: me.data.handle as string };
    },
    login: (email: string) => call('POST', '/api/auth/login', { email, password: 'a-long-password' }),
  };
}

const citySpec = (title: string) => ({ ...templates[0], title });
const arcadeSpec = (title: string) => ({ ...templates[1], title });

test('platform: multi-account create → publish → play → feedback → improve → grow loop, with authorization and moderation', opts, async () => {
  const pool = createPool(url!);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.end();
  let s: TestServer | undefined;
  try {
    s = await startServer({ DATABASE_URL: url!, PAYMENTS_MODE: 'test', ADMIN_EMAILS: 'root@example.com' });
    const guest = agent(s.base), alice = agent(s.base), bob = agent(s.base), carol = agent(s.base), mod = agent(s.base), root = agent(s.base);

    // Guests can browse and play but not create.
    assert.equal((await guest.get('/api/discover')).status, 200);
    assert.equal((await guest.post('/api/games', { spec: citySpec('Nope') })).status, 401);
    const A = await alice.register('Alice'), B = await bob.register('Bob'), C = await carol.register('Carol'), M = await mod.register('Morgan');
    await root.register('Root', 'root@example.com');
    assert.equal((await root.get('/api/auth/me')).data.role, 'admin', 'bootstrap admin from ADMIN_EMAILS');

    // ---- Create & publish (ownership, visibility, private preview) ----
    const city = (await alice.post('/api/games', { spec: { ...citySpec('Alice Harbour'), author: 'Impostor' }, visibility: 'public', tags: ['storms', 'economy'], notes: 'First release' })).data;
    assert.equal(city.owner.handle, A.handle);
    assert.match(city.slug, /^alice-harbour-[0-9a-f]{6}$/);
    const arcade = (await alice.post('/api/games', { spec: arcadeSpec('Alice Runner'), visibility: 'public', category: 'arcade' })).data;
    const secret = (await alice.post('/api/games', { spec: citySpec('Secret Isle'), visibility: 'private' })).data;
    assert.ok(secret.previewToken);
    assert.equal((await bob.get(`/api/games/${secret.slug}`)).status, 404, 'private games are hidden');
    assert.equal((await bob.get(`/api/games/${secret.slug}?preview=${secret.previewToken}`)).status, 200, 'preview link works');
    assert.equal((await bob.get(`/api/publications/${secret.currentVersion}`)).status, 404, 'private versions are not fetchable');
    assert.equal((await guest.get(`/api/publications/${city.currentVersion}`)).status, 200);
    assert.equal((await bob.post(`/api/games/${city.id}/versions`, { spec: citySpec('Hijack') })).status, 403, 'only owners release versions');
    assert.equal((await bob.post(`/api/games/${city.id}/settings`, { visibility: 'private' })).status, 403);
    assert.equal((await alice.post(`/api/games/${city.id}/versions`, { spec: arcadeSpec('Switch') })).status, 400, 'archetype is fixed per game');

    // ---- Play (members and guests), feedback ----
    const play = async (who: ReturnType<typeof agent>, versionId: string, outcome = 'lost', score = 400) => {
      const st = await who.post('/api/plays', { versionId });
      assert.equal(st.status, 201, JSON.stringify(st.data));
      const fin = await who.post(`/api/plays/${st.data.playId}/finish`, { outcome, score, durationMs: 999_999_999 });
      assert.equal(fin.status, 200);
      return st.data.playId as string;
    };
    assert.equal((await bob.post(`/api/games/${city.id}/rating`, { stars: 4 })).status, 403, 'must play before rating');
    const bobPlay = await play(bob, city.currentVersion, 'won', 900);
    assert.equal((await bob.post(`/api/plays/${bobPlay}/finish`, { outcome: 'won', score: 1, durationMs: 1 })).status, 409, 'a play is recorded once');
    assert.equal((await carol.post(`/api/plays/${bobPlay}/finish`, { outcome: 'won', score: 1, durationMs: 1 })).status, 404, 'cannot finish someone else’s play');
    await play(carol, city.currentVersion);
    await play(guest, city.currentVersion);
    await play(bob, arcade.currentVersion);
    assert.equal((await bob.post(`/api/games/${city.id}/rating`, { stars: 4 })).status, 200);
    assert.equal((await carol.post(`/api/games/${city.id}/rating`, { stars: 5 })).status, 200);
    assert.equal((await alice.post(`/api/games/${city.id}/rating`, { stars: 5 })).status, 403, 'no self-rating');
    const comment = (await bob.post(`/api/games/${city.id}/comments`, { text: 'Storm balance is brutal <b>but</b> fun' })).data;
    assert.equal((await bob.post(`/api/games/${city.id}/favourite`, { on: true })).status, 200);
    assert.equal((await bob.post(`/api/users/${A.handle}/follow`, { on: true })).status, 200);
    assert.equal((await alice.post(`/api/users/${A.handle}/follow`, { on: true })).status, 400, 'cannot follow yourself');

    // ---- Real statistics on the details page ----
    const det = (await bob.get(`/api/games/${city.slug}`)).data;
    assert.equal(det.stats.sessionsStarted, 3);
    assert.equal(det.stats.sessionsFinished, 3);
    assert.equal(det.stats.uniquePlayers, 3);
    assert.equal(det.stats.memberPlayers, 2);
    assert.equal(det.stats.wins, 1);
    assert.equal(det.stats.rating, 4.5);
    assert.equal(det.stats.ratings, 2);
    assert.equal(det.stats.favourites, 1);
    assert.ok(det.stats.avgDurationSec < 60, 'durations are capped at wall-clock time since start');
    assert.equal(det.comments[0].body, 'Storm balance is brutal <b>but</b> fun');
    assert.deepEqual(det.me, { rating: 4, favourite: true, followsCreator: true, isOwner: false, canModerate: false, entitled: true });
    assert.ok(det.integrations.length >= 2 && det.instructions.length >= 3);
    assert.equal(det.author ?? det.spec.author, 'Alice', 'author is the account name, not self-declared');

    // ---- Discovery, search, recommendations ----
    const disc = (await bob.get('/api/discover')).data;
    assert.ok(disc.trending.some((g: { id: string }) => g.id === city.id));
    assert.ok(disc.recent.every((g: { visibility: string }) => g.visibility === 'public'));
    assert.ok(!disc.recent.some((g: { id: string }) => g.id === secret.id));
    assert.ok(disc.categories.some((c: { category: string }) => c.category === 'economy'));
    const third = (await alice.post('/api/games', { spec: citySpec('Alice Delta'), visibility: 'public' })).data;
    const rec = (await bob.get('/api/discover')).data;
    assert.ok(rec.recommended.some((g: { id: string }) => g.id === third.id), 'followed creator / played category');
    assert.ok(!rec.recommended.some((g: { id: string }) => g.id === city.id), 'excludes games already played');
    assert.deepEqual((await guest.get('/api/discover')).data.recommended, []);
    assert.ok((await guest.get('/api/games?q=harbour')).data.results.some((g: { id: string }) => g.id === city.id));
    assert.ok((await guest.get('/api/games?q=storms')).data.results.some((g: { id: string }) => g.id === city.id), 'tags are searchable');
    assert.ok((await guest.get('/api/games?category=arcade')).data.results.every((g: { category: string }) => g.category === 'arcade'));
    assert.equal((await guest.get('/api/games?sort=bogus')).status, 400);

    // ---- Improve: new version; creator sees feedback in the dashboard ----
    const v2 = (await alice.post(`/api/games/${city.id}/versions`, { spec: citySpec('Alice Harbour'), notes: 'Gentler storms after feedback' })).data;
    assert.notEqual(v2.currentVersion, city.currentVersion);
    const pubV2 = (await guest.get(`/api/publications/${v2.currentVersion}`)).data;
    assert.equal(pubV2.parent, city.currentVersion, 'versions chain to their predecessor');
    const versions = (await guest.get(`/api/games/${city.slug}`)).data.versions;
    assert.deepEqual(versions.map((v: { notes: string }) => v.notes), ['Gentler storms after feedback', 'First release']);
    const dash = (await alice.get('/api/dashboard')).data;
    const dc = dash.games.find((g: { id: string }) => g.id === city.id);
    assert.equal(dc.analytics.sessionsStarted, 3);
    assert.equal(dc.analytics.completionRate, 100);
    assert.equal(dc.analytics.uniquePlayers, 3);
    assert.equal(dc.analytics.versions, 2);
    assert.equal(dc.analytics.comments, 1);
    assert.equal(dc.analytics.daily.reduce((a: number, d: { plays: number }) => a + d.plays, 0), 3);
    assert.equal(dash.followers, 1);
    assert.ok(dash.games.some((g: { id: string }) => g.id === secret.id), 'private games appear in the owner dashboard');
    assert.equal((await bob.get('/api/dashboard')).data.games.length, 0, 'dashboards are per creator');

    // ---- Drafts on the server ----
    assert.equal((await alice.post('/api/drafts/pabc123', { title: 'WIP', spec: { title: 'WIP', game: 'city' } })).status, 200);
    assert.equal((await alice.get('/api/drafts')).data[0].title, 'WIP');
    assert.equal((await bob.get('/api/drafts')).data.length, 0);

    // ---- Remix attribution & profiles ----
    const remix = (await carol.post('/api/games', { spec: citySpec('Carol Harbour Remix'), visibility: 'public', remixOf: v2.currentVersion })).data;
    assert.equal(remix.remixOf, city.id);
    const remixPage = (await guest.get(`/api/games/${remix.slug}`)).data;
    assert.deepEqual(remixPage.remixSource, { slug: city.slug, title: 'Alice Harbour', owner: { handle: A.handle, displayName: 'Alice' } }, 'remix page credits the source game and creator');
    assert.equal((await guest.get(`/api/publications/${remix.currentVersion}`)).data.parent, v2.currentVersion);
    const ap = (await guest.get(`/api/users/${A.handle}`)).data;
    assert.equal(ap.remixedBy, 1);
    assert.equal(ap.stats.followers, 1);
    assert.equal(ap.games.length, 3);
    assert.equal((await guest.get(`/api/users/${C.handle}`)).data.remixes.length, 1);
    const coll = (await alice.post('/api/collections', { title: 'Storm series' })).data;
    await alice.post(`/api/collections/${coll.id}/items`, { gameId: city.id });
    assert.equal((await bob.post(`/api/collections/${coll.id}/items`, { gameId: arcade.id })).status, 403, 'collections are owner-only');
    assert.equal((await guest.get(`/api/users/${A.handle}`)).data.portfolio[0].games.length, 1);
    const bp = (await bob.get('/api/me/profile')).data;
    assert.equal(bp.recent.length, 2);
    assert.equal(bp.favourites[0].id, city.id);
    assert.equal(bp.following[0].handle, A.handle);
    const ach = Object.fromEntries(bp.achievements.map((a: { id: string; earned: boolean }) => [a.id, a.earned]));
    assert.equal(ach['first-play'], true); assert.equal(ach['first-win'], true); assert.equal(ach.voice, true); assert.equal(ach.critic, false);
    assert.equal((await guest.get('/api/me/profile')).status, 401);

    // ---- Moderation (reports, roles, hide/unhide, audit) ----
    assert.equal((await mod.get('/api/admin/queue')).status, 403);
    assert.equal((await alice.post(`/api/admin/users/${M.handle}/role`, { role: 'moderator' })).status, 403, 'only admins grant roles');
    assert.equal((await root.post(`/api/admin/users/${M.handle}/role`, { role: 'moderator' })).status, 200);
    const rep = (await carol.post('/api/reports', { targetType: 'comment', targetId: comment.id, reason: 'abuse', details: 'Uses markup' })).data;
    assert.equal((await carol.post('/api/reports', { targetType: 'comment', targetId: comment.id, reason: 'abuse' })).status, 409, 'no duplicate reports');
    assert.equal((await guest.post('/api/reports', { targetType: 'comment', targetId: comment.id, reason: 'abuse' })).status, 401);
    const queue = (await mod.get('/api/admin/queue')).data;
    assert.equal(queue.reports[0].id, rep.id);
    assert.equal((await mod.post(`/api/admin/reports/${rep.id}/resolve`, { action: 'hide_game' })).status, 400, 'action must match target');
    assert.equal((await mod.post(`/api/admin/reports/${rep.id}/resolve`, { action: 'hide_comment', note: 'markup' })).status, 200);
    assert.equal((await guest.get(`/api/games/${city.slug}`)).data.comments.length, 0, 'hidden comments leave public view');
    assert.equal((await bob.get(`/api/games/${city.slug}`)).data.comments[0].hidden, true, 'authors still see their hidden comment');
    const gr = (await carol.post('/api/reports', { targetType: 'game', targetId: arcade.id, reason: 'spam' })).data;
    await mod.post(`/api/admin/reports/${gr.id}/resolve`, { action: 'hide_game' });
    assert.equal((await guest.get(`/api/games/${arcade.slug}`)).status, 404);
    assert.ok(!(await guest.get('/api/discover')).data.recent.some((g: { id: string }) => g.id === arcade.id));
    assert.match((await alice.get(`/api/games/${arcade.slug}`)).data.moderationNotice, /Hidden by moderators/);
    assert.equal((await mod.post(`/api/admin/games/${arcade.id}/moderation`, { state: 'ok' })).status, 200);
    assert.equal((await guest.get(`/api/games/${arcade.slug}`)).status, 200);
    assert.equal((await mod.post(`/api/admin/games/${city.id}/curate`, { featured: true })).status, 403, 'curation is admin-only');
    await root.post(`/api/admin/games/${city.id}/curate`, { featured: true, editorPick: true });
    const fd = (await guest.get('/api/discover')).data;
    assert.equal(fd.featured[0].id, city.id); assert.equal(fd.editorPicks[0].id, city.id);
    const log = (await root.get('/api/admin/queue')).data.log.map((l: { action: string }) => l.action);
    for (const a of ['user.role', 'report.hide_comment', 'game.hide', 'game.unhide', 'game.curate']) assert.ok(log.includes(a), a);

    // ---- Suspension ----
    assert.equal((await mod.post(`/api/admin/users/${A.id}/status`, { status: 'suspended' })).status, 200);
    assert.equal((await alice.get('/api/auth/me')).data.user, null, 'suspended sessions end immediately');
    assert.equal((await alice.login('alice@example.com')).status, 403);
    assert.equal((await mod.post(`/api/admin/users/${(await root.get('/api/auth/me')).data.user.id}/status`, { status: 'suspended' })).status, 403, 'moderators cannot suspend admins');
    await root.post(`/api/admin/users/${A.id}/status`, { status: 'active' });
    assert.equal((await alice.login('alice@example.com')).status, 200);

    // ---- Marketplace in TEST mode: splits, entitlements, paid access ----
    const tmpl = (await alice.post('/api/shop/products', { kind: 'premium_template', title: 'Harbour kit', priceCents: 999, gameId: arcade.id })).data;
    assert.deepEqual(tmpl.split, { creatorCents: 849, platformCents: 150 });
    assert.equal((await bob.post('/api/shop/products', { kind: 'paid_game', title: 'Not mine', priceCents: 500, gameId: city.id })).status, 403);
    assert.equal((await carol.get(`/api/publications/${arcade.currentVersion}`)).status, 403, 'premium content requires an entitlement');
    const order = (await carol.post(`/api/shop/products/${tmpl.id}/purchase`)).data;
    assert.deepEqual([order.mode, order.creatorCents, order.platformCents], ['test', 849, 150]);
    assert.match(order.note, /TEST MODE/);
    assert.equal((await carol.get(`/api/publications/${arcade.currentVersion}`)).status, 200);
    assert.equal((await carol.post(`/api/shop/products/${tmpl.id}/purchase`)).status, 409);
    assert.equal((await alice.post(`/api/shop/products/${tmpl.id}/purchase`)).status, 400, 'no self-purchase');
    const cosmetic = (await alice.post('/api/shop/products', { kind: 'cosmetic', title: 'Neon theme', priceCents: 199 })).data;
    assert.deepEqual(cosmetic.split, { creatorCents: 169, platformCents: 30 });
    await bob.post(`/api/shop/products/${cosmetic.id}/purchase`);
    const tip = (await bob.post(`/api/users/${A.handle}/tip`, { amountCents: 500 })).data;
    assert.deepEqual([tip.creatorCents, tip.platformCents], [475, 25]);
    const earn = (await alice.get('/api/dashboard')).data.earnings;
    assert.equal(earn.mode, 'test');
    const byKind = Object.fromEntries(earn.byKind.map((e: { kind: string; creator: number }) => [e.kind, e.creator]));
    assert.deepEqual(byKind, { premium_template: 849, cosmetic: 169, tip: 475 });
    assert.equal((await bob.get('/api/me/profile')).data.cosmetics[0].title, 'Neon theme');

    // ---- Rate limits ----
    let limited = 0;
    for (let i = 0; i < 12; i++) if ((await carol.post(`/api/games/${city.id}/comments`, { text: `c${i}` })).status === 429) limited++;
    assert.ok(limited >= 2, 'comments are rate limited');

    // ---- Account deletion ----
    assert.equal((await bob.post('/api/me/delete', { password: 'wrong-password', confirm: 'DELETE' })).status, 401);
    assert.equal((await bob.post('/api/me/delete', { password: 'a-long-password', confirm: 'DELETE' })).status, 200);
    assert.equal((await bob.get('/api/auth/me')).data.user, null);
    assert.equal((await bob.login('bob@example.com')).status, 401);
    const after = (await guest.get(`/api/games/${city.slug}`)).data;
    assert.equal(after.stats.ratings, 1, 'deleted user’s rating removed');
    assert.equal(after.stats.favourites, 0);
    assert.equal(after.stats.sessionsStarted, 3, 'anonymised play history keeps aggregate counts honest');
    assert.equal((await guest.get(`/api/users/${A.handle}`)).data.stats.followers, 0);
    assert.equal((await guest.get(`/api/users/${B.handle}`)).status, 404);
  } finally {
    await s?.stop();
  }
});

test('platform: payments disabled by default; file-store servers report community as unavailable', opts, async () => {
  let s = await startServer({ DATABASE_URL: url! });
  try {
    const a = agent(s.base);
    await a.register('Dee');
    const g = (await a.post('/api/games', { spec: citySpec('Dee City'), visibility: 'public' })).data;
    const r = await a.post('/api/shop/products', { kind: 'paid_game', title: 'x', priceCents: 500, gameId: g.id });
    assert.equal(r.status, 403);
    assert.match(r.data.error, /disabled/);
    assert.equal((await a.get('/api/shop/products')).data.paymentsMode, 'disabled');
    assert.equal((await a.get('/api/config')).data.community, true);
  } finally { await s.stop(); }
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const dir = await mkdtemp(`${tmpdir()}/mod-file-`);
  s = await startServer({ STORAGE_DIR: dir });
  try {
    const r = await fetch(s.base + '/api/discover');
    assert.equal(r.status, 503);
    assert.match((await r.json()).error, /require PostgreSQL/);
    assert.equal((await (await fetch(s.base + '/api/config')).json()).community, false);
  } finally { await s.stop(); await rm(dir, { recursive: true, force: true }); }
});
