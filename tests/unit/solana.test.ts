import test from 'node:test';
import assert from 'node:assert/strict';
import { isSolanaAddress, signInMessage, verifyWalletSignature } from '../../src/solana/siws.ts';
import { MEMO_PROGRAM, SYSTEM_PROGRAM, memos, splitLamports, transfers, verifyMemoTx, verifyPayment, type ParsedTx, type PaymentExpectation } from '../../src/solana/verify.ts';
import { loadEnv } from '../../src/platform/env.ts';
import { createMockChain } from '../support/solana-rpc-mock.ts';
import { testWallet } from '../support/test-wallet.ts';

const PAYER = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const CREATOR = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const TREASURY = 'GokivDYuQXPZCWRkwMhdH2h91KpDQXBEmpgBgs55bnpH';
// Shaped like a real api.devnet.solana.com getTransaction(jsonParsed) response.
const tx = (over: Partial<{ payer: string; err: unknown; ixs: unknown[]; blockTime: number }> = {}): ParsedTx => ({
  slot: 401234567n, blockTime: BigInt(over.blockTime ?? 1_764_000_000),
  meta: { err: over.err ?? null, fee: 5000n },
  transaction: { message: {
    accountKeys: [{ pubkey: over.payer ?? PAYER, signer: true, writable: true }, { pubkey: CREATOR, signer: false, writable: true }, { pubkey: TREASURY, signer: false, writable: true }, { pubkey: SYSTEM_PROGRAM, signer: false }, { pubkey: MEMO_PROGRAM, signer: false }],
    instructions: (over.ixs ?? [
      { program: 'system', programId: SYSTEM_PROGRAM, parsed: { type: 'transfer', info: { source: PAYER, destination: CREATOR, lamports: 4_750_000n } } },
      { program: 'system', programId: SYSTEM_PROGRAM, parsed: { type: 'transfer', info: { source: PAYER, destination: TREASURY, lamports: 250_000n } } },
      { program: 'spl-memo', programId: MEMO_PROGRAM, parsed: 'mod:v1:pay:abc' },
    ]) as never,
  } },
});
const expect = { payer: PAYER, memo: 'mod:v1:pay:abc', recipients: [{ address: CREATOR, lamports: 4_750_000n }, { address: TREASURY, lamports: 250_000n }] };

test('sign-in message follows the Sign-In With Solana text format', () => {
  const m = signInMessage({ domain: 'mod.example', address: PAYER, statement: 'Link this wallet.', uri: 'https://mod.example', version: '1', chainId: 'devnet', nonce: 'abcdefgh12345678', issuedAt: '2026-12-03T00:00:00.000Z', expirationTime: '2026-12-03T00:05:00.000Z' });
  assert.deepEqual(m.split('\n'), ['mod.example wants you to sign in with your Solana account:', PAYER, '', 'Link this wallet.', '', 'URI: https://mod.example', 'Version: 1', 'Chain ID: devnet', 'Nonce: abcdefgh12345678', 'Issued At: 2026-12-03T00:00:00.000Z', 'Expiration Time: 2026-12-03T00:05:00.000Z']);
});

test('wallet signatures: real ed25519 keys; valid accepted, tampered/wrong-key/malformed rejected', async () => {
  const w = await testWallet(), other = await testWallet();
  const msg = new TextEncoder().encode('challenge text');
  const sig = await w.sign(msg);
  assert.equal(isSolanaAddress(w.address), true);
  assert.equal(verifyWalletSignature(w.address, msg, sig), true);
  assert.equal(verifyWalletSignature(w.address, new TextEncoder().encode('challenge texT'), sig), false, 'tampered message');
  assert.equal(verifyWalletSignature(other.address, msg, sig), false, 'wrong wallet');
  const flipped = sig.slice(); flipped[10]! ^= 1;
  assert.equal(verifyWalletSignature(w.address, msg, flipped), false, 'tampered signature');
  assert.equal(verifyWalletSignature(w.address, msg, sig.slice(0, 63)), false, 'short signature');
  assert.equal(verifyWalletSignature('not-an-address', msg, sig), false);
  assert.equal(isSolanaAddress('0OIl' + 'x'.repeat(40)), false);
});

test('payment verification: exact transfers, payer, memo and success are all required', () => {
  assert.equal(verifyPayment(tx(), expect).ok, true);
  const fails = (t: ParsedTx | null, re: RegExp, e: PaymentExpectation = expect) => { const r = verifyPayment(t, e); assert.equal(r.ok, false); assert.match((r as { reasons: string[] }).reasons.join(' | '), re); };
  fails(null, /not found on this network/);
  fails(tx({ err: { InstructionError: [0n, { Custom: 1n }] } }), /failed on-chain: \{"InstructionError":\["0",\{"Custom":"1"\}\]\}/); // kit returns bigints
  fails(tx({ payer: CREATOR }), /Fee payer/);
  fails(tx(), /memo does not match/, { ...expect, memo: 'mod:v1:pay:other' });
  fails(tx(), /Expected 5000000 lamports/, { ...expect, recipients: [{ address: CREATOR, lamports: 5_000_000n }, expect.recipients[1]!] });
  fails(tx(), /Expected 250000 lamports to 7xKX/, { ...expect, recipients: [expect.recipients[0]!, { address: PAYER, lamports: 250_000n }] });
  const extra = tx(); (extra.transaction.message.instructions as unknown[]).push({ program: 'system', programId: SYSTEM_PROGRAM, parsed: { type: 'transfer', info: { source: PAYER, destination: '11111111111111111111111111111112', lamports: 1n } } });
  fails(extra, /unexpected transfers/);
  fails(tx({ blockTime: 1_000 }), /outside the payment window/, { ...expect, notBefore: 1_764_000_000_000 });
});

