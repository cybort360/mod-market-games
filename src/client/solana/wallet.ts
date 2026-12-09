// Browser side of MOD's optional Solana layer. Uses the Wallet Standard (any compliant wallet:
// Phantom, Solflare, Backpack, …). MOD never sees seed phrases or private keys: the wallet signs,
// MOD's server verifies signatures and confirmed transactions.
import { getWallets } from '@wallet-standard/app';
import type { Wallet, WalletAccount } from '@wallet-standard/base';
import {
  address, appendTransactionMessageInstructions, compileTransaction, createNoopSigner, createTransactionMessage,
  getBase58Decoder, getTransactionEncoder, lamports, pipe, setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash,
  type Blockhash,
} from '@solana/kit';
import { getTransferSolInstruction } from '@solana-program/system';
import { getAddMemoInstruction } from '@solana-program/memo';

export const DEVNET = 'solana:devnet' as const;
type Features = Record<string, any>;
const f = (w: Wallet) => w.features as Features;

/** Wallets that can sign messages and send devnet transactions. */
export function solanaWallets(): Wallet[] {
  return getWallets().get().filter((w) => 'standard:connect' in w.features && 'solana:signMessage' in w.features && w.chains.some((c) => c.startsWith('solana:')));
}
export function onWalletsChanged(cb: () => void): () => void { return getWallets().on('register', cb); }

export async function connect(wallet: Wallet): Promise<WalletAccount> {
  const { accounts } = await f(wallet)['standard:connect'].connect() as { accounts: readonly WalletAccount[] };
  const acc = accounts[0] ?? wallet.accounts[0];
  if (!acc) throw new Error('The wallet did not share an account');
  return acc;
}

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
/** Signs a server challenge (plain text, never a transaction). Returns base64 signature. */
export async function signText(wallet: Wallet, account: WalletAccount, text: string): Promise<string> {
  const [out] = await f(wallet)['solana:signMessage'].signMessage({ account, message: new TextEncoder().encode(text) }) as { signature: Uint8Array }[];
  if (!out) throw new Error('Signing was cancelled');
  return b64(out.signature);
}

export interface TxPlan { payer: string; transfers: { address: string; lamports: string }[]; memo: string; memoProgram: string; blockhash: string; lastValidBlockHeight: string }
/** Builds a standard transaction: System Program transfers plus an SPL Memo. No custom programs. */
export function buildTransaction(p: TxPlan): Uint8Array {
  const payer = createNoopSigner(address(p.payer));
  const ixs = [
    ...p.transfers.map((t) => getTransferSolInstruction({ source: payer, destination: address(t.address), amount: lamports(BigInt(t.lamports)) })),
    getAddMemoInstruction({ memo: p.memo }, { programAddress: address(p.memoProgram) }),
  ];
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: p.blockhash as Blockhash, lastValidBlockHeight: BigInt(p.lastValidBlockHeight) }, m),
    (m) => appendTransactionMessageInstructions(ixs, m),
  );
  return new Uint8Array(getTransactionEncoder().encode(compileTransaction(msg)));
}

/** Asks the wallet to sign and send on devnet. Returns the base58 transaction signature. */
export async function signAndSend(wallet: Wallet, account: WalletAccount, tx: Uint8Array): Promise<string> {
  const feat = f(wallet)['solana:signAndSendTransaction'];
  if (!feat) throw new Error('This wallet cannot send transactions (solana:signAndSendTransaction missing)');
  if (!account.chains.includes(DEVNET) && !wallet.chains.includes(DEVNET)) throw new Error('This wallet account does not support Solana devnet');
  const [out] = await feat.signAndSendTransaction({ account, chain: DEVNET, transaction: tx, options: { commitment: 'confirmed' } }) as { signature: Uint8Array }[];
  if (!out) throw new Error('Transaction was cancelled in the wallet');
  return getBase58Decoder().decode(out.signature);
}
