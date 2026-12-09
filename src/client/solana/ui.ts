// UI for the optional Solana layer. Loaded lazily (its own chunk) so players who never touch
// a wallet never download it. Every transaction is described in full before the wallet is asked.
import type { Wallet, WalletAccount } from '@wallet-standard/base';
import { I, icon } from '../icons.ts';
import { api, ApiError, type PaymentIntent } from '../api.ts';
import { esc, h } from '../ui.ts';
import { buildTransaction, connect, onWalletsChanged, signAndSend, signText, solanaWallets } from './wallet.ts';

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const sol = (lamports: string | number | bigint) => (Number(lamports) / 1e9).toLocaleString(undefined, { maximumFractionDigits: 9 });
export const explorerAddr = (a: string, cluster = 'devnet') => `https://explorer.solana.com/address/${a}${cluster === 'devnet' ? '?cluster=devnet' : ''}`;
const errText = (e: unknown) => { const m = e instanceof Error ? e.message : String(e); return /reject|cancel|denied|declined/i.test(m) ? 'Cancelled in your wallet — nothing was signed or sent.' : m; };

/** Lets the user pick a Wallet Standard wallet (resolves when one is chosen). */
function pickWallet(host: HTMLElement): Promise<Wallet> {
  return new Promise((resolve, reject) => {
    const render = () => {
      const ws = solanaWallets();
      host.innerHTML = ws.length
        ? `<div class="row" data-testid="wallet-list">${ws.map((w, i) => `<button class="secondary" data-wallet="${i}">${w.icon ? `<img src="${esc(w.icon)}" alt="" width="16" height="16"> ` : ''}${esc(w.name)}</button>`).join('')}<button class="secondary small" data-wallet-cancel>Cancel</button></div>`
        : '<div class="notice">No Solana wallet detected. Install a Wallet Standard wallet (for example Phantom, Solflare or Backpack), switch it to <b>devnet</b>, and reload. A wallet is optional — everything else on MOD works without one.</div><button class="secondary small" data-wallet-cancel>Close</button>';
      host.querySelectorAll<HTMLButtonElement>('[data-wallet]').forEach((b) => (b.onclick = () => { off(); resolve(ws[Number(b.dataset.wallet)]!); }));
      host.querySelector<HTMLButtonElement>('[data-wallet-cancel]')!.onclick = () => { off(); host.innerHTML = ''; reject(new Error('cancelled')); };
    };
    const off = onWalletsChanged(render);
    render();
  });
}

let session: { wallet: Wallet; account: WalletAccount } | null = null;
async function ensureWallet(host: HTMLElement, mustBe?: string): Promise<{ wallet: Wallet; account: WalletAccount }> {
  if (!session || (mustBe && session.account.address !== mustBe)) {
    const wallet = await pickWallet(host);
    host.innerHTML = '<small class="muted">Waiting for the wallet…</small>';
    session = { wallet, account: await connect(wallet) };
  }
  if (mustBe && session.account.address !== mustBe) { const got = session.account.address; session = null; throw new Error(`Switch your wallet to the linked account ${short(mustBe)} (it shared ${short(got)}).`); }
  return session;
}

/** Shows exactly what will be signed and returns true only on explicit approval. */
function review(title: string, rows: [string, string][], extra = ''): Promise<boolean> {
  return new Promise((resolve) => {
    const o = document.createElement('div');
    o.className = 'overlay ws-modal'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', title);
    o.innerHTML = `<div class="panel stack" data-testid="tx-review" style="max-width:560px"><h3>${esc(title)}</h3><table class="scoretable"><tbody>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join('')}</tbody></table>${extra}<div class="row"><button data-ok data-testid="tx-approve">Continue to wallet</button><button class="secondary" data-no data-testid="tx-cancel">Cancel</button></div></div>`;
    document.body.append(o);
    const done = (v: boolean) => { o.remove(); resolve(v); };
    h<HTMLButtonElement>(o, '[data-ok]').onclick = () => done(true);
    h<HTMLButtonElement>(o, '[data-no]').onclick = () => done(false);
  });
}
const addrCell = (a: string) => `<a href="${explorerAddr(a)}" target="_blank" rel="noreferrer"><code>${esc(a)}</code></a>`;

