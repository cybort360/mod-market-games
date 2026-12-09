import { test, expect, type Browser, type Page } from '@playwright/test';
import { generateKeyPairSync } from 'node:crypto';
import { templates } from '../../src/spec/templates.ts';

// Solana layer in the browser: Wallet Standard discovery, challenge signing, wallet sign-in,
// provenance memo, a devnet tip with full disclosure, cancellation in the review dialog and in the wallet.
// The wallet is a TEST wallet injected into the page (keys live only in the test); the RPC is a local MOCK.
test.skip(!process.env.E2E_DATABASE_URL, 'Solana features require PostgreSQL (set E2E_DATABASE_URL)');
const RPC = `http://127.0.0.1:${Number(process.env.E2E_SOLANA_PORT ?? 3200) + 1}/devnet`;
const TREASURY = 'GokivDYuQXPZCWRkwMhdH2h91KpDQXBEmpgBgs55bnpH';
const stamp = Date.now().toString(36);

/** Runs in the page: registers a Wallet Standard wallet backed by a WebCrypto Ed25519 key. */
function injectWallet({ pkcs8, rpc }: { pkcs8: number[]; rpc: string }) {
  const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const b58 = (bytes: Uint8Array) => { let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b); let s = ''; while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; } for (const b of bytes) { if (b !== 0) break; s = '1' + s; } return s; };
  const ready = (async () => {
    const key = await crypto.subtle.importKey('pkcs8', new Uint8Array(pkcs8), { name: 'Ed25519' }, true, ['sign']);
    const jwk = await crypto.subtle.exportKey('jwk', key);
    const pub = Uint8Array.from(atob(jwk.x!.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    return { key, pub, address: b58(pub) };
  })();
  const sign = async (m: Uint8Array) => new Uint8Array(await crypto.subtle.sign('Ed25519', (await ready).key, new Uint8Array(m)));
  const w = window as unknown as { __walletReject?: boolean; __walletSigned?: string[] };
  w.__walletSigned = [];
  const reject = () => { if (w.__walletReject) throw new Error('User rejected the request.'); };
  void ready.then(({ pub, address }) => {
    const account = { address, publicKey: pub, chains: ['solana:devnet'], features: ['solana:signMessage', 'solana:signAndSendTransaction'] };
    const wallet = {
      version: '1.0.0', name: 'MOD Test Wallet', icon: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E', chains: ['solana:devnet'], accounts: [account],
      features: {
        'standard:connect': { version: '1.0.0', connect: async () => ({ accounts: [account] }) },
        'standard:events': { version: '1.0.0', on: () => () => {} },
        'solana:signMessage': { version: '1.1.0', signMessage: async ({ message }: { message: Uint8Array }) => { reject(); w.__walletSigned!.push(new TextDecoder().decode(message)); return [{ signedMessage: message, signature: await sign(message) }]; } },
        'solana:signAndSendTransaction': {
          version: '1.0.0', supportedTransactionVersions: ['legacy', 0],
          signAndSendTransaction: async ({ transaction, chain }: { transaction: Uint8Array; chain: string }) => {
            reject();
            if (chain !== 'solana:devnet') throw new Error(`refusing chain ${chain}`);
            const tx = new Uint8Array(transaction); const n = tx[0]!; const msg = tx.slice(1 + 64 * n);
            const sig = await sign(msg); tx.set(sig, 1);
            const r = await (await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'sendTransaction', params: [btoa(String.fromCharCode(...tx)), { encoding: 'base64' }] }) })).json();
            if (r.error) throw new Error(r.error.message);
            return [{ signature: sig }];
          },
        },
      },
    };
    const register = (api: { register: (w: unknown) => void }) => api.register(wallet);
    window.addEventListener('wallet-standard:app-ready', (e) => register((e as CustomEvent).detail));
    window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: register }));
  });
}

async function newUser(browser: Browser, name: string) {
  // bypassCSP: real wallets submit transactions from their extension context, which MOD's page CSP does not govern.
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, bypassCSP: true });
  const pkcs8 = [...generateKeyPairSync('ed25519').privateKey.export({ format: 'der', type: 'pkcs8' })];
  await ctx.addInitScript(injectWallet, { pkcs8, rpc: RPC });
  const page = await ctx.newPage();
  page.on('dialog', (d) => void d.accept());
  await page.goto('/mod/signup');
  const f = page.locator('#register');
  await f.getByLabel('Display name').fill(name);
  await f.getByLabel('Email').fill(`${name.toLowerCase()}-${stamp}@example.com`);
  await f.getByLabel(/Password/).fill('a-long-enough-password');
  await f.getByRole('button', { name: 'Create account' }).click();
  await expect(page.locator('#account-link .acct-name')).toHaveText(name);
  return { ctx, page };
}
async function linkWallet(page: Page) {
  await page.goto('/mod/me#settings');
  await page.getByTestId('wallet-link').click();
  await page.getByRole('button', { name: 'MOD Test Wallet' }).click();
  await expect(page.getByTestId('wallet-linked')).toBeVisible();
  const signed = await page.evaluate(() => (window as unknown as { __walletSigned: string[] }).__walletSigned);
  expect(signed[0]).toMatch(/wants you to sign in with your Solana account:/);
  expect(signed[0]).toContain('This does not authorize any transaction or payment.');
  return (await page.getByTestId('wallet-linked').locator('code').innerText()).trim();
}

