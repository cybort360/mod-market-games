import { createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { getBase58Encoder } from '@solana/kit';

// Sign-In With Solana message (template per the SIWS / CAIP-122 style used by wallet-standard
// `solana:signIn`; we request a plain `solana:signMessage` over this exact text for broad wallet support).
export interface SignInFields {
  domain: string; address: string; statement: string; uri: string; version: '1'; chainId: string;
  nonce: string; issuedAt: string; expirationTime: string; requestId?: string; resources?: string[];
}

export function signInMessage(f: SignInFields): string {
  const lines = [`${f.domain} wants you to sign in with your Solana account:`, f.address, '', f.statement, '', `URI: ${f.uri}`, `Version: ${f.version}`, `Chain ID: ${f.chainId}`, `Nonce: ${f.nonce}`, `Issued At: ${f.issuedAt}`, `Expiration Time: ${f.expirationTime}`];
  if (f.requestId) lines.push(`Request ID: ${f.requestId}`);
  if (f.resources?.length) lines.push('Resources:', ...f.resources.map((r) => `- ${r}`));
  return lines.join('\n');
}

const base58 = getBase58Encoder();
export const isSolanaAddress = (a: string) => { if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return false; try { return base58.encode(a).length === 32; } catch { return false; } };
export const decodeBase58 = (s: string): Uint8Array => new Uint8Array(base58.encode(s));

// DER prefix for an Ed25519 SubjectPublicKeyInfo; a Solana address is the raw 32-byte public key.
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

/** Verifies an ed25519 signature by a Solana address over exact message bytes (server-side, no key material stored). */
export function verifyWalletSignature(address: string, message: Uint8Array, signature: Uint8Array): boolean {
  if (!isSolanaAddress(address) || signature.length !== 64) return false;
  try {
    const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(decodeBase58(address))]), format: 'der', type: 'spki' });
    return cryptoVerify(null, Buffer.from(message), key, Buffer.from(signature));
  } catch { return false; }
}