// ---- Identity ------------------------------------------------------------------------------
/** Profile panel: link / unlink a wallet with a signed, single-use server challenge. */
export async function walletPanel(el: HTMLElement): Promise<void> {
  const { wallet } = await api.myWallet();
  el.innerHTML = `<div class="kicker">Solana wallet (optional)</div>${wallet
    ? `<p data-testid="wallet-linked">Linked: ${addrCell(wallet.address)} <small class="muted">since ${esc(wallet.linkedAt.slice(0, 10))} · verified by signature</small></p><div class="row"><button class="secondary small" id="w-unlink">Unlink wallet</button></div>`
    : '<p class="muted">Link a Solana wallet to sign in with it, receive devnet tips and sales, record publication provenance and anchor achievement attestations. Linking only signs a text message — never a transaction — and MOD never asks for your seed phrase or private key.</p><button id="w-link" data-testid="wallet-link">Link a wallet</button>'}
    <div id="w-host"></div><div id="w-note" role="status" hidden></div>`;
  const note = (t: string, bad = false) => { const n = h(el, '#w-note'); n.hidden = false; n.className = `notice ${bad ? 'error' : 'good'}`; n.textContent = t; };
  el.querySelector<HTMLButtonElement>('#w-unlink')?.addEventListener('click', async () => { await api.walletUnlink(); session = null; await walletPanel(el); });
  el.querySelector<HTMLButtonElement>('#w-link')?.addEventListener('click', async () => {
    try {
      const { wallet: w, account } = await ensureWallet(h(el, '#w-host'));
      const c = await api.walletChallenge('link', account.address);
      const sig = await signText(w, account, c.message);
      await api.walletLink(c.nonce, account.address, sig);
      await walletPanel(el);
    } catch (e) { if ((e as Error).message !== 'cancelled') note(errText(e), true); }
  });
}

/** Account page: sign in with a wallet already linked to a MOD account. */
export function walletLogin(el: HTMLElement): void {
  el.innerHTML = '<h2>Sign in with Solana</h2><p class="muted">For accounts that already linked a wallet. You sign a one-time text challenge (expires in 5 minutes); no transaction, no fee.</p><button class="secondary" id="w-login" data-testid="wallet-login">Sign in with wallet</button><div id="w-host"></div><div class="notice" role="status" hidden></div>';
  h<HTMLButtonElement>(el, '#w-login').onclick = async () => {
    const n = h(el, '[role=status]');
    try {
      const { wallet, account } = await ensureWallet(h(el, '#w-host'));
      const c = await api.walletChallenge('login', account.address);
      await api.walletLogin(c.nonce, account.address, await signText(wallet, account, c.message));
      location.href = '/mod/me';
    } catch (e) { if ((e as Error).message !== 'cancelled') { n.hidden = false; n.className = 'notice error'; n.textContent = errText(e); } }
  };
}

// ---- Transactions -------------------------------------------------------------------------
async function sendMemoTx(host: HTMLElement, signer: string, memo: string, memoProgram: string): Promise<string> {
  const { wallet, account } = await ensureWallet(host, signer);
  const bh = await api.blockhash();
  return signAndSend(wallet, account, buildTransaction({ payer: signer, transfers: [], memo, memoProgram, ...bh }));
}

/** Devnet payment: intent → full disclosure → wallet signs standard transfers → server verifies on devnet. */
export async function pay(host: HTMLElement, body: Parameters<typeof api.createIntent>[0], onNote: (t: string, bad?: boolean) => void): Promise<boolean> {
  let intent: PaymentIntent;
  try { intent = await api.createIntent(body); } catch (e) { onNote(errText(e), true); return false; }
  const ok = await review(`Devnet ${intent.kind === 'tip' ? 'tip' : 'purchase'} — review before signing`, [
    ['Network', '<b>Solana devnet</b> (test network; devnet SOL has no monetary value)'],
    ['From (your wallet)', addrCell(intent.payer)],
    ...intent.recipients.map((r): [string, string] => [r.role === 'creator' ? `To creator (${100 - intent.platformFeePercent}%)` : `MOD platform fee (${intent.platformFeePercent}%)`, `${sol(r.lamports)} SOL ${icon(I.flow, { size: 14, label: 'to' })} ${addrCell(r.address)}`]),
    ['Total', `<b data-testid="tx-total">${sol(intent.totalLamports)} SOL</b> + Solana network fee (paid by you, about 0.000005 SOL)`],
    ['Memo', `<code>${esc(intent.memo)}</code>`],
    ['Expires', esc(new Date(intent.expiresAt).toLocaleTimeString())],
  ], `<small class="muted">${esc(intent.disclosure)}</small>`);
  if (!ok) { await api.cancelIntent(intent.id).catch(() => {}); onNote('Payment cancelled — nothing was signed or sent.'); return false; }
  let signature: string;
  try {
    const { wallet, account } = await ensureWallet(host, intent.payer);
    const bh = await api.blockhash();
    signature = await signAndSend(wallet, account, buildTransaction({ payer: intent.payer, transfers: intent.recipients, memo: intent.memo, memoProgram: intent.memoProgram, ...bh }));
  } catch (e) { await api.cancelIntent(intent.id).catch(() => {}); onNote(errText(e), true); return false; }
  onNote('Sent — verifying the transaction on devnet…');
  for (let i = 0; i < 20; i++) {
    try {
      const r = await api.confirmIntent(intent.id, signature);
      if (r.status === 'confirmed') { onNote(`Verified on devnet (${intent.kind === 'tip' ? 'tip recorded' : 'access granted'}). Transaction ${short(signature)}.`); return true; }
    } catch (e) { onNote(e instanceof ApiError ? e.message : errText(e), true); return false; }
    await new Promise((r) => setTimeout(r, 1500));
  }
  onNote(`Not confirmed yet. Transaction ${signature} — reload later; it will be verified when confirmed.`, true);
  return false;
}

