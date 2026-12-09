# MOD on Solana (v0.8)

Solana is **optional** in MOD. Guests and email accounts can play, create, publish and use the whole community without a wallet. A wallet adds things a database alone can't offer: a portable creator identity, publication provenance anyone can check, attestations a third party can verify, and payments that settle on a public ledger. Each feature below exists because it does one of those jobs. None of them was added to tick a sponsor box.

**What never happens:**
- MOD never asks for a seed phrase or private key.
- The server holds no user signing keys. Wallets sign; MOD's server only verifies.
- No CoinGecko or GeckoTerminal market data is written on-chain.
- No custom on-chain program is deployed. Every transaction MOD builds uses the **System Program** (SOL transfers) and **SPL Memo v2** (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`).
- No token, NFT, land sale, chance-based paid reward or wagering.
- Financial demonstrations run on **devnet only**. Mainnet payments are blocked at startup (§8).

All features require PostgreSQL (migration `0006_solana.sql`). On the JSON file store the `/api/solana/*` and wallet routes return 503 and the UI hides the Solana panels.

**SDKs** (maintained, current):
- `@solana/kit` 8.6: RPC, transaction building and codecs (the successor to web3.js 1.x).
- `@solana-program/system`, `@solana-program/memo`.
- `@wallet-standard/app` with `@solana/wallet-standard-features`: wallet discovery and the `solana:signMessage` and `solana:signAndSendTransaction` features.
- Ed25519 verification on the server uses `node:crypto`.

---

## 1. Integrations and how each is verified

**Legend:**
- **REAL:** run against public Solana RPC (`npm run solana:check`, read-only).
- **MOCK:** run against `tests/support/solana-rpc-mock.ts`, a local stand-in that decodes real wire transactions with `@solana/kit` and checks every ed25519 signature, but has no consensus, balances or fees.
- **FIXTURE:** hand-built objects shaped like real RPC responses.
- **CRYPTO:** real ed25519 keys generated in the test.

| Integration | Implementation | Verified by |
|---|---|---|
| Wallet connection | `src/client/solana/wallet.ts`. Wallet Standard discovery (`getWallets`), `standard:connect`; any compliant wallet (Phantom, Solflare, Backpack, …) | **Browser e2e** with an injected Wallet Standard *test* wallet that uses WebCrypto Ed25519. No third-party wallet extension was tested. |
| Wallet authentication (link and sign-in) | `src/solana/service.ts` `challenge`/`link`/`login`; Sign-In-With-Solana text format (`siws.ts`); server-side ed25519 verification | **CRYPTO** unit tests; **integration** (PostgreSQL + real HTTP server); **browser e2e** |
| Creator identity | `user_wallets` (one wallet per account, one account per wallet); public on `/mod/u/:handle` with an explorer link | integration, e2e |
| Game ↔ token/pool links | `addChainLink`: `getAccountInfo` on **mainnet-beta, read-only**. A token must be an SPL Token or Token-2022 mint; a pool must be an existing, non-executable, program-owned account. | **REAL:** the USDC mint verifies through MOD's own reader. **MOCK:** owner-only, wrong kind, program, missing account. |
| Publication provenance | Memo `mod:v1:pub:<versionId>:<sha256(spec)>` signed by the creator's linked wallet on devnet; the server confirms it with `getTransaction` | **MOCK** (integration + e2e). **REAL:** memo program presence, and MOD's parser on live devnet memo transactions. |
| Achievement attestations | MOD's attestor key signs the canonical JSON of a **replay-verified** challenge score; optional devnet memo anchor `mod:v1:att:<sha256(payload)>` | **CRYPTO** (signature verified with the published key; tampering detected); anchor via **MOCK** |
| Devnet creator tips (95/5) | Payment intent → wallet signs two System transfers + memo → server verifies on devnet → order | **MOCK** (integration + e2e) |
| Devnet marketplace purchases (85/15) | Same flow; grants an entitlement atomically with the order | **MOCK** (integration) |
| On-chain activity → gameplay | GeckoTerminal Solana trending-pool aggregates (via CoinGecko) bound to game parameters | **FIXTURE** unit test (`tests/unit/solana-influence.test.ts`). Live CoinGecko responses remain untested in this build (no API key). |

**A real end-to-end devnet payment has not been run.** The devnet faucet API returns `HTTP 410 Gone` for `requestAirdrop` (observed 2026-12-03), and the web faucet requires a human check, which automation must not bypass. So no wallet could be funded automatically. §9 gives the manual procedure.

## 2. Wallet authentication

1. `POST /api/wallet/challenge {purpose: 'link'|'login', address}`:
   - **Nonce:** 24 random alphanumeric characters (CSPRNG).
   - **Lifetime:** expires after **5 minutes**.
   - **Storage:** stored with the address, purpose, and (for `link`) the requesting account.
   - **Message:** SIWS-format text containing the domain, URI, chain (`devnet`), nonce, and issued and expiry times. It states that it *does not authorize any transaction or payment*.
2. The wallet signs the text with `solana:signMessage`. No transaction is involved.
3. `POST /api/wallet/link` (signed in) or `/api/wallet/login` sends `{nonce, address, signature(base64)}`. The server:
   - Loads the challenge. It rejects an unknown nonce, the wrong purpose, a used challenge (**replay**), an expired challenge, a different address, or a different account (for `link`).
   - Verifies the ed25519 signature over **the stored message**, not text supplied by the client.
   - **Consumes the challenge atomically** (`UPDATE … WHERE used_at IS NULL`), so two concurrent submissions can't both succeed.
   - **Link:** refuses (409) a wallet already linked to another account; re-linking replaces your previous wallet.
   - **Login:** creates a normal session for the linked account. An unlinked wallet is refused with guidance.
4. **Separation:** wallet sign-in only works for accounts that linked a wallet while signed in. Guest gameplay (the `mod_guest` cookie) never touches wallet state. Unlinking takes effect immediately.

Phishing note: the wallet shows the domain in the message. MOD binds the domain to `PUBLIC_ORIGIN`, or to the request host in development. Set `PUBLIC_ORIGIN` in any deployment behind a proxy.

## 3. Transactions MOD asks you to sign

Every transaction is described in a review dialog **before** the wallet is opened. The dialog shows:
- the network (**Solana devnet**, devnet SOL has no monetary value)
- the paying wallet
- each recipient with its amount in SOL and its share
- MOD's platform fee
- the total
- that the Solana network fee is paid by the user
- the memo
- the expiry

Cancelling the dialog cancels the intent. A wallet rejection is reported as "Cancelled in your wallet — nothing was signed or sent." The transaction is built in the browser with `@solana/kit` and sent by the wallet via `solana:signAndSendTransaction` with `chain: 'solana:devnet'`.

| Purpose | Instructions | MOD fee |
|---|---|---|
| Tip | System transfer to the creator (95%) + System transfer to `MOD_TREASURY_DEVNET` (5%) + memo `mod:v1:pay:<intentId>` | 5% |
| Purchase | Same, at 85% / 15% | 15% |
| Provenance | Memo only | none |
| Attestation anchor | Memo only | none |

**Amounts:** prices are in US cents. Devnet lamports = cents × `DEVNET_LAMPORTS_PER_CENT` (default 10,000, so $5 = 0.005 SOL). This is a fixed **demonstration rate**, not a market price; the dialog says so. Lamport splits are integers: the creator share is rounded down and the platform gets the remainder, so they always sum to the total.

## 4. Server-side payment verification and idempotency

`POST /api/payments/intents/:id/confirm {signature}` (only the paying account may confirm):

1. **Settled intent:**
   - Same signature: returns the same order (`idempotent: true`).
   - Different signature: 409.
   - Cancelled: 409.
   - A signature that already settled *another* intent: 409.
2. `getTransaction(signature, {encoding: 'jsonParsed', commitment: 'confirmed'})` on **devnet**:
   - **Not found and the intent hasn't expired:** returns `202 pending`. This covers "not yet confirmed", a transaction sent to another cluster, or a transfer that was never sent.
   - **Not found and the intent has expired:** the intent is marked `expired` and the response is 400.
3. `verifyPayment` (`src/solana/verify.ts`) requires **all** of:
   - `meta.err` is null
   - the fee payer is the linked wallet, and it signed
   - the exact memo is present
   - exactly the expected lamports reached each recipient from the payer
   - no other transfers from the payer
   - a block time within the intent window
4. **Settlement** happens in one SQL transaction:
   - Claim the intent with `UPDATE … WHERE status='pending'`.
   - Insert the `orders` row (`mode='devnet'`, `signature` UNIQUE, `intent_id` UNIQUE, `lamports`).
   - Insert the entitlement for purchases.
   - A database CHECK makes it impossible to store a devnet order without a signature.

Five concurrent confirmations of the same payment produce one order (integration test).

## 5. Provenance

`POST /api/versions/:id/provenance` (owner, linked wallet) returns the memo `mod:v1:pub:<versionId>:<specHash>`:
- `specHash` is SHA-256 over the canonical JSON of the **creator-authored specification**: rules, bindings, art and graph. That's the immutable version row.
- It contains market-object *references*, never market values.

After the creator signs and sends the memo, `…/provenance/confirm {signature}`:
- checks on devnet that the creator's linked wallet signed a successful transaction carrying that exact memo
- stores it once per version (idempotent)

Game pages list each anchored version with its devnet explorer link. Anyone can recompute the hash from `/api/publications/:id`.

## 6. Achievement attestations

`POST /api/scores/:id/attest` (the player who owns the score):
- **Eligibility:** only challenge scores that MOD **replay-verified** on the server qualify. Session scores are self-reported and are never attested.
- **Payload** (`mod.attestation.v1`): player handle, linked wallet if any, game, rules version, challenge id, score id, score, outcome, verification time.
- **Signature:** ed25519 over the canonical JSON by MOD's **attestor key**, published at `GET /api/solana/attestor` (base58). Anyone can verify it offline.
- **Anchoring (optional):** the player can anchor the payload hash with a devnet memo signed by their linked wallet. MOD confirms that the wallet signed it.

The attestor key is a *platform* key, not a user key:
- **Production:** `ATTESTOR_PRIVATE_KEY` (PKCS#8 PEM) is required.
- **Development:** a key is generated once into `.storage/attestor-dev.pem` (mode 0600, git-ignored).

Rotating the key invalidates verification against the new public key. Publish old keys if you rotate.

## 7. How Solana activity shapes games

These market objects read Solana on-chain activity through CoinGecko's GeckoTerminal endpoints, on MOD's server, with attribution:
- `mo.solana-trending.liquidity`
- `…volume-24h`
- `…transactions-24h`
- `…activity-acceleration`
- the `pool` and `pool-sample` datasets

They are values a game reads, not data written on-chain.

Example: the *Volatility* template maps trending-pool liquidity **inversely** to debris density and trading activity to event frequency. `tests/unit/solana-influence.test.ts` feeds two fixture snapshots (thin vs deep liquidity) through the same template and rules, and asserts different parameters and a denser debris field for the thin market. Game pages show a "How Solana activity shapes this game" panel listing these bindings.

Verified token and pool links (§1) record *which* real mainnet accounts a game is about. Gameplay values still come from the CoinGecko integration, with its retention limits (≤ 24 h), and never from MOD writing to chain.

## 8. Release gates (mainnet stays off)

Enforced in `src/platform/env.ts` at startup:
- `SOLANA_MAINNET_PAYMENTS`: **any value is a startup error.** There is no code path that sends a mainnet payment.
- `PAYMENTS_MODE=devnet`:
  - requires `MOD_TREASURY_DEVNET`, a public base58 address only
  - is refused when `NODE_ENV=production` (production allows only `disabled`)
- Payment intents are stored with `cluster='devnet'` (CHECK constraint), and only the devnet RPC is queried for settlement. Mainnet RPC is used **read-only**, for token and pool link checks.

**Before any mainnet financial feature, all of these are required and none is done:**
1. A security review of the payment flow and key management.
2. Legal review (money transmission, consumer protection, tax, sanctions screening).
3. Payment compliance and support processes (refunds, disputes, KYC where applicable).
4. Real-price conversion with slippage and quote-expiry rules.
5. An **independent audit** of any custom program. None exists today; standard System and Memo instructions are sufficient for current features.
6. Mainnet RPC with SLAs and commitment `finalized` for settlement.

## 9. Manual devnet procedure (real network)

Not automated, because funding requires a human at the faucet:
1. Install a Wallet Standard wallet, switch it to **devnet**, and fund it at `https://faucet.solana.com` (human check).
2. Run MOD with PostgreSQL and these settings:
   ```bash
   PAYMENTS_MODE=devnet MOD_TREASURY_DEVNET=<a devnet address you control> npm start
   ```
3. Account A: `/mod/me` → *Link a wallet*. Account B (a second browser profile and wallet): link a wallet.
4. B → A's profile → *Tip $5 (devnet SOL)* → review → approve in the wallet. MOD shows "Verified on devnet ✓", and A's dashboard shows the devnet earning.
5. Open the transaction on `https://explorer.solana.com/?cluster=devnet` and check the two transfers and the memo.

## 10. Security assumptions

- **Wallet behaviour:** wallets display sign-in messages and transaction contents faithfully, and enforce the chain they're asked to use. MOD also tells the user the network in its own UI.
- **RPC trust:**
  - MOD trusts its configured RPC endpoints to report confirmed transactions truthfully.
  - Settlement uses `confirmed` commitment. Under a devnet fork a confirmed transaction could in principle be dropped; acceptable for devnet demonstrations, not for mainnet (see §8).
  - Use a dedicated RPC provider in deployment; the public endpoints rate-limit (`429`).
- **Rate limits are per process.**
- **Content Security Policy:** MOD's page CSP does not allow pages to connect to RPC hosts. Wallet extensions submit transactions from their own context. The browser test simulates this with Playwright's `bypassCSP`.
- **Account deletion** removes the wallet link (cascade). On-chain memos stay public by nature: provenance memos contain version ids and hashes, and attestation memos contain only a hash.

## 11. API

| Method | Path | Notes |
|---|---|---|
| GET | `/api/solana/status` | Mode, network, release gate, treasury, attestor key, memo program, demo rate, splits |
| GET | `/api/solana/attestor` | Attestor public key (base58) |
| GET | `/api/solana/blockhash` | Devnet latest blockhash for building a transaction |
| POST | `/api/wallet/challenge` | `{purpose, address}` |
| POST | `/api/wallet/link`, `/api/wallet/login` | `{nonce, address, signature}` |
| POST | `/api/wallet/unlink` | |
| GET | `/api/wallet/me`, `/api/users/:handle/wallet` | |
| GET | `/api/games/:id/onchain` | Verified links and provenance |
| POST | `/api/games/:id/chain-links` | `{kind: token\|pool, address}` (owner) |
| POST | `/api/versions/:id/provenance`, `…/provenance/confirm` | `{signature}` |
| POST | `/api/scores/:id/attest`, `/api/attestations/:id/anchor` | `{signature}` |
| POST | `/api/payments/intents` | `{kind:'tip', creator, amountCents}` or `{kind:'product', productId}` |
| POST | `/api/payments/intents/:id/confirm` | `{signature}` → 200 confirmed / 202 pending |
| POST | `/api/payments/intents/:id/cancel` | |

In devnet mode the simulated `/api/shop/products/:id/purchase` and `/api/users/:handle/tip` routes return 403.

## 12. Tests

| File | Kind | What it proves |
|---|---|---|
| `tests/unit/solana.test.ts` | CRYPTO + FIXTURE + MOCK | SIWS format; valid, tampered, wrong-key and short signatures; payment verification (not found, failed, wrong payer, memo, amount, recipient, extra transfer, time window); raw-instruction decoding; lamport splits; MOD-built transactions contain only System and Memo instructions; corrupted signatures are refused; release gates |
| `tests/unit/solana-influence.test.ts` | FIXTURE | On-chain pool activity changes Volatility parameters and the course layout |
| `tests/integration/solana.test.ts` | MOCK + PostgreSQL + real server process | **Identity:** invalid signature; expired, replayed and wrong-account challenges; wrong address; wallet already linked; wallet login; no key material stored.<br>**Chain links:** owner-only and validation.<br>**Provenance:** forged signer; idempotency.<br>**Payments:** wrong network (pending); short amount; foreign payer; failed transaction; 5 concurrent duplicate confirmations → 1 order; signature reuse; cancelled; expired; self-payment; recipient without a wallet; product purchase entitlement once; dashboard earnings.<br>**Attestations:** owner-only; signature verification; tamper detection; anchor idempotency. |
| `tests/e2e/solana.spec.ts` | MOCK + browser + test wallet | Link via Wallet Standard; provenance with review dialog; tip review shows the network, both recipients, fees and total; cancel in the dialog; reject in the wallet; verified tip; creator earnings; wallet sign-in |
| `scripts/solana-check.ts` (`npm run solana:check`) | **REAL**, read-only | Devnet blockhash; Memo v2 executable on devnet and mainnet-beta; the real USDC mint passes MOD's token-link check; MOD's parser reads recent real devnet memo transactions |
