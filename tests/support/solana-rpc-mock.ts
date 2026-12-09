// A local, in-memory stand-in for Solana JSON-RPC used by integration and browser tests.
// It is a MOCK: no consensus, no balances, no fees. It does decode real wire transactions with
// @solana/kit, verifies every required ed25519 signature, and returns results in the jsonParsed
// shape observed from api.devnet.solana.com (see docs/SOLANA.md). Two clusters: /devnet and /mainnet.
//
// Usage: import { startMockRpc } … or run `node tests/support/solana-rpc-mock.ts <port>`.
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { getBase58Decoder, getBase58Encoder, getBase64Encoder, getCompiledTransactionMessageDecoder, getTransactionDecoder } from '@solana/kit';
import { verifyWalletSignature } from '../../src/solana/siws.ts';
import { MEMO_PROGRAMS, SYSTEM_PROGRAM } from '../../src/solana/verify.ts';

type Cluster = 'devnet' | 'mainnet';
const b58d = getBase58Decoder(), b58e = getBase58Encoder(), b64e = getBase64Encoder();

export interface MockAccount { owner: string; executable?: boolean; lamports?: number; data?: unknown }
export function createMockChain() {
  const txs: Record<Cluster, Map<string, unknown>> = { devnet: new Map(), mainnet: new Map() };
  const accounts: Record<Cluster, Map<string, MockAccount>> = { devnet: new Map(), mainnet: new Map() };
  let slot = 400_000_000, failNext = false, hideNext = 0;
  const blockhash = () => b58d.decode(randomBytes(32));

  /** Decodes, signature-checks and "executes" a wire transaction. Returns its base58 signature. */
  function submit(cluster: Cluster, wire: Uint8Array): string {
    const tx = getTransactionDecoder().decode(wire);
    const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes) as unknown as { header: { numSignerAccounts: number; numReadonlySignerAccounts: number; numReadonlyNonSignerAccounts: number }; staticAccounts: string[]; instructions: { programAddressIndex: number; accountIndices?: number[]; data?: Uint8Array }[] };
    const keys = msg.staticAccounts, nSig = msg.header.numSignerAccounts;
    const sigs = Object.entries(tx.signatures) as [string, Uint8Array | null][];
    for (const [addr, sig] of sigs) {
      if (!sig) throw Object.assign(new Error(`Transaction missing signature for ${addr}`), { code: -32003 });
      if (!verifyWalletSignature(addr, new Uint8Array(tx.messageBytes), new Uint8Array(sig))) throw Object.assign(new Error('Transaction signature verification failure'), { code: -32003 });
    }
    const signature = b58d.decode(sigs[0]![1]!);
    const instructions = msg.instructions.map((ix) => {
      const programId = keys[ix.programAddressIndex]!, accts = (ix.accountIndices ?? []).map((i) => keys[i]!), data = new Uint8Array(ix.data ?? []);
      if (programId === SYSTEM_PROGRAM && data.length === 12 && new DataView(data.buffer, data.byteOffset).getUint32(0, true) === 2)
        return { program: 'system', programId, parsed: { type: 'transfer', info: { source: accts[0], destination: accts[1], lamports: Number(new DataView(data.buffer, data.byteOffset).getBigUint64(4, true)) } }, stackHeight: null };
      if ((MEMO_PROGRAMS as readonly string[]).includes(programId)) return { program: 'spl-memo', programId, parsed: new TextDecoder().decode(data), stackHeight: null };
      return { programId, accounts: accts, data: b58d.decode(data), stackHeight: null };
    });
    const err = failNext ? { InstructionError: [0, { Custom: 1 }] } : null;
    failNext = false;
    const record = {
      slot: ++slot, blockTime: Math.floor(Date.now() / 1000), version: 0,
      meta: { err, fee: 5000, preBalances: keys.map(() => 0), postBalances: keys.map(() => 0), status: err ? { Err: err } : { Ok: null }, logMessages: [] },
      transaction: { signatures: [signature], message: { accountKeys: keys.map((k, i) => ({ pubkey: k, signer: i < nSig, writable: i < nSig - msg.header.numReadonlySignerAccounts || (i >= nSig && i < keys.length - msg.header.numReadonlyNonSignerAccounts), source: 'transaction' })), instructions, recentBlockhash: 'x' } },
    };
    if (txs[cluster].has(signature)) return signature;
    txs[cluster].set(signature, record);
    return signature;
  }

  function call(cluster: Cluster, method: string, params: unknown[]): unknown {
    switch (method) {
      case 'getLatestBlockhash': return { context: { slot }, value: { blockhash: blockhash(), lastValidBlockHeight: slot + 150 } };
      case 'getTransaction': { if (hideNext > 0) { hideNext--; return null; } return txs[cluster].get(String(params[0])) ?? null; }
      case 'getAccountInfo': { const a = accounts[cluster].get(String(params[0])); return { context: { slot }, value: a ? { owner: a.owner, executable: a.executable ?? false, lamports: a.lamports ?? 1_000_000, data: a.data ?? ['', 'base64'], rentEpoch: 0, space: 0 } : null }; }
      case 'sendTransaction': return submit(cluster, new Uint8Array(b64e.encode(String(params[0]))));
      case 'getSignatureStatuses': return { context: { slot }, value: (params[0] as string[]).map((s) => { const t = txs[cluster].get(s) as { slot: number; meta: { err: unknown } } | undefined; return t ? { slot: t.slot, confirmations: null, err: t.meta.err, confirmationStatus: 'confirmed' } : null; }) };
      case 'getSlot': return slot;
      default: throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
    }
  }
  return {
    txs, accounts, call, submit,
    failNextTransaction() { failNext = true; },
    /** The next N getTransaction calls return null (simulates "not yet confirmed"). */
    hideNextLookups(n: number) { hideNext = n; },
    decodeBase58: (s: string) => new Uint8Array(b58e.encode(s)),
  };
}
export type MockChain = ReturnType<typeof createMockChain>;

