# MOD public-use release, 10 December 2026

## Delivered

- Primary homepage actions lead to playing originals and creating in Studio. The comparison walkthrough is optional.
- Sign-in preserves the originating project URL. Guests return to their saved local draft after creating an account, then publish through the normal account-owned flow.
- Signed-in creators see server drafts in Studio on other devices. Cloud restores preserve remix ancestry and publication metadata. Opening a cloud copy preserves an existing device copy as a duplicate.
- Device save failures and cloud save states are visible. Failed cloud saves offer retry and sign-in recovery, and reconnect triggers another attempt. Page exit flushes the latest specification to device storage.
- Account settings support password changes and downloadable recovery codes without an email provider. Only hashes are stored. Security updates revoke prior sessions. Codes are single-use, rotate on security updates, and concurrent recovery admits one winner.
- Public help, terms, privacy and creator rules are linked from the application. Signup and publication actions show their policy context. These pages are product disclosures, not evidence of legal approval.
- Disabled payments stay out of primary navigation. Unknown routes show a recovery page. Failed page loads have a retry action. Network errors offer a useful message and a 30-second timeout.

## Verification

- TypeScript checks passed for the full repository and shipped Docker build scope.
- 158 unit/integration tests passed with PostgreSQL enabled, zero skips. Includes a real PostgreSQL concurrent recovery check.
- Full browser suite: 58 passed, one production-only test skipped. Separate production-settings suite: all four tests passed, including the skipped account-required publishing flow.
- Production-settings tests cover signup, password recovery and session revocation, cross-device draft restore with remix attribution, failed cloud save and retry, guest-to-account publication, hidden disabled shop navigation, public policy routes, mobile/desktop overflow and serious/critical axe findings on the new public pages.
- Test databases were isolated and disposable. Existing preview data and production content were not used by those local tests.
- Initial regression attempts exposed reused test database accounts, shared localhost sign-in budgets, and old route/list selectors. Final tests used a fresh database, independent simulated client addresses behind the test proxy boundary, and scoped selectors. Production rate limits were not relaxed.

## Boundaries

The owner subsequently approved server-side CoinGecko key storage and stated confirmation covering public live-data use. The key is stored only in Railway service variables. Daily and monthly budgets are 500 and 10,000 credits. Written provider confirmation was not independently reviewed. Stored live/historical challenges retain their separate licensing gate. No legal compliance determination is claimed.

Email password resets, a private support mailbox, paid hosting continuity and managed backup retention are not configured by this release. Accounts should save their recovery code. Local drafts persist on shared browsers after sign-out. Real wallet extensions, funded transactions and real devnet memo anchoring are outside the verification above.

## Hosted verification

Railway deployment `8ef83a89-612f-407a-8d46-577cd0f9c63c` succeeded from code commit `c06adeb`. Readiness returned ready with PostgreSQL and the client bundle available. Public configuration confirmed community enabled, anonymous publishing disabled, live/historical data disabled and payments disabled.

Actual hosted browser verification began at 2026-12-10 19:58 UTC and passed:

- Public homepage, policy/help/recovery routes, disabled shop navigation and mobile/desktop layout.
- Signup, server-saved draft, unlisted publication and signed-out public play.
- A fresh browser signed in and restored the cloud draft with stable publication identity.
- A second account remixed and published the game with source attribution preserved.
- Recovery reset the password and revoked an older browser session.
- No browser page errors. Both accounts from this successful run were deleted through the application's normal account deletion endpoint, removing their games from public view.

Earlier hosted checks hit network/navigation timeouts. One retry completed signup, saving, publishing and signed-out play before a later navigation timeout. Its account was deleted. The final check used DOM readiness and up to 40-second assertions to account for observed network delays. These checks prove the listed flows, not sustained availability or load capacity.

[Machine-readable hosted report](screenshots/public-use/hosted-verification.json), [desktop](screenshots/public-use/home-desktop.png), [mobile](screenshots/public-use/home-mobile.png).

## Live-data activation

After explicit owner approval, Railway deployment `d05f88a4-77c3-43c7-a02b-e4a42ff9b7c7` activated the existing CoinGecko key on the same code release. Public configuration reports live and historical requests available. Payments and anonymous publishing remain disabled. `MARKET_DATA_LICENSE` remains `unconfirmed`, preserving the stored-challenge gate.

Authenticated public-server checks passed for SOL price and Solana trending-pool liquidity, with CoinGecko/GeckoTerminal provider retrieval timestamps. All bindings resolved in live mode for Market City (4), Volatility (4), and Narrative Wars (5). No raw market prices or resolved game parameters are stored in the verification report.

[Live API verification](screenshots/public-use/live-data-verification.json). [Live browser verification](screenshots/public-use/live-browser-verification.json) also passed: the public player selected live mode, displayed authenticated provenance and mounted the real game runtime. Public homepage screenshots now show live availability.

The first timed-out hosted browser attempt left one unused account with no published content. Normal cleanup lacks its lost process-only password. A narrowly scoped remote cleanup requires temporarily registering an account-level SSH key. Automatic approval review rejected that registration without explicit approval. The owner was asked whether to approve temporary registration/removal or leave the unused test account. No new SSH key was registered, no public database endpoint was created, and other users' data was not changed.
