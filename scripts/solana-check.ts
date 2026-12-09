// REAL-network, read-only checks of MOD's Solana integration (no keys, no transactions, no funds).
//   npm run solana:check
// 1. devnet: latest blockhash (what the client uses to build transactions)
// 2. devnet + mainnet-beta: the SPL Memo program MOD uses exists and is executable
// 3. mainnet-beta: chain-link verification on a real SPL mint (USDC) using MOD's own reader
// 4. devnet: recent real memo transactions parsed by MOD's verifier (shape compatibility)
import { address, createSolanaRpc, signature as sig } from '@solana/kit';
import { createChainReader } from '../src/solana/rpc.ts';
import { MEMO_PROGRAM, feePayer, memos, signers, transfers } from '../src/solana/verify.ts';
import { TOKEN_PROGRAMS } from '../src/solana/service.ts';

const devnetUrl = process.env.SOLANA_DEVNET_RPC_URL ?? 'https://api.devnet.solana.com';
const mainnetUrl = process.env.SOLANA_MAINNET_READ_RPC_URL ?? 'https://api.mainnet-beta.solana.com';
const reader = createChainReader({ devnetUrl, mainnetUrl });
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
let failed = 0;
const check = async (name: string, fn: () => Promise<string>) => {
  try { console.log(`✔ ${name}: ${await fn()}`); } catch (e) { failed++; console.log(`✖ ${name}: ${(e as Error).message}`); }
};

await check('devnet latest blockhash', async () => { const b = await reader.blockhash('devnet'); return `${b.blockhash} (valid to height ${b.lastValidBlockHeight})`; });
for (const cluster of ['devnet', 'mainnet-beta'] as const) {
  await check(`${cluster} memo program ${MEMO_PROGRAM}`, async () => { const a = await reader.account(cluster, MEMO_PROGRAM); if (!a?.executable) throw new Error('not found or not executable'); return `executable, owner ${a.owner}`; });
}
await check('mainnet-beta USDC mint verifies as a token link', async () => {
  const a = await reader.account('mainnet-beta', USDC);
  const parsed = (a?.data as { parsed?: { type?: string; info?: { decimals?: number } } })?.parsed;
  if (!a || !(a.owner in TOKEN_PROGRAMS) || parsed?.type !== 'mint') throw new Error('unexpected account');
  return `${TOKEN_PROGRAMS[a.owner as keyof typeof TOKEN_PROGRAMS]} mint, decimals ${parsed.info?.decimals}`;
});
await check('devnet real memo transactions parse with MOD verifier', async () => {
  const rpc = createSolanaRpc(devnetUrl);
  const recent = await rpc.getSignaturesForAddress(address(MEMO_PROGRAM), { limit: 5 }).send();
  let parsedCount = 0;
  for (const r of recent) {
    if (r.err) continue;
    const tx = await reader.transaction('devnet', sig(r.signature));
    if (!tx) continue;
    if (memos(tx).length && feePayer(tx) && signers(tx).length) parsedCount++;
    void transfers(tx);
  }
  if (!parsedCount) throw new Error(`none of ${recent.length} recent transactions parsed`);
  return `${parsedCount}/${recent.length} recent memo transactions parsed (memo, fee payer, signers)`;
});
console.log(failed ? `\n${failed} check(s) failed (public RPCs rate-limit; retry or set SOLANA_*_RPC_URL)` : '\nAll real-network checks passed.');
process.exit(failed ? 1 : 0);
