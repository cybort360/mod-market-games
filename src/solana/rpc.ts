import { address, createSolanaRpc } from '@solana/kit';
import { AppError } from '../platform/errors.ts';
import type { ParsedTx } from './verify.ts';

/** Read-only Solana RPC access used for server-side verification. No signing keys exist server-side. */
const redact = (t: string) => t.replace(/https?:\/\/[^\s"']+/g, '[rpc-url]');
export function createChainReader(o: { devnetUrl: string; mainnetUrl: string; log?: import('../platform/logger.ts').Logger }) {
  const rpcs = { devnet: createSolanaRpc(o.devnetUrl), 'mainnet-beta': createSolanaRpc(o.mainnetUrl) };
  const wrap = async <T>(fn: () => Promise<T>): Promise<T> => {
    // Never echo upstream error text: hosted RPC URLs often embed API keys. Log the redacted reason only.
    try { return await fn(); } catch (e) { o.log?.warn('solana.rpc.failed', { reason: redact(String((e as Error).message)).slice(0, 200) }); throw new AppError('UPSTREAM_UNAVAILABLE', 'Solana RPC is unavailable right now; try again shortly'); }
  };
  return {
    async transaction(cluster: 'devnet' | 'mainnet-beta', signature: string): Promise<ParsedTx | null> {
      return wrap(async () => (await rpcs[cluster].getTransaction(signature as never, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }).send()) as unknown as ParsedTx | null);
    },
    async account(cluster: 'devnet' | 'mainnet-beta', addr: string) {
      return wrap(async () => (await rpcs[cluster].getAccountInfo(address(addr), { encoding: 'jsonParsed' }).send()).value as unknown as { owner: string; executable: boolean; data: unknown } | null);
    },
    async blockhash(cluster: 'devnet') {
      return wrap(async () => { const v = (await rpcs[cluster].getLatestBlockhash({ commitment: 'confirmed' }).send()).value; return { blockhash: v.blockhash as string, lastValidBlockHeight: v.lastValidBlockHeight.toString() }; });
    },
  };
}
export type ChainReader = ReturnType<typeof createChainReader>;
