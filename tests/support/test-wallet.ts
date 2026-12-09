// A throwaway ed25519 test wallet for Node tests (WebCrypto). Keys exist only in test memory.
import { getBase58Decoder, getTransactionDecoder, getTransactionEncoder } from '@solana/kit';
import { buildTransaction, type TxPlan } from '../../src/client/solana/wallet.ts';

const b58 = getBase58Decoder();
export async function testWallet() {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const address = b58.decode(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
  const sign = async (bytes: Uint8Array) => new Uint8Array(await crypto.subtle.sign('Ed25519', kp.privateKey, new Uint8Array(bytes)));
  return {
    address,
    sign,
    signText: async (text: string) => Buffer.from(await sign(new TextEncoder().encode(text))).toString('base64'),
    /** Builds MOD's standard transaction (same code as the browser) and signs it. Returns wire bytes. */
    async signedTx(plan: Omit<TxPlan, 'payer'>): Promise<Uint8Array> {
      const tx = getTransactionDecoder().decode(buildTransaction({ ...plan, payer: address }));
      const signed = { ...tx, signatures: { ...tx.signatures, [address]: await sign(new Uint8Array(tx.messageBytes)) } };
      return new Uint8Array(getTransactionEncoder().encode(signed as never));
    },
  };
}
export type TestWallet = Awaited<ReturnType<typeof testWallet>>;
