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

Live CoinGecko credentials remain local under the owner's prior instruction. The public deployment uses labelled synthetic markets. Stored live/historical challenges retain the licensing gate. No provider permission or legal compliance is claimed.

Email password resets, a private support mailbox, paid hosting continuity and managed backup retention are not configured by this release. Accounts should save their recovery code. Local drafts persist on shared browsers after sign-out. Real wallet extensions, funded transactions and real devnet memo anchoring are outside the verification above.

Hosted verification is recorded after deployment below.