// ---- Game page: on-chain section ------------------------------------------------------------
export async function onchainSection(el: HTMLElement, g: { id: string; versions: { id: string; title: string }[]; integrations: { target: string; label: string; source: string }[]; me: { isOwner: boolean } | null }): Promise<void> {
  const [{ links, provenance }, status] = await Promise.all([api.onchain(g.id), api.solanaStatus()]);
  const solanaInputs = g.integrations.filter((i) => /pool|on-chain|onchain|dex|trending/i.test(`${i.source} ${i.label}`));
  const recorded = new Set(provenance.map((p) => p.versionId));
  el.innerHTML = `<div class="kicker">On Solana</div>
    <div data-testid="influence"><b>How Solana activity shapes this game</b>${solanaInputs.length
      ? `<ul class="log">${solanaInputs.map((i) => `<li>${esc(i.label)} ${icon(I.flow, { size: 14, label: 'sets' })} <code>${esc(i.target)}</code> <small class="muted">${esc(i.source)}</small></li>`).join('')}</ul><small class="muted">On-chain pool activity (via CoinGecko/GeckoTerminal) is read by MOD's server at play time; nothing is written on-chain.</small>`
      : '<p class="muted">This game does not bind Solana on-chain metrics. Creators can bind DEX pool liquidity, volume or trending pools in the studio.</p>'}</div>
    <div data-testid="chain-links"><b>Verified token &amp; pool links</b>${links.length ? `<ul class="log">${links.map((l) => `<li>${esc(l.kind)} <a href="${esc(l.explorer ?? explorerAddr(l.address, l.cluster))}" target="_blank" rel="noreferrer"><code>${esc(short(l.address))}</code></a> <small class="muted">${esc(String(l.details.tokenProgram ?? 'program-owned account'))}${l.details.decimals !== undefined && l.details.decimals !== null ? ` · ${esc(String(l.details.decimals))} decimals` : ''} · verified on ${esc(l.cluster)}</small></li>`).join('')}</ul>` : '<p class="muted">None linked.</p>'}</div>
    <div data-testid="provenance"><b>Publication provenance</b>${provenance.length ? `<ul class="log">${provenance.map((p) => `<li>Version ${esc(p.versionId.slice(0, 8))} · spec <code>${esc(p.specHash.slice(0, 12))}…</code> signed by <code>${esc(short(p.signer))}</code> · <a href="${esc(p.explorer)}" target="_blank" rel="noreferrer"><u>devnet tx</u></a></li>`).join('')}</ul>` : '<p class="muted">No version has been anchored on devnet.</p>'}</div>
    ${g.me?.isOwner ? `<div class="stack" data-testid="onchain-owner"><form id="oc-link" class="row"><select name="kind" aria-label="Link kind"><option value="token">Token mint</option><option value="pool">DEX pool</option></select><input name="address" placeholder="Solana mainnet address" aria-label="Solana address" required><button class="secondary small">Verify &amp; link</button></form>
      ${g.versions.filter((v) => !recorded.has(v.id)).slice(0, 1).map((v) => `<button class="secondary small" id="oc-prov" data-version="${esc(v.id)}">Record provenance for the latest version (devnet)</button>`).join('')}<div id="oc-host"></div></div>` : ''}
    <small class="muted">Payments: ${status.paymentNetwork ? 'devnet demonstrations' : esc(status.paymentsMode)} · mainnet ${esc(status.mainnetPayments)}</small>
    <div id="oc-note" role="status" hidden></div>`;
  const note = (t: string, bad = false) => { const n = h(el, '#oc-note'); n.hidden = false; n.className = `notice ${bad ? 'error' : 'good'}`; n.textContent = t; };
  el.querySelector<HTMLFormElement>('#oc-link')?.addEventListener('submit', async (e) => {
    e.preventDefault(); const d = new FormData(e.target as HTMLFormElement);
    try { await api.addChainLink(g.id, d.get('kind') as 'token' | 'pool', String(d.get('address')).trim()); await onchainSection(el, g); } catch (err) { note(errText(err), true); }
  });
  el.querySelector<HTMLButtonElement>('#oc-prov')?.addEventListener('click', async (e) => {
    const versionId = (e.target as HTMLElement).dataset.version!;
    try {
      const r = await api.provenanceRequest(versionId);
      if (!(await review('Record publication provenance on devnet', [['Network', '<b>Solana devnet</b>'], ['Signer', addrCell(r.signer)], ['Memo', `<code>${esc(r.memo)}</code>`], ['Transfers', 'none'], ['MOD fee', 'none'], ['Network fee', 'paid by you (about 0.000005 devnet SOL)']], `<small class="muted">The memo contains the version id and a SHA-256 of your creator-authored specification only — no market data.</small>`))) return;
      const sig = await sendMemoTx(h(el, '#oc-host'), r.signer, r.memo, r.memoProgram);
      for (let i = 0; i < 10; i++) {
        try { await api.provenanceConfirm(versionId, sig); await onchainSection(el, g); return; }
        catch (err) { if (i === 9 || !(err instanceof ApiError) || !/not sent|not yet confirmed/.test(err.message)) throw err; await new Promise((res) => setTimeout(res, 1500)); }
      }
    } catch (err) { note(errText(err), true); }
  });
}

// ---- Achievement attestations ---------------------------------------------------------------
export function attestButtons(root: HTMLElement): void {
  root.querySelectorAll<HTMLButtonElement>('[data-attest]').forEach((b) => (b.onclick = async () => {
    const cell = b.parentElement!;
    try {
      const a = await api.attest(b.dataset.attest!);
      cell.innerHTML = `<details data-testid="attestation"><summary>${icon(I.done, { size: 14 })} Attested</summary><pre style="white-space:pre-wrap;max-width:420px">${esc(JSON.stringify({ payload: a.payload, signature: a.signature, attestor: a.attestor }, null, 2))}</pre><small class="muted">Signed by MOD's attestor key (ed25519, public key at /api/solana/attestor). ${a.anchored ? 'Anchored on devnet.' : ''}</small>${!a.anchored ? '<button class="secondary small" data-anchor>Anchor hash on devnet</button>' : ''}<div data-host></div></details>`;
      cell.querySelector<HTMLButtonElement>('[data-anchor]')?.addEventListener('click', async () => {
        const me = await api.myWallet();
        if (!me.wallet) { cell.append(Object.assign(document.createElement('small'), { textContent: ' Link a wallet on this page first.' })); return; }
        const memo = a.anchorMemo ?? `mod:v1:att:${a.payloadHash}`;
        const status = await api.solanaStatus();
        if (!(await review('Anchor attestation on devnet', [['Network', '<b>Solana devnet</b>'], ['Signer', addrCell(me.wallet.address)], ['Memo', `<code>${esc(memo)}</code>`], ['Transfers / MOD fee', 'none'], ['Network fee', 'paid by you']]))) return;
        try {
          const sig = await sendMemoTx(h(cell, '[data-host]'), me.wallet.address, memo, status.memoProgram);
          for (let i = 0; i < 10; i++) { try { await api.anchor(a.id, sig); cell.querySelector('[data-anchor]')?.remove(); return; } catch (err) { if (i === 9) throw err; await new Promise((r) => setTimeout(r, 1500)); } }
        } catch (err) { cell.append(Object.assign(document.createElement('small'), { textContent: ` ${errText(err)}` })); }
      });
    } catch (e) { cell.textContent = errText(e); }
  }));
}