export async function startMockRpc(port = 0) {
  const chain = createMockChain();
  const server = http.createServer(async (req, res) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, solana-client', 'access-control-allow-methods': 'POST, OPTIONS' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return; }
    if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json', ...cors }).end('{"mock":"solana-rpc"}'); return; }
    const cluster: Cluster = req.url?.startsWith('/mainnet') ? 'mainnet' : 'devnet';
    let body = '';
    for await (const c of req) body += c;
    // Test control channel: register accounts / toggle failures (not part of Solana RPC).
    if (req.url?.endsWith('/__control')) {
      const b = JSON.parse(body) as { account?: { address: string } & MockAccount; failNext?: boolean; hide?: number };
      if (b.account) chain.accounts[cluster].set(b.account.address, b.account);
      if (b.failNext) chain.failNextTransaction();
      if (b.hide) chain.hideNextLookups(b.hide);
      res.writeHead(200, { 'content-type': 'application/json', ...cors }).end('{"ok":true}');
      return;
    }
    const rq = JSON.parse(body) as { id: unknown; method: string; params?: unknown[] };
    let out: unknown;
    try { out = { jsonrpc: '2.0', id: rq.id, result: chain.call(cluster, rq.method, rq.params ?? []) }; }
    catch (e) { out = { jsonrpc: '2.0', id: rq.id, error: { code: (e as { code?: number }).code ?? -32000, message: (e as Error).message } }; }
    res.writeHead(200, { 'content-type': 'application/json', ...cors }).end(JSON.stringify(out));
  });
  server.listen(port, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const p = (server.address() as { port: number }).port;
  return { chain, url: `http://127.0.0.1:${p}`, devnet: `http://127.0.0.1:${p}/devnet`, mainnet: `http://127.0.0.1:${p}/mainnet`, close: () => new Promise<void>((r) => server.close(() => r())) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const m = await startMockRpc(Number(process.argv[2] ?? 8899));
  process.stdout.write(`mock solana rpc at ${m.url} (devnet: ${m.devnet}, mainnet: ${m.mainnet})\n`);
}
