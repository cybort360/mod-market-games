// Optional Solana layer, end to end over HTTP against PostgreSQL and a local MOCK Solana RPC
// (tests/support/solana-rpc-mock.ts: decodes real wire transactions and verifies ed25519 signatures,
// but has no consensus or balances). Wallet keys are throwaway WebCrypto keys held by the test.
// Requires TEST_DATABASE_URL (schema is reset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createPool } from '../../src/persistence/postgres.ts';
import { templates } from '../../src/spec/templates.ts';
import { canonical } from '../../src/market/captures.ts';
import { decodeBase58, verifyWalletSignature } from '../../src/solana/siws.ts';
import { gameRegistry } from '../../src/game/registry.ts';
import { completeParams } from '../../src/game/runtime/session.ts';
import { warsPassive } from '../unit/bots.ts';
import { startServer, type TestServer } from './helpers.ts';
import { startMockRpc } from '../support/solana-rpc-mock.ts';
import { testWallet, type TestWallet } from '../support/test-wallet.ts';

const url = process.env.TEST_DATABASE_URL;
const opts = { skip: url ? false : 'TEST_DATABASE_URL not set' };
const TREASURY = 'GokivDYuQXPZCWRkwMhdH2h91KpDQXBEmpgBgs55bnpH';
const MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const POOL = '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2';
const AMM_PROGRAM = '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8';

function agent(base: string) {
  let cookie = '';
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0]!.includes('=;') ? '' : set.split(';')[0]!;
    return { status: res.status, data: await res.json().catch(() => null) as any };
  };
  return {
    get: (p: string) => call('GET', p), post: (p: string, b: unknown = {}) => call('POST', p, b),
    async register(name: string) { const r = await call('POST', '/api/auth/register', { email: `${name.toLowerCase()}@example.com`, password: 'a-long-password', displayName: name }); assert.equal(r.status, 201); return (await call('GET', '/api/auth/me')).data.handle as string; },
    async link(w: TestWallet) {
      const c = await call('POST', '/api/wallet/challenge', { purpose: 'link', address: w.address });
      assert.equal(c.status, 201, JSON.stringify(c.data));
      return call('POST', '/api/wallet/link', { nonce: c.data.nonce, address: w.address, signature: await w.signText(c.data.message) });
    },
  };
}

