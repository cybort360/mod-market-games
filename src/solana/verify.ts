// Pure verification of Solana transactions returned by `getTransaction(sig, {encoding:'jsonParsed'})`.
// Shapes confirmed against real devnet responses (see docs/SOLANA.md §Verification).
import { decodeBase58 } from './siws.ts';

export const SYSTEM_PROGRAM = '11111111111111111111111111111111';
export const MEMO_PROGRAMS = ['MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', 'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo', 'Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH'] as const;
/** Default memo program for transactions MOD builds (SPL Memo v2, deployed on devnet and mainnet-beta). */
export const MEMO_PROGRAM = MEMO_PROGRAMS[0];

type Big = number | bigint | string;
export interface ParsedIx { program?: string; programId?: string; parsed?: unknown; accounts?: string[]; data?: string }
export interface ParsedTx {
  slot: Big; blockTime?: Big | null;
  meta: { err: unknown; fee?: Big } | null;
  transaction: { message: { accountKeys: { pubkey: string; signer: boolean; writable?: boolean }[]; instructions: ParsedIx[] }; signatures?: string[] };
}
export interface Transfer { source: string; destination: string; lamports: bigint }
const big = (x: Big) => BigInt(typeof x === 'string' ? x.replace(/n$/, '') : x);

/** System transfers in the transaction: parsed form, or decoded from raw data (u32 LE index 2, u64 LE lamports). */
export function transfers(tx: ParsedTx): Transfer[] {
  const out: Transfer[] = [];
  for (const ix of tx.transaction.message.instructions) {
    if (ix.programId !== SYSTEM_PROGRAM && ix.program !== 'system') continue;
    const p = ix.parsed as { type?: string; info?: { source?: string; destination?: string; lamports?: Big } } | undefined;
    if (p && typeof p === 'object' && p.type === 'transfer' && p.info?.source && p.info.destination && p.info.lamports !== undefined) {
      out.push({ source: p.info.source, destination: p.info.destination, lamports: big(p.info.lamports) });
    } else if (ix.data && ix.accounts?.length === 2) {
      const d = decodeBase58(ix.data);
      if (d.length === 12 && new DataView(d.buffer, d.byteOffset).getUint32(0, true) === 2)
        out.push({ source: ix.accounts[0]!, destination: ix.accounts[1]!, lamports: new DataView(d.buffer, d.byteOffset).getBigUint64(4, true) });
    }
  }
  return out;
}

export function memos(tx: ParsedTx): string[] {
  return tx.transaction.message.instructions.flatMap((ix) => {
    if (!(MEMO_PROGRAMS as readonly string[]).includes(ix.programId ?? '') && ix.program !== 'spl-memo') return [];
    if (typeof ix.parsed === 'string') return [ix.parsed];
    if (ix.data) { try { return [new TextDecoder('utf-8', { fatal: true }).decode(decodeBase58(ix.data))]; } catch { return []; } }
    return [];
  });
}

export const signers = (tx: ParsedTx) => tx.transaction.message.accountKeys.filter((k) => k.signer).map((k) => k.pubkey);
export const feePayer = (tx: ParsedTx) => tx.transaction.message.accountKeys[0]?.pubkey ?? null;

export interface PaymentExpectation { payer: string; memo: string; recipients: { address: string; lamports: bigint }[]; notBefore?: number; notAfter?: number }

/** Accepts only a successful transaction from the expected payer with exactly the expected transfers and memo. */
export function verifyPayment(tx: ParsedTx | null, e: PaymentExpectation): { ok: true; slot: bigint } | { ok: false; reasons: string[] } {
  if (!tx) return { ok: false, reasons: ['Transaction not found on this network (not sent, not yet confirmed, cancelled, or sent to a different cluster)'] };
  const reasons: string[] = [];
  if (tx.meta?.err) reasons.push(`Transaction failed on-chain: ${JSON.stringify(tx.meta.err, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))}`);
  if (feePayer(tx) !== e.payer) reasons.push('Fee payer is not the wallet linked to your account');
  if (!signers(tx).includes(e.payer)) reasons.push('Your linked wallet did not sign the transaction');
  if (!memos(tx).includes(e.memo)) reasons.push('Payment memo does not match this payment intent');
  const ts = transfers(tx);
  for (const r of e.recipients) {
    const got = ts.filter((t) => t.source === e.payer && t.destination === r.address).reduce((a, t) => a + t.lamports, 0n);
    if (got !== r.lamports) reasons.push(`Expected ${r.lamports} lamports to ${r.address}, found ${got}`);
  }
  const extra = ts.filter((t) => t.source === e.payer && !e.recipients.some((r) => r.address === t.destination));
  if (extra.length) reasons.push('Transaction contains unexpected transfers from your wallet');
  if (tx.blockTime !== null && tx.blockTime !== undefined) {
    const t = Number(big(tx.blockTime)) * 1000;
    if ((e.notBefore && t < e.notBefore - 120_000) || (e.notAfter && t > e.notAfter)) reasons.push('Transaction time is outside the payment window');
  }
  return reasons.length ? { ok: false, reasons } : { ok: true, slot: big(tx.slot) };
}

/** Memo-only attestation/provenance transactions: signed by `signer`, successful, with the exact memo. */
export function verifyMemoTx(tx: ParsedTx | null, e: { signer: string; memo: string }): { ok: true; slot: bigint } | { ok: false; reasons: string[] } {
  if (!tx) return { ok: false, reasons: ['Transaction not found on this network'] };
  const reasons: string[] = [];
  if (tx.meta?.err) reasons.push('Transaction failed on-chain');
  if (!signers(tx).includes(e.signer)) reasons.push('Transaction was not signed by your linked wallet');
  if (!memos(tx).includes(e.memo)) reasons.push('Memo does not match the expected record');
  return reasons.length ? { ok: false, reasons } : { ok: true, slot: big(tx.slot) };
}

/** Splits lamports so that creator + platform = total; creator share rounded down. */
export function splitLamports(total: bigint, creatorShare: number): { creator: bigint; platform: bigint } {
  const creator = (total * BigInt(Math.round(creatorShare * 10_000))) / 10_000n;
  return { creator, platform: total - creator };
}
