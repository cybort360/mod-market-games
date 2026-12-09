import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, randomUUID, sign as cryptoSign, type KeyObject } from 'node:crypto';
import type pg from 'pg';
import * as z from 'zod';
import { getBase58Decoder } from '@solana/kit';
import { AppError } from '../platform/errors.ts';
import type { Actor } from '../community/service.ts';
import { SPLITS, type SaleKind } from '../community/revenue.ts';
import { canonical } from '../market/captures.ts';
import { isSolanaAddress, signInMessage, verifyWalletSignature } from './siws.ts';
import { splitLamports, verifyMemoTx, verifyPayment, MEMO_PROGRAM } from './verify.ts';
import type { ChainReader } from './rpc.ts';

export const CHAIN = { devnet: 'solana:devnet', mainnet: 'solana:mainnet' } as const;
export const TOKEN_PROGRAMS = { TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: 'SPL Token', TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: 'Token-2022' } as const;
const CHALLENGE_TTL_MS = 5 * 60_000;
const INTENT_TTL_MS = 10 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIG = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
const b58 = getBase58Decoder();
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const requireActor = (a: Actor | null): Actor => { if (!a) throw new AppError('UNAUTHENTICATED', 'Sign in first'); if (a.status !== 'active') throw new AppError('FORBIDDEN', 'Your account is suspended'); return a; };
const parse = <T>(schema: z.ZodType<T>, input: unknown): T => { const r = schema.safeParse(input); if (!r.success) throw new AppError('VALIDATION_FAILED', `Invalid request: ${r.error.issues[0]!.path.join('.')} ${r.error.issues[0]!.message}`); return r.data; };
const sigBytes = z.string().min(64).max(200).transform((s, ctx) => { try { const b = Buffer.from(s, 'base64'); if (b.length !== 64) throw new Error(); return new Uint8Array(b); } catch { ctx.addIssue({ code: 'custom', message: 'must be a base64 64-byte ed25519 signature' }); return z.NEVER; } });

/** MOD attestor key: a platform key (never a user key) used to sign verified gameplay attestations. */
export function loadAttestor(pem: string | undefined): { key: KeyObject; publicKey: string } {
  const key = pem ? createPrivateKey(pem) : generateKeyPairSync('ed25519').privateKey;
  const raw = createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32);
  return { key, publicKey: b58.decode(raw) };
}

/**
 * Optional Solana layer. Wallets are identity and payment instruments only; gameplay never requires one.
 * All verification is server-side against Solana RPC; the server holds no user keys.
 */