test('solana: wallet identity, verified chain links, provenance, attestations and devnet payments — with every failure mode', opts, async () => {
  const pool = createPool(url!);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  const rpc = await startMockRpc();
  const send = async (cluster: 'devnet' | 'mainnet', wire: Uint8Array) => {
    const r = await (await fetch(cluster === 'devnet' ? rpc.devnet : rpc.mainnet, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'sendTransaction', params: [Buffer.from(wire).toString('base64'), { encoding: 'base64' }] }) })).json() as { result?: string; error?: { message: string } };
    if (!r.result) throw new Error(r.error?.message);
    return r.result;
  };
  const control = (cluster: 'devnet' | 'mainnet', body: unknown) => fetch(`${cluster === 'devnet' ? rpc.devnet : rpc.mainnet}/__control`, { method: 'POST', body: JSON.stringify(body) });
  let s: TestServer | undefined;
  try {
    const attestorPem = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
    s = await startServer({ DATABASE_URL: url!, PAYMENTS_MODE: 'devnet', MOD_TREASURY_DEVNET: TREASURY, SOLANA_DEVNET_RPC_URL: rpc.devnet, SOLANA_MAINNET_READ_RPC_URL: rpc.mainnet, ATTESTOR_PRIVATE_KEY: attestorPem });
    const alice = agent(s.base), bob = agent(s.base), eve = agent(s.base), guest = agent(s.base);
    const A = await alice.register('Alice'); await bob.register('Bob'); await eve.register('Eve');
    const wA = await testWallet(), wB = await testWallet(), wE = await testWallet(), stranger = await testWallet();

    const status = (await guest.get('/api/solana/status')).data;
    assert.equal(status.paymentNetwork, 'devnet');
    assert.match(status.mainnetPayments, /disabled/);

    // ---- Wallet identity: expiring, single-use, account-bound challenges -------------------------
    assert.equal((await guest.post('/api/wallet/challenge', { purpose: 'link', address: wA.address })).status, 401, 'linking requires an account');
    assert.equal((await alice.post('/api/wallet/challenge', { purpose: 'link', address: 'not-a-wallet' })).status, 400);
    const c1 = (await alice.post('/api/wallet/challenge', { purpose: 'link', address: wA.address })).data;
    assert.match(c1.message, /wants you to sign in with your Solana account:/);
    assert.match(c1.message, /does not authorize any transaction/);
    assert.match(c1.message, new RegExp(`Nonce: ${c1.nonce}`));
    const bad = await alice.post('/api/wallet/link', { nonce: c1.nonce, address: wA.address, signature: await wA.signText(c1.message.replace('Link', 'Lnk')) });
    assert.equal(bad.status, 401); assert.match(bad.data.error, /Invalid wallet signature/);
    const wrongKey = await alice.post('/api/wallet/link', { nonce: c1.nonce, address: wA.address, signature: await stranger.signText(c1.message) });
    assert.equal(wrongKey.status, 401, 'signature from a different key');
    assert.equal((await alice.post('/api/wallet/link', { nonce: c1.nonce, address: stranger.address, signature: await stranger.signText(c1.message) })).status, 401, 'challenge bound to the requested address');
    const sigA = await wA.signText(c1.message);
    assert.equal((await eve.post('/api/wallet/link', { nonce: c1.nonce, address: wA.address, signature: sigA })).data.error, 'Challenge was issued to a different account');
    const ok = await alice.post('/api/wallet/link', { nonce: c1.nonce, address: wA.address, signature: sigA });
    assert.equal(ok.status, 200); assert.equal(ok.data.address, wA.address);
    const replay = await alice.post('/api/wallet/link', { nonce: c1.nonce, address: wA.address, signature: sigA });
    assert.equal(replay.status, 401); assert.match(replay.data.error, /replay rejected/);
    const c2 = (await alice.post('/api/wallet/challenge', { purpose: 'link', address: wA.address })).data;
    await pool.query("UPDATE wallet_challenges SET expires_at = now() - interval '1 second' WHERE nonce = $1", [c2.nonce]);
    const expired = await alice.post('/api/wallet/link', { nonce: c2.nonce, address: wA.address, signature: await wA.signText(c2.message) });
    assert.equal(expired.status, 401); assert.match(expired.data.error, /expired/);
    // A wallet can belong to one account only.
    const c3 = (await eve.post('/api/wallet/challenge', { purpose: 'link', address: wA.address })).data;
    assert.equal((await eve.post('/api/wallet/link', { nonce: c3.nonce, address: wA.address, signature: await wA.signText(c3.message) })).status, 409);
    assert.equal((await bob.link(wB)).status, 200);
    assert.equal((await eve.link(wE)).status, 200);
    assert.equal((await alice.get('/api/wallet/me')).data.wallet.address, wA.address);
    assert.equal((await guest.get(`/api/users/${A}/wallet`)).data.wallet.address, wA.address, 'public creator identity');
    const { rows: [stored] } = await pool.query('SELECT * FROM user_wallets WHERE address = $1', [wA.address]);
    assert.deepEqual(Object.keys(stored).sort(), ['address', 'last_login_at', 'linked_at', 'user_id'], 'no key material stored');

    // ---- Wallet sign-in --------------------------------------------------------------------------
    const lc = (await guest.post('/api/wallet/challenge', { purpose: 'login', address: wA.address })).data;
    assert.equal((await guest.post('/api/wallet/link', { nonce: lc.nonce, address: wA.address, signature: await wA.signText(lc.message) })).status, 401, 'login challenge cannot link');
    const lc2 = (await guest.post('/api/wallet/challenge', { purpose: 'login', address: wA.address })).data;
    assert.equal((await guest.post('/api/wallet/login', { nonce: lc2.nonce, address: wA.address, signature: await stranger.signText(lc2.message) })).status, 401);
    assert.equal((await guest.post('/api/wallet/login', { nonce: lc2.nonce, address: wA.address, signature: await wA.signText(lc2.message) })).status, 200);
    assert.equal((await guest.get('/api/auth/me')).data.handle, A, 'wallet login created a session for the linked account');
    const sc = (await agent(s.base).post('/api/wallet/challenge', { purpose: 'login', address: stranger.address })).data;
    const anon = agent(s.base);
    assert.match((await anon.post('/api/wallet/login', { nonce: sc.nonce, address: stranger.address, signature: await stranger.signText(sc.message) })).data.error, /No MOD account is linked/);
    assert.equal((await anon.get('/api/auth/me')).data.user, null, 'guest gameplay identity unaffected');

    // ---- Verified chain links (read-only mainnet lookups) -----------------------------------------
    const game = (await alice.post('/api/games', { spec: { ...templates[1], title: 'Chain Runner' }, visibility: 'public' })).data;
    await control('mainnet', { account: { address: MINT, owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', data: { program: 'spl-token', parsed: { type: 'mint', info: { decimals: 6, supply: '1000', isInitialized: true } }, space: 82 } } });
    await control('mainnet', { account: { address: POOL, owner: AMM_PROGRAM, data: ['AAAA', 'base64'] } });
    await control('mainnet', { account: { address: AMM_PROGRAM, owner: 'BPFLoaderUpgradeab1e11111111111111111111111', executable: true } });
    assert.equal((await eve.post(`/api/games/${game.id}/chain-links`, { kind: 'token', address: MINT })).status, 403, 'owner only');
    const tok = await alice.post(`/api/games/${game.id}/chain-links`, { kind: 'token', address: MINT });
    assert.equal(tok.status, 201, JSON.stringify(tok.data)); assert.equal(tok.data.details.decimals, 6);
    assert.equal((await alice.post(`/api/games/${game.id}/chain-links`, { kind: 'pool', address: POOL })).data.ownerProgram, AMM_PROGRAM);
    assert.match((await alice.post(`/api/games/${game.id}/chain-links`, { kind: 'token', address: POOL })).data.error, /not an SPL Token/);
    assert.match((await alice.post(`/api/games/${game.id}/chain-links`, { kind: 'pool', address: AMM_PROGRAM })).data.error, /is a program/);
    assert.match((await alice.post(`/api/games/${game.id}/chain-links`, { kind: 'pool', address: stranger.address })).data.error, /No account exists/);
    assert.equal((await guest.get(`/api/games/${game.id}/onchain`)).data.links.length, 2);

    // ---- Publication provenance (memo signed by the creator's linked wallet) ----------------------
    const versionId = game.currentVersion as string;
    assert.equal((await eve.post(`/api/versions/${versionId}/provenance`)).status, 403);
    const pr = (await alice.post(`/api/versions/${versionId}/provenance`)).data;
    assert.match(pr.memo, new RegExp(`^mod:v1:pub:${versionId}:[0-9a-f]{64}$`));
    assert.equal(pr.platformFee, 0);
    const bh = (await guest.get('/api/solana/blockhash')).data;
    const forged = await send('devnet', await wE.signedTx({ transfers: [], memo: pr.memo, memoProgram: pr.memoProgram, ...bh }));
    assert.match((await alice.post(`/api/versions/${versionId}/provenance/confirm`, { signature: forged })).data.error, /not signed by your linked wallet/);
    const provSig = await send('devnet', await wA.signedTx({ transfers: [], memo: pr.memo, memoProgram: pr.memoProgram, ...bh }));
    assert.equal((await alice.post(`/api/versions/${versionId}/provenance/confirm`, { signature: provSig })).data.recorded, true);
    assert.equal((await alice.post(`/api/versions/${versionId}/provenance/confirm`, { signature: provSig })).data.idempotent, true);
    assert.equal((await alice.post(`/api/versions/${versionId}/provenance/confirm`, { signature: forged })).status, 409);
    const prov = (await guest.get(`/api/games/${game.id}/onchain`)).data.provenance;
    assert.equal(prov[0].signer, wA.address); assert.equal(prov[0].specHash, pr.specHash);

    // ---- Devnet payments ---------------------------------------------------------------------------
    assert.equal((await bob.post(`/api/users/${A}/tip`, { amountCents: 500 })).status, 403, 'simulated tips are off in devnet mode');
    const tip = (await bob.post('/api/payments/intents', { kind: 'tip', creator: A, amountCents: 500 })).data;
    assert.equal(tip.network, 'devnet'); assert.equal(tip.payer, wB.address); assert.equal(tip.platformFeePercent, 5);
    assert.deepEqual(tip.recipients, [{ role: 'creator', address: wA.address, lamports: '4750000' }, { role: 'mod-fee', address: TREASURY, lamports: '250000' }]);
    assert.match(tip.disclosure, /no monetary value/);
    // Fresh blockhash per transaction (ed25519 is deterministic: identical messages give identical signatures).
    const fresh = async () => (await guest.get('/api/solana/blockhash')).data as { blockhash: string; lastValidBlockHeight: string };
    const plan = async (i: typeof tip, over: Partial<{ transfers: unknown[] }> = {}) => ({ transfers: i.recipients, memo: i.memo, memoProgram: i.memoProgram, ...(await fresh()), ...over });
    assert.equal((await eve.post(`/api/payments/intents/${tip.id}/confirm`, { signature: provSig })).status, 404, 'only the payer can confirm');
    // Wrong network: sent to mainnet, so devnet cannot find it → still pending.
    const mainnetSig = await send('mainnet', await wB.signedTx(await plan(tip)));
    const pend = await bob.post(`/api/payments/intents/${tip.id}/confirm`, { signature: mainnetSig });
    assert.equal(pend.status, 202); assert.equal(pend.data.status, 'pending');
    const short = await send('devnet', await wB.signedTx(await plan(tip, { transfers: [{ address: wA.address, lamports: '4000000' }, tip.recipients[1]] })));
    assert.match((await bob.post(`/api/payments/intents/${tip.id}/confirm`, { signature: short })).data.error, /Expected 4750000 lamports/);
    const byEve = await send('devnet', await wE.signedTx(await plan(tip)));
    assert.match((await bob.post(`/api/payments/intents/${tip.id}/confirm`, { signature: byEve })).data.error, /Fee payer is not the wallet linked/);
    await control('devnet', { failNext: true });
    const failed = await send('devnet', await wB.signedTx(await plan(tip)));
    assert.match((await bob.post(`/api/payments/intents/${tip.id}/confirm`, { signature: failed })).data.error, /failed on-chain/);
    const paid = await send('devnet', await wB.signedTx(await plan(tip)));
    // Duplicate confirmations (including concurrent ones) settle exactly once.
    const confirms = await Promise.all(Array.from({ length: 5 }, () => bob.post(`/api/payments/intents/${tip.id}/confirm`, { signature: paid })));
    assert.ok(confirms.every((r) => r.status === 200 && r.data.status === 'confirmed'), JSON.stringify(confirms.map((r) => r.data)));
    assert.equal(new Set(confirms.map((r) => r.data.orderId)).size, 1);
    assert.equal(confirms.filter((r) => r.data.idempotent === false).length, 1);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM orders WHERE signature = $1', [paid])).rows[0].n, 1);
    assert.equal((await bob.post(`/api/payments/intents/${tip.id}/confirm`, { signature: short })).status, 409, 'settled intent cannot be re-settled');
    const tip2 = (await bob.post('/api/payments/intents', { kind: 'tip', creator: A, amountCents: 500 })).data;
    assert.match((await bob.post(`/api/payments/intents/${tip2.id}/confirm`, { signature: paid })).data.error, /already settled another payment/);
    assert.equal((await bob.post(`/api/payments/intents/${tip2.id}/cancel`)).data.status, 'cancelled');
    assert.match((await bob.post(`/api/payments/intents/${tip2.id}/confirm`, { signature: await send('devnet', await wB.signedTx(await plan(tip2))) })).data.error, /cancelled/);
    assert.equal((await eve.post(`/api/payments/intents/${tip.id}/cancel`)).status, 404);
    // Expired intent with no transaction on devnet → expired, not settled.
    const tip3 = (await bob.post('/api/payments/intents', { kind: 'tip', creator: A, amountCents: 100 })).data;
    await pool.query("UPDATE payment_intents SET expires_at = now() - interval '5 minutes' WHERE id = $1", [tip3.id]);
    const exp = await bob.post(`/api/payments/intents/${tip3.id}/confirm`, { signature: await send('mainnet', await wB.signedTx(await plan(tip3))) });
    assert.equal(exp.status, 400, JSON.stringify(exp.data));
    assert.match(exp.data.error, /not found on this network/);
    assert.equal((await pool.query('SELECT status FROM payment_intents WHERE id = $1', [tip3.id])).rows[0].status, 'expired');
    // Self-payment and creators without wallets are refused.
    assert.equal((await alice.post('/api/payments/intents', { kind: 'tip', creator: A, amountCents: 500 })).status, 400);
    await eve.post('/api/wallet/unlink');
    assert.match((await bob.post('/api/payments/intents', { kind: 'tip', creator: (await eve.get('/api/auth/me')).data.handle, amountCents: 500 })).data.error, /has not linked a Solana wallet/);
    // Product purchase grants access exactly once.
    const prod = (await alice.post('/api/shop/products', { kind: 'cosmetic', title: 'Neon trail', priceCents: 199 })).data;
    const buy = (await bob.post('/api/payments/intents', { kind: 'product', productId: prod.id })).data;
    assert.deepEqual(buy.recipients.map((r: { lamports: string }) => r.lamports), ['1691500', '298500']);
    const buySig = await send('devnet', await wB.signedTx(await plan(buy)));
    await control('devnet', { hide: 1 });
    assert.equal((await bob.post(`/api/payments/intents/${buy.id}/confirm`, { signature: buySig })).status, 202, 'not yet confirmed → retry');
    assert.equal((await bob.post(`/api/payments/intents/${buy.id}/confirm`, { signature: buySig })).data.status, 'confirmed');
    assert.equal((await bob.post('/api/payments/intents', { kind: 'product', productId: prod.id })).status, 409, 'already owned');
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM entitlements WHERE product_id = $1', [prod.id])).rows[0].n, 1);
    const earn = (await alice.get('/api/dashboard')).data.earnings;
    assert.match(earn.note, /DEVNET/);
    const tipRow = earn.byKind.find((e: { kind: string }) => e.kind === 'tip');
    assert.equal(tipRow.mode, 'devnet'); assert.equal(tipRow.n, 1); assert.equal(tipRow.creator, 475); assert.equal(tipRow.lamports, '5000000');

    // ---- Achievement attestations ------------------------------------------------------------------
    const ch = (await bob.post('/api/challenges', { spec: templates[2], mode: { mode: 'sandbox', scenario: 'normal' }, play: { difficulty: 'normal', options: { faction: 'vaults' } } })).data;
    const def = gameRegistry.wars;
    const run = warsPassive(def.init({ params: completeParams(def, ch.params).params!, seed: ch.seed, difficulty: ch.play.difficulty, options: ch.play.options }) as never);
    assert.equal((await bob.post(`/api/challenges/${ch.id}/scores`, { actions: run.actions, clientScore: def.score(run.state).total })).status, 201);
    const scoreId = (await bob.get('/api/me/profile')).data.scores[0].id;
    assert.equal((await eve.post(`/api/scores/${scoreId}/attest`)).status, 404, 'only the player can attest their score');
    const att = (await bob.post(`/api/scores/${scoreId}/attest`)).data;
    const attestor = (await guest.get('/api/solana/attestor')).data.publicKey;
    assert.equal(att.attestor, attestor);
    assert.equal(att.payload.wallet, wB.address); assert.equal(att.payload.claim, 'server-verified challenge result');
    assert.equal(verifyWalletSignature(attestor, new TextEncoder().encode(canonical(att.payload)), new Uint8Array(Buffer.from(att.signature, 'base64'))), true, 'attestation verifies with the published attestor key');
    assert.equal(verifyWalletSignature(attestor, new TextEncoder().encode(canonical({ ...att.payload, score: att.payload.score + 1 })), new Uint8Array(Buffer.from(att.signature, 'base64'))), false);
    assert.equal((await bob.post(`/api/scores/${scoreId}/attest`)).data.id, att.id, 'one attestation per score');
    const anchorSig = await send('devnet', await wB.signedTx({ transfers: [], memo: att.anchorMemo, memoProgram: status.memoProgram, ...bh }));
    assert.equal((await bob.post(`/api/attestations/${att.id}/anchor`, { signature: anchorSig })).data.anchored, true);
    assert.equal((await bob.post(`/api/attestations/${att.id}/anchor`, { signature: anchorSig })).data.idempotent, true);
    void decodeBase58;
  } finally {
    await s?.stop();
    await rpc.close();
    await pool.end();
  }
});