test('wallet link + sign-in, provenance memo, devnet tip with disclosure, and cancellation paths', async ({ browser }) => {
  // ---- Creator: link wallet, publish, record provenance ----
  const creator = await newUser(browser, 'ChainCreator');
  const cp = creator.page;
  const creatorWallet = await linkWallet(cp);
  const game = await (await cp.request.post('/api/games', { data: { spec: { ...templates[1], title: `Chain Run ${stamp}` }, visibility: 'public' } })).json();
  await cp.goto(`/mod/g/${game.slug}`);
  const onchain = cp.getByTestId('onchain');
  await expect(onchain.getByTestId('influence')).toContainText('Solana trending-pool liquidity');
  await expect(onchain.getByTestId('provenance')).toContainText('No version has been anchored');
  await onchain.locator('#oc-prov').click();
  const review = cp.getByTestId('tx-review');
  await expect(review).toContainText('Solana devnet');
  await expect(review).toContainText(`mod:v1:pub:${game.currentVersion}:`);
  await expect(review).toContainText('MOD feenone');
  await cp.getByTestId('tx-approve').click();
  await cp.getByRole('button', { name: 'MOD Test Wallet' }).click();
  await expect(onchain.getByTestId('provenance')).toContainText('devnet tx', { timeout: 15_000 });
  await expect(onchain.getByTestId('provenance')).toContainText(creatorWallet.slice(0, 4));

  // ---- Player: link wallet, tip with full disclosure; cancel in dialog; reject in wallet; then pay ----
  const player = await newUser(browser, 'ChainPlayer');
  const pp = player.page;
  const playerWallet = await linkWallet(pp);
  const handle = game.owner.handle as string;
  await pp.goto(`/mod/u/${handle}`);
  await expect(pp.getByTestId('creator-wallet')).toContainText(creatorWallet);
  await pp.getByTestId('tip-devnet').click();
  const r = pp.getByTestId('tx-review');
  await expect(r).toContainText('Solana devnet');
  await expect(r).toContainText(playerWallet);
  await expect(r).toContainText(new RegExp(`To creator \\(95%\\)0\\.00475 SOL\\s*${creatorWallet}`));
  await expect(r).toContainText(new RegExp(`MOD platform fee \\(5%\\)0\\.00025 SOL\\s*${TREASURY}`));
  await expect(r.getByTestId('tx-total')).toHaveText('0.005 SOL');
  await expect(r).toContainText('network fee (paid by you');
  await pp.getByTestId('tx-cancel').click();
  await expect(pp.locator('#p-note')).toContainText('Payment cancelled — nothing was signed or sent.');
  await pp.evaluate(() => { (window as unknown as { __walletReject: boolean }).__walletReject = true; });
  await pp.getByTestId('tip-devnet').click();
  await pp.getByTestId('tx-approve').click();
  await pp.getByRole('button', { name: 'MOD Test Wallet' }).click();
  await expect(pp.locator('#p-note')).toContainText('Cancelled in your wallet');
  await pp.evaluate(() => { (window as unknown as { __walletReject: boolean }).__walletReject = false; });
  await pp.getByTestId('tip-devnet').click();
  await pp.getByTestId('tx-approve').click();
  await expect(pp.locator('#p-note')).toContainText('Verified on devnet (', { timeout: 20_000 });

  // ---- Creator sees the verified devnet earning ----
  await cp.goto('/mod/dashboard');
  await expect(cp.getByTestId('earnings')).toContainText('DEVNET');
  await expect(cp.getByTestId('earnings')).toContainText('0.005 SOL');
  await expect(cp.getByTestId('earnings')).toContainText('$4.75');

  // ---- Wallet sign-in (fresh session, same browser wallet) ----
  await cp.goto('/mod/account');
  await cp.locator('#logout').click();
  await cp.waitForURL(/\/mod$/);
  await cp.goto('/mod/account');
  await cp.getByTestId('wallet-login').click();
  await cp.getByRole('button', { name: 'MOD Test Wallet' }).click();
  await cp.waitForURL(/\/mod\/me$/);
  await expect(cp.locator('#account-link .acct-name')).toHaveText('ChainCreator');
  for (const c of [creator, player]) await c.ctx.close();
});

test('no wallet installed, and a transaction that fails on-chain, are both reported without recording anything', async ({ browser }) => {
  // A browser with no Wallet Standard wallet at all (disconnected / not installed).
  const bare = await browser.newContext();
  const bp = await bare.newPage();
  await bp.goto('/mod/signup');
  const f = bp.locator('#register');
  await f.getByLabel('Display name').fill('NoWallet');
  await f.getByLabel('Email').fill(`nowallet-${stamp}@example.com`);
  await f.getByLabel(/Password/).fill('a-long-enough-password');
  await f.getByRole('button', { name: 'Create account' }).click();
  await expect(bp.locator('#account-link .acct-name')).toHaveText('NoWallet');
  await bp.goto('/mod/me#settings');
  await bp.getByTestId('wallet-link').click();
  await expect(bp.getByTestId('wallet-panel')).toContainText('No Solana wallet detected');
  await expect(bp.getByTestId('wallet-panel')).toContainText('A wallet is optional');
  await bare.close();

  // A wallet user whose provenance transaction fails on-chain.
  const creator = await newUser(browser, 'FailCreator');
  const cp = creator.page;
  await linkWallet(cp);
  const game = await (await cp.request.post('/api/games', { data: { spec: { ...templates[0], title: `Fail Run ${stamp}` }, visibility: 'public' } })).json();
  await cp.goto(`/mod/g/${game.slug}`);
  await fetch(`${RPC}/__control`, { method: 'POST', body: JSON.stringify({ failNext: true }) });
  await cp.getByTestId('onchain').locator('#oc-prov').click();
  await cp.getByTestId('tx-approve').click();
  await cp.getByRole('button', { name: 'MOD Test Wallet' }).click();
  await expect(cp.locator('#oc-note')).toContainText('Transaction failed on-chain', { timeout: 15_000 });
  await expect(cp.getByTestId('provenance')).toContainText('No version has been anchored');
  await creator.ctx.close();
});