export function createSolanaService(pool: pg.Pool, chain: ChainReader, o: { origin?: string | undefined; paymentsMode: 'disabled' | 'test' | 'devnet'; treasury?: string | undefined; lamportsPerCent: number; attestorPem?: string | undefined; now?: () => number }) {
  const now = o.now ?? Date.now;
  const q = <T extends pg.QueryResultRow>(sql: string, p: unknown[] = []) => pool.query<T>(sql, p);
  const attestor = loadAttestor(o.attestorPem);
  const walletOf = async (userId: string) => (await q<{ address: string }>('SELECT address FROM user_wallets WHERE user_id = $1', [userId])).rows[0]?.address ?? null;
  const requireWallet = async (a: Actor) => { const w = await walletOf(a.id); if (!w) throw new AppError('FORBIDDEN', 'Link a Solana wallet to your account first (optional feature)'); return w; };

  /** Atomically consumes a challenge: single use, unexpired, bound to address/purpose/(user). */
  async function consume(nonce: string, purpose: 'link' | 'login', address: string, signature: Uint8Array, userId: string | null) {
    const c = (await q<{ message: string; user_id: string | null; address: string; expires_at: Date; used_at: Date | null; purpose: string }>('SELECT * FROM wallet_challenges WHERE nonce = $1', [nonce])).rows[0];
    if (!c || c.purpose !== purpose) throw new AppError('UNAUTHENTICATED', 'Unknown challenge');
    if (c.used_at) throw new AppError('UNAUTHENTICATED', 'Challenge already used (replay rejected)');
    if (c.expires_at.getTime() <= now()) throw new AppError('UNAUTHENTICATED', 'Challenge expired; request a new one');
    if (c.address !== address) throw new AppError('UNAUTHENTICATED', 'Challenge was issued for a different wallet');
    if (purpose === 'link' && c.user_id !== userId) throw new AppError('UNAUTHENTICATED', 'Challenge was issued to a different account');
    if (!verifyWalletSignature(address, new TextEncoder().encode(c.message), signature)) throw new AppError('UNAUTHENTICATED', 'Invalid wallet signature');
    const used = await q('UPDATE wallet_challenges SET used_at = now() WHERE nonce = $1 AND used_at IS NULL', [nonce]);
    if (!used.rowCount) throw new AppError('UNAUTHENTICATED', 'Challenge already used (replay rejected)');
  }

  return {
    attestorPublicKey: attestor.publicKey,
    status: () => ({ paymentsMode: o.paymentsMode, paymentNetwork: o.paymentsMode === 'devnet' ? 'devnet' : null, mainnetPayments: 'disabled (release gate)', treasury: o.paymentsMode === 'devnet' ? o.treasury : null, attestor: attestor.publicKey, memoProgram: MEMO_PROGRAM, lamportsPerCent: o.lamportsPerCent, splits: SPLITS }),

    // ---- Wallet identity -----------------------------------------------------------
    async challenge(actor: Actor | null, body: unknown, requestOrigin: string) {
      const origin = o.origin ?? requestOrigin, domain = new URL(origin).host;
      const b = parse(z.object({ purpose: z.enum(['link', 'login']), address: z.string().refine(isSolanaAddress, 'must be a Solana address') }), body);
      if (b.purpose === 'link') requireActor(actor);
      const nonce = randomBytes(18).toString('base64url').replace(/[-_]/g, 'x');
      const issuedAt = new Date(now()), expiresAt = new Date(now() + CHALLENGE_TTL_MS);
      const message = signInMessage({
        domain, address: b.address, uri: origin, version: '1', chainId: 'devnet', nonce, issuedAt: issuedAt.toISOString(), expirationTime: expiresAt.toISOString(),
        statement: b.purpose === 'link' ? 'Link this wallet to my MOD account. This does not authorize any transaction or payment.' : 'Sign in to MOD with my linked wallet. This does not authorize any transaction or payment.',
      });
      await q('INSERT INTO wallet_challenges (nonce, purpose, user_id, address, domain, chain, message, issued_at, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [nonce, b.purpose, b.purpose === 'link' ? actor!.id : null, b.address, domain, 'devnet', message, issuedAt, expiresAt]);
      return { nonce, message, expiresAt: expiresAt.toISOString() };
    },
    async link(actorIn: Actor | null, body: unknown) {
      const actor = requireActor(actorIn);
      const b = parse(z.object({ nonce: z.string().max(64), address: z.string(), signature: sigBytes }), body);
      await consume(b.nonce, 'link', b.address, b.signature, actor.id);
      const other = (await q<{ user_id: string }>('SELECT user_id FROM user_wallets WHERE address = $1', [b.address])).rows[0];
      if (other && other.user_id !== actor.id) throw new AppError('CONFLICT', 'This wallet is linked to another MOD account');
      await q('DELETE FROM user_wallets WHERE user_id = $1 AND address <> $2', [actor.id, b.address]);
      await q('INSERT INTO user_wallets (address, user_id) VALUES ($1,$2) ON CONFLICT (address) DO NOTHING', [b.address, actor.id]);
      return { address: b.address, linked: true };
    },
    async unlink(actorIn: Actor | null) { const actor = requireActor(actorIn); await q('DELETE FROM user_wallets WHERE user_id = $1', [actor.id]); return { linked: false }; },
    /** Wallet sign-in for accounts that linked a wallet. Returns the user id for session creation. */
    async login(body: unknown): Promise<string> {
      const b = parse(z.object({ nonce: z.string().max(64), address: z.string(), signature: sigBytes }), body);
      await consume(b.nonce, 'login', b.address, b.signature, null);
      const w = (await q<{ user_id: string; status: string }>('SELECT w.user_id, u.status FROM user_wallets w JOIN users u ON u.id = w.user_id WHERE w.address = $1', [b.address])).rows[0];
      if (!w) throw new AppError('UNAUTHENTICATED', 'No MOD account is linked to this wallet. Sign in with email and link it from your profile.');
      if (w.status !== 'active') throw new AppError('FORBIDDEN', 'This account is suspended');
      await q('UPDATE user_wallets SET last_login_at = now() WHERE address = $1', [b.address]);
      return w.user_id;
    },
    async identity(handleOrUser: { handle?: string; userId?: string }) {
      const r = handleOrUser.userId
        ? (await q<{ address: string; linked_at: Date }>('SELECT address, linked_at FROM user_wallets WHERE user_id = $1', [handleOrUser.userId])).rows[0]
        : (await q<{ address: string; linked_at: Date }>('SELECT w.address, w.linked_at FROM user_wallets w JOIN users u ON u.id = w.user_id WHERE lower(u.handle) = lower($1)', [handleOrUser.handle])).rows[0];
      return r ? { address: r.address, linkedAt: r.linked_at.toISOString(), verifiedBy: 'ed25519 signature of a server challenge', explorer: `https://explorer.solana.com/address/${r.address}` } : null;
    },

    // ---- Verified links between games and Solana tokens/pools ---------------------------
    async addChainLink(actorIn: Actor | null, gameId: string, body: unknown) {
      const actor = requireActor(actorIn);
      const b = parse(z.object({ kind: z.enum(['token', 'pool']), address: z.string().refine(isSolanaAddress, 'must be a Solana address') }), body);
      const g = (await q<{ owner_id: string | null }>('SELECT owner_id FROM games WHERE id = $1', [gameId])).rows[0];
      if (!g) throw new AppError('NOT_FOUND', 'Game not found');
      if (g.owner_id !== actor.id) throw new AppError('FORBIDDEN', 'Only the owner can link on-chain identifiers');
      const acc = await chain.account('mainnet-beta', b.address);
      if (!acc) throw new AppError('VALIDATION_FAILED', 'No account exists at that address on Solana mainnet-beta');
      let details: Record<string, unknown> = {};
      if (b.kind === 'token') {
        const parsed = (acc.data as { parsed?: { type?: string; info?: { decimals?: number; supply?: string } }; program?: string })?.parsed;
        if (!(acc.owner in TOKEN_PROGRAMS) || parsed?.type !== 'mint') throw new AppError('VALIDATION_FAILED', 'That address is not an SPL Token or Token-2022 mint');
        details = { tokenProgram: TOKEN_PROGRAMS[acc.owner as keyof typeof TOKEN_PROGRAMS], decimals: parsed.info?.decimals ?? null };
      } else {
        if (acc.executable) throw new AppError('VALIDATION_FAILED', 'That address is a program, not a pool account');
        if (acc.owner in TOKEN_PROGRAMS || acc.owner === '11111111111111111111111111111111') throw new AppError('VALIDATION_FAILED', 'That address is a token or wallet account, not a pool');
        details = { note: 'Account exists and is owned by a program (pool state). Pool data for gameplay comes from CoinGecko on-chain endpoints.' };
      }
      const id = randomUUID();
      await q('INSERT INTO game_chain_links (id, game_id, kind, address, cluster, owner_program, details, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (game_id, address) DO UPDATE SET verified_at = now(), owner_program = $6, details = $7', [id, gameId, b.kind, b.address, 'mainnet-beta', acc.owner, JSON.stringify(details), actor.id]);
      return { kind: b.kind, address: b.address, ownerProgram: acc.owner, details, cluster: 'mainnet-beta', verifiedBy: 'getAccountInfo on mainnet-beta (read-only)' };
    },
    async chainLinks(gameId: string) {
      return (await q<{ kind: string; address: string; owner_program: string; details: unknown; verified_at: Date; cluster: string }>('SELECT kind, address, owner_program, details, verified_at, cluster FROM game_chain_links WHERE game_id = $1 ORDER BY verified_at', [gameId])).rows
        .map((r) => ({ kind: r.kind, address: r.address, ownerProgram: r.owner_program, details: r.details, cluster: r.cluster, verifiedAt: r.verified_at.toISOString(), explorer: `https://explorer.solana.com/address/${r.address}` }));
    },

    // ---- Publication provenance (memo on devnet, signed by the creator's wallet) --------------
    async provenanceRequest(actorIn: Actor | null, versionId: string) {
      const actor = requireActor(actorIn);
      const wallet = await requireWallet(actor);
      if (!UUID.test(versionId)) throw new AppError('NOT_FOUND', 'Version not found');
      const v = (await q<{ spec: unknown; game_id: string | null; owner_id: string | null }>('SELECT p.spec, p.game_id, g.owner_id FROM publications p JOIN games g ON g.id = p.game_id WHERE p.id = $1', [versionId])).rows[0];
      if (!v) throw new AppError('NOT_FOUND', 'Version not found');
      if (v.owner_id !== actor.id) throw new AppError('FORBIDDEN', 'Only the game owner can record provenance');
      // The hash covers the creator-authored specification only (bindings, rules, art) — never market values.
      const specHash = sha256(canonical(v.spec));
      return { network: 'devnet', chain: CHAIN.devnet, signer: wallet, memo: `mod:v1:pub:${versionId}:${specHash}`, specHash, memoProgram: MEMO_PROGRAM, platformFee: 0, note: 'Only the Solana network fee (a few thousand devnet lamports) is paid; MOD takes no fee.' };
    },
    async provenanceConfirm(actorIn: Actor | null, versionId: string, body: unknown) {
      const actor = requireActor(actorIn);
      const { signature } = parse(z.object({ signature: z.string().regex(SIG) }), body);
      const req = await this.provenanceRequest(actor, versionId);
      const existing = (await q<{ signature: string; slot: string }>('SELECT signature, slot::text FROM provenance WHERE version_id = $1', [versionId])).rows[0];
      if (existing) { if (existing.signature === signature) return { recorded: true, signature, slot: existing.slot, idempotent: true }; throw new AppError('CONFLICT', 'Provenance for this version was already recorded with another transaction'); }
      const r = verifyMemoTx(await chain.transaction('devnet', signature), { signer: req.signer, memo: req.memo });
      if (!r.ok) throw new AppError('VALIDATION_FAILED', r.reasons.join('; '));
      const gameId = (await q<{ game_id: string }>('SELECT game_id FROM publications WHERE id = $1', [versionId])).rows[0]!.game_id;
      await q('INSERT INTO provenance (version_id, game_id, spec_hash, memo, signature, signer, cluster, slot) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (version_id) DO NOTHING', [versionId, gameId, req.specHash, req.memo, signature, req.signer, 'devnet', r.slot.toString()]);
      return { recorded: true, signature, slot: r.slot.toString(), idempotent: false, explorer: `https://explorer.solana.com/tx/${signature}?cluster=devnet` };
    },
    async provenanceFor(gameId: string) {
      return (await q<{ version_id: string; spec_hash: string; signature: string; signer: string; slot: string; verified_at: Date }>('SELECT version_id, spec_hash, signature, signer, slot::text, verified_at FROM provenance WHERE game_id = $1', [gameId])).rows
        .map((r) => ({ versionId: r.version_id, specHash: r.spec_hash, signature: r.signature, signer: r.signer, slot: r.slot, verifiedAt: r.verified_at.toISOString(), explorer: `https://explorer.solana.com/tx/${r.signature}?cluster=devnet` }));
    },

    // ---- Achievement attestations (server-verified results, signed by MOD's attestor key) -------
    async attest(actorIn: Actor | null, scoreId: string) {
      const actor = requireActor(actorIn);
      if (!UUID.test(scoreId)) throw new AppError('NOT_FOUND', 'Score not found');
      const s = (await q<{ user_id: string | null; challenge_id: string; game: string; score: number; outcome: string; created_at: Date; rules_version: number }>('SELECT user_id, challenge_id, game, score, outcome, created_at, rules_version FROM scores WHERE id = $1', [scoreId])).rows[0];
      if (!s || s.user_id !== actor.id) throw new AppError('NOT_FOUND', 'Score not found');
      const existing = (await q<{ id: string; payload: unknown; payload_hash: string; signature: string; anchor_signature: string | null }>('SELECT id, payload, payload_hash, signature, anchor_signature FROM attestations WHERE score_id = $1', [scoreId])).rows[0];
      if (existing) return { id: existing.id, payload: existing.payload, payloadHash: existing.payload_hash, signature: existing.signature, attestor: attestor.publicKey, anchored: existing.anchor_signature };
      const payload = { type: 'mod.attestation.v1', claim: 'server-verified challenge result', player: actor.handle, wallet: await walletOf(actor.id), game: s.game, rulesVersion: s.rules_version, challengeId: s.challenge_id, scoreId, score: s.score, outcome: s.outcome, verifiedAt: s.created_at.toISOString(), issuer: 'MOD' };
      const text = canonical(payload);
      const signature = cryptoSign(null, Buffer.from(text), attestor.key).toString('base64');
      const id = randomUUID(), payloadHash = sha256(text);
      await q('INSERT INTO attestations (id, user_id, score_id, payload, payload_hash, attestor_pubkey, signature) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (score_id) DO NOTHING', [id, actor.id, scoreId, JSON.stringify(payload), payloadHash, attestor.publicKey, signature]);
      return { id, payload, payloadHash, signature, attestor: attestor.publicKey, anchored: null, anchorMemo: `mod:v1:att:${payloadHash}` };
    },
    async anchorAttestation(actorIn: Actor | null, attestationId: string, body: unknown) {
      const actor = requireActor(actorIn);
      const wallet = await requireWallet(actor);
      const { signature } = parse(z.object({ signature: z.string().regex(SIG) }), body);
      if (!UUID.test(attestationId)) throw new AppError('NOT_FOUND', 'Attestation not found');
      const a = (await q<{ user_id: string; payload_hash: string; anchor_signature: string | null }>('SELECT user_id, payload_hash, anchor_signature FROM attestations WHERE id = $1', [attestationId])).rows[0];
      if (!a || a.user_id !== actor.id) throw new AppError('NOT_FOUND', 'Attestation not found');
      if (a.anchor_signature) { if (a.anchor_signature === signature) return { anchored: true, idempotent: true }; throw new AppError('CONFLICT', 'Already anchored with another transaction'); }
      const r = verifyMemoTx(await chain.transaction('devnet', signature), { signer: wallet, memo: `mod:v1:att:${a.payload_hash}` });
      if (!r.ok) throw new AppError('VALIDATION_FAILED', r.reasons.join('; '));
      await q('UPDATE attestations SET anchor_signature = $2, anchored_at = now() WHERE id = $1 AND anchor_signature IS NULL', [attestationId, signature]);
      return { anchored: true, idempotent: false, explorer: `https://explorer.solana.com/tx/${signature}?cluster=devnet` };
    },

    // ---- Devnet payments: intents → wallet-signed standard transfers → server verification ------
    async createIntent(actorIn: Actor | null, body: unknown) {
      const actor = requireActor(actorIn);
      if (o.paymentsMode !== 'devnet') throw new AppError('FORBIDDEN', 'Devnet payments are not enabled on this server');
      const payer = await requireWallet(actor);
      const b = parse(z.union([z.object({ kind: z.literal('tip'), creator: z.string().max(40), amountCents: z.number().int().min(100).max(10_000) }), z.object({ kind: z.literal('product'), productId: z.string().regex(UUID) })]), body);
      let kind: SaleKind, creatorId: string, amountCents: number, productId: string | null = null;
      if (b.kind === 'tip') {
        const c = (await q<{ id: string }>('SELECT id FROM users WHERE lower(handle) = lower($1)', [b.creator])).rows[0];
        if (!c) throw new AppError('NOT_FOUND', 'Creator not found');
        kind = 'tip'; creatorId = c.id; amountCents = b.amountCents;
      } else {
        const p = (await q<{ creator_id: string; kind: SaleKind; price_cents: number; active: boolean }>('SELECT creator_id, kind, price_cents, active FROM products WHERE id = $1', [b.productId])).rows[0];
        if (!p || !p.active) throw new AppError('NOT_FOUND', 'Product not found');
        if ((await q('SELECT 1 FROM entitlements WHERE user_id = $1 AND product_id = $2', [actor.id, b.productId])).rows.length) throw new AppError('CONFLICT', 'You already own this');
        kind = p.kind; creatorId = p.creator_id; amountCents = p.price_cents; productId = b.productId;
      }
      if (creatorId === actor.id) throw new AppError('VALIDATION_FAILED', 'You cannot pay yourself');
      const creatorWallet = await walletOf(creatorId);
      if (!creatorWallet) throw new AppError('VALIDATION_FAILED', 'This creator has not linked a Solana wallet, so they cannot receive devnet payments');
      if (creatorWallet === payer) throw new AppError('VALIDATION_FAILED', 'Payer and recipient wallets are the same');
      const total = BigInt(amountCents) * BigInt(o.lamportsPerCent);
      const s = splitLamports(total, SPLITS[kind]);
      const id = randomUUID();
      const recipients = [{ role: 'creator', address: creatorWallet, lamports: s.creator.toString() }, { role: 'mod-fee', address: o.treasury!, lamports: s.platform.toString() }];
      const memo = `mod:v1:pay:${id}`;
      const expiresAt = new Date(now() + INTENT_TTL_MS);
      await q('INSERT INTO payment_intents (id, kind, buyer_id, payer_address, creator_id, product_id, recipients, total_lamports, amount_cents, memo, cluster, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
        [id, kind, actor.id, payer, creatorId, productId, JSON.stringify(recipients), total.toString(), amountCents, memo, 'devnet', expiresAt]);
      return {
        id, kind, network: 'devnet', chain: CHAIN.devnet, payer, recipients, totalLamports: total.toString(), totalSol: Number(total) / 1e9,
        platformFeePercent: Math.round((1 - SPLITS[kind]) * 100), memo, memoProgram: MEMO_PROGRAM, expiresAt: expiresAt.toISOString(),
        disclosure: `Devnet demonstration: ${Number(total) / 1e9} devnet SOL (no monetary value). ${Math.round(SPLITS[kind] * 100)}% to the creator, ${Math.round((1 - SPLITS[kind]) * 100)}% MOD fee, plus the Solana network fee paid by you. Conversion ${o.lamportsPerCent} lamports per US cent is a fixed demo rate, not a market price.`,
      };
    },
    async cancelIntent(actorIn: Actor | null, id: string) {
      const actor = requireActor(actorIn);
      const u = await q("UPDATE payment_intents SET status = 'cancelled' WHERE id = $1 AND buyer_id = $2 AND status = 'pending'", [id, actor.id]);
      if (!u.rowCount) throw new AppError('NOT_FOUND', 'No pending payment to cancel');
      return { status: 'cancelled' };
    },
    /**
     * Server-side confirmation. Idempotent: the same intent+signature returns the same order;
     * a signature can settle only one intent; an intent can settle only once.
     */
    async confirmIntent(actorIn: Actor | null, id: string, body: unknown) {
      const actor = requireActor(actorIn);
      const { signature } = parse(z.object({ signature: z.string().regex(SIG) }), body);
      if (!UUID.test(id)) throw new AppError('NOT_FOUND', 'Payment not found');
      const it = (await q<{ buyer_id: string; payer_address: string; recipients: { role: string; address: string; lamports: string }[]; total_lamports: string; amount_cents: number; memo: string; status: string; expires_at: Date; created_at: Date; signature: string | null; order_id: string | null; kind: SaleKind; creator_id: string; product_id: string | null }>('SELECT * FROM payment_intents WHERE id = $1', [id])).rows[0];
      if (!it || it.buyer_id !== actor.id) throw new AppError('NOT_FOUND', 'Payment not found');
      if (it.status === 'confirmed') {
        if (it.signature === signature) return { status: 'confirmed', orderId: it.order_id, idempotent: true };
        throw new AppError('CONFLICT', 'This payment was already settled by a different transaction');
      }
      if (it.status === 'cancelled') throw new AppError('CONFLICT', 'This payment was cancelled');
      const used = (await q('SELECT 1 FROM payment_intents WHERE signature = $1 AND id <> $2', [signature, id])).rows.length;
      if (used) throw new AppError('CONFLICT', 'That transaction already settled another payment');
      const tx = await chain.transaction('devnet', signature);
      if (!tx && it.expires_at.getTime() > now()) return { status: 'pending', message: 'Transaction not confirmed on devnet yet — retry shortly. If you cancelled in your wallet, cancel this payment.' };
      const r = verifyPayment(tx, { payer: it.payer_address, memo: it.memo, recipients: it.recipients.map((x) => ({ address: x.address, lamports: BigInt(x.lamports) })), notBefore: it.created_at.getTime(), notAfter: it.expires_at.getTime() + 120_000 });
      if (!r.ok) {
        if (!tx) await q("UPDATE payment_intents SET status = 'expired' WHERE id = $1 AND status = 'pending'", [id]);
        throw new AppError('VALIDATION_FAILED', `Payment not verified: ${r.reasons.join('; ')}`);
      }
      const creator = BigInt(it.recipients.find((x) => x.role === 'creator')!.lamports), total = BigInt(it.total_lamports);
      const centsSplit = { creator: Math.floor(it.amount_cents * SPLITS[it.kind] + 1e-9) };
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const claim = await client.query("UPDATE payment_intents SET status = 'confirmed', signature = $2 WHERE id = $1 AND status IN ('pending', 'expired') RETURNING id", [id, signature]);
        if (!claim.rowCount) { await client.query('ROLLBACK'); const again = (await q<{ order_id: string; signature: string }>('SELECT order_id, signature FROM payment_intents WHERE id = $1', [id])).rows[0]!; if (again.signature === signature) return { status: 'confirmed', orderId: again.order_id, idempotent: true }; throw new AppError('CONFLICT', 'Payment already settled'); }
        const orderId = randomUUID();
        await client.query("INSERT INTO orders (id, buyer_id, creator_id, product_id, kind, amount_cents, creator_cents, platform_cents, mode, signature, intent_id, lamports) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'devnet',$9,$10,$11)",
          [orderId, actor.id, it.creator_id, it.product_id, it.kind, it.amount_cents, centsSplit.creator, it.amount_cents - centsSplit.creator, signature, id, total.toString()]);
        if (it.product_id) await client.query('INSERT INTO entitlements (user_id, product_id, order_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [actor.id, it.product_id, orderId]);
        await client.query('UPDATE payment_intents SET order_id = $2 WHERE id = $1', [id, orderId]);
        await client.query('COMMIT');
        return { status: 'confirmed', orderId, idempotent: false, slot: r.slot.toString(), creatorLamports: creator.toString(), explorer: `https://explorer.solana.com/tx/${signature}?cluster=devnet` };
      } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
    },
    blockhash: () => chain.blockhash('devnet'),
    /** Deletes challenges older than a day and marks lapsed pending payment intents as expired (no chain lookups). */
    async maintenance() {
      const c = await q("DELETE FROM wallet_challenges WHERE expires_at < now() - interval '1 day'");
      const i = await q("UPDATE payment_intents SET status = 'expired' WHERE status = 'pending' AND expires_at < now() - interval '1 hour'");
      return { challenges: c.rowCount ?? 0, intents: i.rowCount ?? 0 };
    },
  };
}
export type SolanaService = ReturnType<typeof createSolanaService>;