test('raw (unparsed) system transfer and memo instructions are decoded', async () => {
  const chain = createMockChain(); void chain;
  // System transfer data: u32 LE 2, u64 LE lamports; base58-encoded as RPC returns it.
  const data = new Uint8Array(12); new DataView(data.buffer).setUint32(0, 2, true); new DataView(data.buffer).setBigUint64(4, 4_750_000n, true);
  const { getBase58Decoder } = await import('@solana/kit');
  const raw = tx({ ixs: [{ programId: SYSTEM_PROGRAM, accounts: [PAYER, CREATOR], data: getBase58Decoder().decode(data) }, { programId: MEMO_PROGRAM, accounts: [], data: getBase58Decoder().decode(new TextEncoder().encode('mod:v1:pay:abc')) }] });
  assert.deepEqual(transfers(raw), [{ source: PAYER, destination: CREATOR, lamports: 4_750_000n }]);
  assert.deepEqual(memos(raw), ['mod:v1:pay:abc']);
  assert.equal(verifyMemoTx(raw, { signer: PAYER, memo: 'mod:v1:pay:abc' }).ok, true);
  assert.equal(verifyMemoTx(raw, { signer: CREATOR, memo: 'mod:v1:pay:abc' }).ok, false);
});

test('lamport splits always sum to the total; creator share rounds down', () => {
  for (const total of [1n, 7n, 99n, 5_000_000n, 1_234_567_891n]) for (const share of [0.85, 0.95]) {
    const s = splitLamports(total, share);
    assert.equal(s.creator + s.platform, total);
    assert.ok(s.creator <= (total * BigInt(share * 100)) / 100n + 1n);
  }
  assert.deepEqual(splitLamports(5_000_000n, 0.95), { creator: 4_750_000n, platform: 250_000n });
  assert.deepEqual(splitLamports(1_990_000n, 0.85), { creator: 1_691_500n, platform: 298_500n });
});

test('the transaction MOD builds is standard (System transfers + SPL Memo) and verifies end-to-end', async () => {
  const w = await testWallet(), chain = createMockChain();
  const wire = await w.signedTx({ transfers: [{ address: CREATOR, lamports: '4750000' }, { address: TREASURY, lamports: '250000' }], memo: 'mod:v1:pay:abc', memoProgram: MEMO_PROGRAM, blockhash: '4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi', lastValidBlockHeight: '100' });
  const sig = chain.submit('devnet', wire);
  const parsed = chain.txs.devnet.get(sig) as ParsedTx;
  assert.deepEqual(parsed.transaction.message.instructions.map((i) => i.programId), [SYSTEM_PROGRAM, SYSTEM_PROGRAM, MEMO_PROGRAM], 'no custom programs');
  assert.equal(verifyPayment(parsed, { ...expect, payer: w.address }).ok, true);
  const bad = wire.slice(); bad[5]! ^= 1; // corrupt the signature
  assert.throws(() => chain.submit('devnet', bad), /signature verification failure/);
});

test('release gates: mainnet payments cannot be enabled; devnet needs a treasury; production stays disabled', () => {
  assert.throws(() => loadEnv({ SOLANA_MAINNET_PAYMENTS: 'true' }), (e: { details?: { path: string; message: string }[] }) => /mainnet payments stay disabled/.test(e.details!.map((d) => d.message).join()));
  assert.throws(() => loadEnv({ PAYMENTS_MODE: 'devnet' }), (e: { details?: { path: string }[] }) => e.details!.some((d) => d.path === 'MOD_TREASURY_DEVNET'));
  assert.throws(() => loadEnv({ PAYMENTS_MODE: 'devnet', MOD_TREASURY_DEVNET: TREASURY, NODE_ENV: 'production', DATABASE_URL: 'postgres://x/y' }), (e: { details?: { path: string }[] }) => e.details!.some((d) => d.path === 'PAYMENTS_MODE'));
  assert.throws(() => loadEnv({ MOD_TREASURY_DEVNET: 'seed phrase words here' }), (e: { details?: { path: string }[] }) => e.details!.some((d) => d.path === 'MOD_TREASURY_DEVNET'));
  const ok = loadEnv({ PAYMENTS_MODE: 'devnet', MOD_TREASURY_DEVNET: TREASURY });
  assert.equal(ok.paymentsMode, 'devnet');
  assert.equal(ok.solana.devnetRpcUrl, 'https://api.devnet.solana.com');
});
