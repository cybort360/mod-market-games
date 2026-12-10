# Latest submission preparation, 10 December 2026

The owner approved public source publication and sandbox-only public hosting. Repository: https://github.com/cybort360/mod-market-games. Railway target: https://mod-production-1702c0e9.up.railway.app/mod/demo. Public readiness and desktop/mobile page-load checks passed. The 2:29 captioned demo video is rendered and reviewed. Publication evidence appears in docs/HACKATHON_VERIFICATION.md.

The current app includes the refined City/War controls and Studio editor, library, form-based Market Objects, protected deletion, error navigation and Project menu. Latest local checks: 136 unit tests, 21 scoped Studio/browser checks and 16 scoped visual/accessibility checks passed. These are separate from the earlier complete PostgreSQL runs below. Human playtests and another complete release rehearsal were skipped at the owner's request.

Origin and inherited work are disclosed in docs/submission/ORIGIN.md. Organizer approval has not been obtained. Earlier entries below are historical records, including past local-only status.

---

# MOD build status: v0.14, hackathon demo journey (2026-12-10)

Kept local at the owner's request. Local Git initialized, no remote publication. Full current evidence: [docs/HACKATHON_VERIFICATION.md](docs/HACKATHON_VERIFICATION.md).

- Playable one-snapshot rule comparison with actual course previews at `/mod/demo`.
- Guided Studio creation with fixed seeds, rule selection, test, publish, and public-link copying.
- Visible descriptions of each market parameter's gameplay effect.
- Duplicate projects publish independently. Studio source selectors have accessible names. Cross-document transitions are disabled to prevent Chromium abort errors during fast navigation.
- Submission copy, current screenshots, a 2:50 recording script and a first-use playtest protocol.

| Check | Result |
|---|---|
| TypeScript and development/production builds | Passed |
| Unit and integration with isolated PostgreSQL | 152 passed, zero skipped |
| File-store browser suite | 30 passed, 2 PostgreSQL-only skipped |
| PostgreSQL browser suite | 32 passed, zero skipped |
| Solana browser suite with mock RPC | 2 passed |
| Desktop/mobile visual and accessibility suite | 47 passed, 1 desktop-only workspace capture skipped on mobile |
| Live CoinGecko | 24/25 readings, all flagship bindings resolved |
| Local readiness | PostgreSQL and client bundle ready |

Human playtests, the recorded submission video, public hosting and the public repository are pending. The entries below describe earlier verification runs.

---

# MOD build status: v0.13 — sandbox and creator tools (2026-12-04)

Studio testing and building tools. **Still not deployed; no repository.** Every sandbox value stays synthetic and labelled; live and historical modes are unchanged and never substitute synthetic data.

- **Moving markets.** Sandbox "market over time" scripts blend the normal, storm and quiet scenarios across synthetic days and feed the games through the existing replay-timeline path, so market inputs and Market Object nodes change mid-run. Volatility uses a two-phase script because its default course has two market segments.
- **What-if values** for every bound game parameter and every Market Object the graph reads.
- **Seed control**: data seed and game seed in the test bar, plus "Keep this seed" after a run.
- **Balance checker** (`src/game/sandbox/balance.ts`). It plays each case with the scripted players that the regression tests already used, now moved to `src/game/sandbox/bots.ts`. Runs are deterministic, take about 1–50 ms each, and are reported with plain-language findings.
- **New nodes**: cooldown, delay, seeded random chance and market change. The game event node gets an optional message.
- **Six rules examples** (`src/spec/examples.ts`), each validated by tests.
- **Reusable node groups**, stored on the device only. The save format is unchanged. Shift-click now adds to a selection.
- Renaming the built-in resources (credits, hull and so on) was **not** done: those names are baked into game logic and logs. Creators can use custom variables for their own named resources.

## v0.13 verification run (this machine)

| Suite | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `TEST_DATABASE_URL=… npm test` | **149 / 149 pass** (adds `tests/unit/sandbox.test.ts`: scripts, the four new nodes, event messages, examples, node groups, balance determinism) |
| `npm run test:e2e` (file store) | **25 / 25 pass**, 2 PostgreSQL-only skipped (adds the studio sandbox journey) |
| `E2E_DATABASE_URL=… npx playwright test` | **27 / 27 pass** on the final run. One earlier run had a single `toHaveURL` failure that did not reproduce. |
| `npm run test:visual` (local; snapshots + axe) | **37 / 37 pass**, 1 skipped. Studio baselines updated for the new controls. The play-page snapshots now pin the sticky objectives panel, which flaked under load. |
| Solana e2e | not re-run in this round |

## v0.12 — premium redesign (2026-12-03)

A new visual system and rebuilt first-impression surfaces, in MOD's own brand (the user's reference site set the level of polish only; nothing of its identity is used). Design: [docs/superpowers/specs/2026-12-03-premium-redesign-design.md](docs/superpowers/specs/2026-12-03-premium-redesign-design.md); system reference: [docs/DESIGN.md](docs/DESIGN.md). **Still not deployed; no repository.**

- Self-hosted OFL fonts (Bricolage Grotesque, Geist, Geist Mono) on an allowlisted `/fonts/` route; CSP unchanged.
- Midnight-indigo / paper-white tokens, gold for scores and prices, pill buttons, hairline borders; every surface inherits them.
- One top bar on every route (the left rail is gone; the studio workspace gets full width); mobile tab bar unchanged.
- Landing rebuilt: full-bleed live Volatility stage driven by the sandbox scenario switch, alternating rows for the three originals, quieter sections, column footer.
- Play page header and data bar, sentence-case labels everywhere except the Narrative Wars in-game HUD.

## v0.12 verification run (this machine)

| Suite | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `TEST_DATABASE_URL=… npm test` | **139 / 139 pass** (adds the font-route allowlist test) |
| `npm run test:e2e` (file store) | **24 / 24 pass**, 2 PostgreSQL-only skipped |
| `E2E_DATABASE_URL=… npx playwright test` | **26 / 26 pass** |
| `E2E_DATABASE_URL=… npm run test:e2e:solana` | **2 / 2 pass** |
| `npm run test:visual` (local; snapshots + axe) | **37 / 37 pass**, 1 skipped (workspace on mobile). Stable across 4 consecutive runs. |
| Lighthouse, landing (desktop + mobile) | Accessibility **100**, Best Practices **100**, SEO **100** |

Quality pass after the redesign:
- Visual snapshot suite and axe-core WCAG 2.2 AA checks; axe found and we fixed four real issues (decorative covers, duplicate art links, the Wars map semantics, scrollable tables).
- Cross-page View Transitions with an abort guard.
- Lighthouse fixes: the PostgreSQL server needed a restart to serve the fonts; a meta description and favicon were added.
- Layout shift: page height is reserved, taking CLS from 0.33–0.82 to ≤ 0.025.
- Studio start screen pre-painted: about 12.5s → 2.3s on a throttled connection.
- `/mod/styleguide`.
- Stylesheet split into ten cascade layers under `src/client/styles/`, verified by a computed-style diff (two precedence regressions found and fixed).

Visual review: full-page captures of landing, Discover, game page, all three games, Studio, Market, Shop and account at 1440×900 and Pixel 7, no horizontal overflow, no page errors. Screenshots in `docs/screenshots/redesign/`.

---

# v0.11 — submission audit and Hugeicons (2026-12-03)

The submission-readiness audit for the CoinGecko Long Tail hackathon (Consumer Apps): the full 11-step demo was run in a real browser, the defects it exposed were fixed, and the submission package was written ([SUBMISSION.md](SUBMISSION.md), [DEMO_SCRIPT.md](DEMO_SCRIPT.md)). All UI icons now come from the Hugeicons free pack. **Still not deployed; no repository. Live CoinGecko data verified with the hackathon key.**

## v0.11 verification run (this machine)

| Suite | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `TEST_DATABASE_URL=… npm test` | **138 / 138 pass** (adds icon, remix-attribution, calibration, data-mode support, endless and replay-timeline tests) |
| `npm run test:e2e` (file store) | **24 / 24 pass**, 2 PostgreSQL-only skipped |
| `E2E_DATABASE_URL=… npx playwright test` | **26 / 26 pass** |
| `E2E_DATABASE_URL=… npm run test:e2e:solana` | **2 / 2 pass** |
| `npm run solana:check` (real devnet + mainnet, read-only) | **5 / 5 pass** (earlier v0.11 run) |
| `npm run coingecko:check` (**real** authenticated API, Analyst key) | **24 / 25 live readings** (CoinGecko + GeckoTerminal), all flagship parameters resolved live, 7 credits. The 6 h recorded-change object correctly reports "not enough observations". |

## Demo audit (Chromium, localhost, PostgreSQL)

All 11 steps completed (details in SUBMISSION.md §8):
1. Discovery.
2. Volatility played.
3. A sandbox Storm scenario raised density 55.1 → 64.8 (after recalibration); live mode showed 51.4, labelled LIVE · CoinGecko.
4. Studio opened.
5. A blank Volatility game was created.
6. Density was bound to *Solana trending-pool liquidity*.
7. Inverting the rule under the same market gave density 64.8 → 42.4 (live: 51.4 → 59.7).
8. The game was published.
9. The public version was played with its inverted rule preserved.
10. A second account remixed it with attribution.
11. The USDC and wrapped SOL mints were verified on **real mainnet-beta**, and a non-mint was refused.

**Defects found by the audit and fixed:**
- The remix page didn't name or link the source game and its creator. It now does, with a regression test.
- The studio minimap covered rules-graph nodes.
- The collapsed studio rail leaked a "Dashboard" label.
- Token links didn't show decimals.
- Hackathon attribution: "Data by CoinGecko API" was added beside data, alongside the §4.3 "Powered by CoinGecko" footer.
- After the icon swap, a long objective label pushed its percentage onto a new line.

**Live calibration (found by the first authenticated run):**
- **Problem:** the trending-pool liquidity, volume and transactions objects and the new-pool volume object were saturated or near zero on real data, so live Volatility density was pinned at 20 and City production at 200.
- **Fix:** an optional `scale: "log"` was added to object input ranges and to `normalize` (validated: min > 0). The objects were recalibrated against five live samples to $300K–$300M, $1M–$3B, 30K–30M and $300–$3M. Live outputs are now 55, 50, 48 and 39.
- **Templates and sandbox:** the Volatility and Market City templates bind those objects instead of linear inline rules, and sandbox pool magnitudes were rescaled to match live data.
- **Guard:** `tests/unit/calibration.test.ts`.
- **Live run afterwards:** Volatility density 51.3, events 48.6; City production 130, capacity 55; Wars economy 100.

**Historical replay, Endless mode and historical proxies (requested by the owner):**
- **Proxies:** 11 live-only Market Objects now declare labelled historical proxies (coin ids verified on the live API). City's storm binding now uses the range-proxy object.
- **Live results:** all three flagships resolve historically with real data as of 2026-12-01, and across 30-day windows with no missing days, for 1–4 credits per game.
- **Replay:** `POST /api/market/timeline` plus a replay-window picker (7, 30, 90, 180, 365 days). City months, Wars turns and Volatility segments advance through real market days, looping when the window ends.
- **Endless:** an option on every game. City has no term (objectives become a milestone), Wars has no turn limit (total control or capital loss ends it), and Volatility gets a segmented, never-ending course with a speed ramp.
- **Compatibility:** standard runs without a timeline are byte-identical to before (existing challenge tests unchanged).
- **Verified in the browser:** a 30-day Volatility replay on the Endless course (HUD "market day 1 · 2026-11-03 · endless"), and a 7-day Endless City replay looping 26 Nov → 2 Dec → 26 Nov.
- **Tests:** `endless.test.ts`, `timeline.test.ts`, updated `support.test.ts`, `tests/e2e/endless.spec.ts`.

**Historical-mode dead end (reported by the owner while testing):**
- **Problem:** Volatility offered Historical mode, then failed with "a required market input is unavailable". None of the three flagships can run historically: Solana trending pools, category market-cap changes and the 24h range proxy have no historical source in the API.
- **Fix:** a static analysis (`src/market/sdk/support.ts`) derives each object's and game's supported modes from the metric catalog. The player page and studio disable Historical, with the blocking inputs named, when a game can't use it.
- **Verification:**
  - `tests/unit/support.test.ts` checks that the analysis matches the engine's actual unavailable readings for every template.
  - A real Historical resolve of coin-history objects succeeded as of 2026-12-01.

**Added:**
- `npm run coingecko:check`: authenticated verification; it refuses without a key and never uses synthetic data.
- `npm run screenshots`: real captures in `docs/screenshots/`.
- README sections "How the CoinGecko API is used" and "How Solana is used", screenshots, and an origin disclosure.

**Icons:** `@hugeicons/core-free-icons` 4.4.0 (MIT), rendered as inline SVG (`src/client/icons.ts`), in React (`studio/Icon.tsx`), on canvas (Volatility power-ups via `Path2D`), and in the CSS search field. Typographic arrows, keyboard key names and math symbols remain text.

## Submission readiness

| Requirement (Superteam Earn listing) | Status |
|---|---|
| Working Solana product | **Done locally:** Solana on-chain data drives gameplay (fixtures and sandbox); mainnet token verification is real; the wallet layer is tested with a test wallet and mock RPC. |
| CoinGecko API as a core part | **Verified live** (24 / 25 readings; see above). |
| Live app or demo link | **Blocked:** not deployed (owner chose prepare-only). |
| Public GitHub repo | **Blocked:** no git repository yet. |
| Demo video, 3 min or less | **Blocked:** not recorded (script ready). |
| README with setup, `.env.example`, CoinGecko and Solana sections, 2–4 screenshots | **Done.** |
| Attribution wherever data is shown | **Done** ("Data by CoinGecko API" plus "Powered by CoinGecko"). |
| No leaked keys | **Done:** no keys in the project; secrets are server-only (production test). |
| Built during the hackathon / prior-work rule | **Needs organizer confirmation:** the v0.2 baseline came from the shared FORGE foundation (SUBMISSION.md §15). |
| Submission deadline | 15 Dec 2026, 23:59 UTC |

---

# v0.10 status (still applicable)


**Not deployed.** The owner chose to prepare the deployment without creating hosting resources. There is **no public URL**, and nothing below has been verified on a public host. The production configuration was verified locally instead: the Docker runtime stage was reproduced by hand (production-only dependencies, minified bundle, release migration, `NODE_ENV=production` against PostgreSQL) and checked with curl and a real browser. The Docker image itself was **not built** (no Docker daemon on this machine), and CI has **not run** (no git remote).

## v0.10 verification run (all on this machine)

| Suite | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `TEST_DATABASE_URL=… npm test` (unit + integration, PostgreSQL) | **124 / 124 pass** |
| `npm test` without PostgreSQL | 113 pass, 11 PostgreSQL tests skipped |
| `npm run test:e2e` (file store, desktop + mobile) | **22 / 22 pass**, 2 PostgreSQL-only skipped |
| `E2E_DATABASE_URL=… npx playwright test` | **24 / 24 pass** |
| `E2E_DATABASE_URL=… npm run test:e2e:solana` | **2 / 2 pass** |
| `npm run solana:check` (real devnet + mainnet-beta, read-only) | **5 / 5 pass** |
| Local production runtime | Ready probe 200; HSTS + CSP with `upgrade-insecure-requests`; payments and anonymous publishing off; `main.js.map` 404; brotli `main.js` 2.1 KB; metrics behind a token; landing and Volatility rendered in Chromium with no console errors. |

**New tests:**
- `tests/unit/hardening.test.ts` (7)
- `tests/integration/production.test.ts`: a production-mode server on PostgreSQL covering headers, secret leakage, metrics auth, health, compression, licensing and payment gates, CSRF/origin/content-type refusal, storage quota and the request-flood limit.
- `tests/e2e/mobile.spec.ts` (4): Pixel 7 layouts, touch play in all three games, an interrupted session restored from autosave.
- Two Solana browser cases: no wallet installed, and a transaction that fails on-chain.

## Performance (measured locally with `npm run perf`; production build, PostgreSQL seeded with 300 games, 6,000 plays, 900 ratings; indicative only)

| Endpoint (60 sequential requests) | p50 ms | p95 ms |
|---|---|---|
| `/api/config` | 0.3 | 0.7 |
| `/api/discover` | 5.6 | 6.7 |
| `/api/games?sort=trending` | 7.0 | 8.2 |
| `/api/games?q=Market` | 4.8 | 6.9 |
| `/api/games/:slug` | 6.5 | 8.9 |

| Page (cold load, Chromium) | Transferred | JS transferred | FCP |
|---|---|---|---|
| Landing | 71.5 KB | 40.6 KB | 56–108 ms |
| Game details | 66.8 KB | 46.6 KB | 60–68 ms |
| Volatility / Market City play | 100 KB | 84.8 KB | 56–68 ms |
| Studio (React Flow) | 221 KB | 206 KB | 64 ms |

Before route-level code splitting, the landing page eagerly loaded about 86 KB (brotli) of JavaScript: the entry script plus a shared chunk holding all game runtimes. FCP was measured on localhost and does not reflect real network latency.

## Implemented and verified (v0.10)

- **Security:**
  - Production headers: HSTS, `upgrade-insecure-requests`, CORP, a tighter Permissions-Policy.
  - Per-client API flood limit (`API_RATE_LIMIT_PER_MINUTE`), keep-alive and header limits.
  - Per-account sign-in limit, and bounded scrypt concurrency (4 active, 64 queued); tampered hash cost parameters are refused.
  - Storage quotas: 100 games, 200 versions per game, 50 collections per account.
  - Upstream Solana RPC error text is no longer echoed to clients, since hosted RPC URLs can carry keys.
  - Unknown asset chunk names no longer grow server memory.
  - Production requires an `https://` `PUBLIC_ORIGIN` and an attestor key.
- **Audit results:**
  - Every POST route enforces the same-origin guard and JSON-only bodies.
  - SQL is parameterized; the only interpolations are constants and allow-listed sort clauses.
  - Every publish and challenge path runs full spec validation with bounded graph complexity.
  - User text is HTML-escaped; covers are checked by magic bytes; colours are regex-validated.
- **Game integrity:**
  - Challenges now lock the game-rules version into the capture and its input hash; scoring a challenge from other rules is refused.
  - Scores remain server-replayed; play-session scores remain labelled self-reported.
- **Payments:** a paid intent that lapsed before confirmation can still settle, provided the on-chain transaction is inside the window; the expiry sweep no longer loses it.
- **Licensing** ([docs/LICENSING.md](docs/LICENSING.md)):
  - Attribution now reads "Powered by CoinGecko", the literal wording of API terms §4.3.
  - `MARKET_DATA_LICENSE=unconfirmed` (the default) refuses live and historical locked challenges, which persist derived data (§6.2); daily challenges use sandbox data.
  - In production, the Demo plan logs a warning.
- **Operations:**
  - `/api/health/live`, `/api/health/ready`, and token-protected Prometheus `/api/metrics` (routes, latency histograms, upstream budget, memory, event loop).
  - `alert.*` rules with an optional webhook.
  - A 10-minute maintenance sweep (sessions, raw captures, wallet challenges, payment intents).
- **Performance:**
  - Route-level lazy loading of every page, game runtime, the studio and wallet code.
  - Minified production build; brotli/gzip with ETags; immutable caching for hashed chunks; no source maps in production; lazy cover images.
- **Deployment artifacts:**
  - `Dockerfile` (non-root, healthcheck, migrations as a release step), `.dockerignore`, `railway.json`, `fly.toml`.
  - `.github/workflows/ci.yml`: tests on PostgreSQL, all browser suites, image build, container smoke test, and a gated Railway deploy with public-URL verification.
  - [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) (backups, restore, rollback, previews, alerts) and [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) (all 32 variables).

## Bugs found and fixed during v0.10

- The landing scenario demo let a slow response overwrite a newer choice (caught by the mobile test).
- Expired-intent sweep could have blocked settlement of a genuinely paid devnet transaction.
- Requests for unknown chunk names grew an in-memory map without bound.
- Solana RPC failures returned upstream error text to clients.

## Security assumptions

- **Single instance:** there is one app instance behind a TLS-terminating proxy that overwrites `X-Forwarded-For` (`TRUST_PROXY=true`). Rate limits, caches and alerts are per process.
- **Platform services:** the PostgreSQL provider handles encryption at rest and backups. Secrets live in the host's secret store.
- **Inline styles:** the CSP allows `'unsafe-inline'` styles because the UI uses inline style attributes. Scripts are `'self'` only.
- **Devnet settlement:** it trusts the configured RPC at `confirmed` commitment (see docs/SOLANA.md).

## Unresolved release blockers

1. **No public deployment.** Production has not been verified on a host; the CI workflow and Docker image have never run.
2. **CoinGecko licensing:** written confirmation is needed for stored derived data (§6.2), public display to players, and the plan covering commercial use.
3. **No terms of service or privacy policy** (API terms §7.1 flow-down), no creator content terms, no DMCA process.
4. **No email verification, password reset or 2FA;** no account recovery for wallet-only sign-in.
5. **No automated accessibility (axe) or visual-regression checks;** no external penetration test.
6. **Payments** must stay disabled (production) or devnet-only until security, legal and payment-compliance review.

---

# v0.9 status (still applicable)

v0.9 is a full visual redesign on a token-based design system. Details: [docs/DESIGN.md](docs/DESIGN.md). It covers:
- a new app shell (left rail, mobile top bar and tab bar, skip link)
- a landing page with a live sandbox demo of market → rule → world
- art-first discovery and game pages
- distinct art identities for Market City, Volatility and Narrative Wars
- a compact, creative-software studio
- defined loading, empty, error and stale states

No feature was replaced by a mockup: every control is the existing, tested behaviour.

## v0.9 verification run

| Suite | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `TEST_DATABASE_URL=… npm test` | **116 / 116 pass** |
| `npm run test:e2e` (file store) | **18 / 18 pass**, 2 PostgreSQL-only tests skipped |
| `E2E_DATABASE_URL=… npx playwright test` | **20 / 20 pass** |
| `E2E_DATABASE_URL=… npm run test:e2e:solana` | **1 / 1 pass** |
| Visual review | Real screenshots at 1440×900 and 375×812 (landing, discovery, game details, all three games, studio home and workspace, Market Objects, account, dashboard, profile, shop). No horizontal overflow at 375px. Keyboard focus and the skip link were checked. |

Test changes: the landing heading assertion now expects "The market is your game engine", and the account-chip assertions target the name element inside the new chip.

### Not verified (v0.9)

- **No automated visual-regression or axe audit.** Contrast was computed from the tokens, not measured on every screen.
- **Typography uses system fonts.** The rendered display face varies by OS (Avenir Next Condensed on macOS; Bahnschrift on Windows; Roboto Condensed or Arial Narrow elsewhere).
- **Studio editing on touch devices is not supported.** Below 1024px the studio shows an explicit desktop-first notice.

---

# v0.8 status (still applicable)

v0.8 adds an **optional Solana layer**. Every item is documented in [docs/SOLANA.md](docs/SOLANA.md), which separates checks against the real network from mock and fixture testing. The layer covers:
- Wallet Standard connection.
- Challenge-based wallet linking and sign-in.
- Creator identity.
- Verified token and pool links.
- Devnet publication provenance.
- Signed achievement attestations.
- Devnet tips and purchases with server-side verification.

Migration `0006_solana`. No custom on-chain program; mainnet payments are blocked at startup.

## v0.8 verification run

| Suite | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `TEST_DATABASE_URL=… npm test` | **116 / 116 pass** (adds 8 Solana unit tests + 1 Solana integration test) |
| `npm test` without PostgreSQL | 106 pass, 10 PostgreSQL tests skipped |
| `npm run test:e2e` (file store) | **18 / 18 pass**, 2 PostgreSQL-only tests skipped |
| `E2E_DATABASE_URL=… npx playwright test` | **20 / 20 pass** |
| `E2E_DATABASE_URL=… npm run test:e2e:solana` | **1 / 1 pass** (devnet-mode server, mock RPC, injected test wallet) |
| `npm run solana:check` (**real** devnet + mainnet-beta, read-only) | **5 / 5 pass** |
| `npm run db:migrate` on the dev database | Applied `0006_solana` |

### Implemented + tested (v0.8)

- **Wallet authentication:**
  - Challenges are server-generated, expire after 5 minutes, work once, and are bound to an address and an account.
  - ed25519 verification runs on the server.
  - Atomic consumption prevents replay.
  - Tests cover invalid signatures, wrong keys, expired, replayed and wrong-account challenges, and wallets already linked elsewhere.
- **Devnet payments (tips 95/5, purchases 85/15):**
  - The full disclosure dialog appears before the wallet opens.
  - The server verifies the payer, signer, memo, exact lamports per recipient, the absence of other transfers, success, and the time window.
  - Settlement is idempotent: concurrent duplicate confirmations produce one order, signatures can't be reused across intents, settled intents can't be re-settled, and cancelled and expired intents are handled.
  - A transaction on the wrong network stays *pending* (not found on devnet).
- **Provenance and attestations:**
  - Provenance memos are signed by the linked creator wallet; a forged signer is rejected.
  - Attestations are signed by MOD's attestor key and verify offline; tampering is detected; anchoring is idempotent.
- **Chain links:** owner-only, verified read-only on mainnet-beta. The real USDC mint passes `npm run solana:check`.
- **Gameplay influence:** a fixture test shows Solana trending-pool liquidity and activity changing Volatility's parameters and course.
- **Release gates:** a `SOLANA_MAINNET_PAYMENTS` value is a startup error; devnet mode requires a treasury address and is refused in production.

### Bugs found by testing and fixed (v0.8)

- `@solana/kit` returns RPC numbers as `BigInt`, so `JSON.stringify(meta.err)` threw. Failed transactions produced a 500 instead of "failed on-chain".
- One shared wallet rate limiter tripped during normal multi-step flows; it is now split into sign-in and on-chain actions.
- The page CSP (correctly) blocks pages from calling RPC hosts. The test wallet now simulates an extension context instead of loosening MOD's CSP.

### Partial / not verified (v0.8)

- **No real devnet payment, provenance or anchor transaction has been executed.** Devnet `requestAirdrop` returned **HTTP 410**, and the web faucet requires a human check, so no wallet could be funded automatically. These flows are verified against a local **mock** RPC that decodes real wire transactions and checks their signatures. docs/SOLANA.md §9 gives the manual devnet procedure.
- **No third-party wallet extension** (Phantom, Solflare, Backpack) was tested; only a Wallet Standard test wallet.
- **Live CoinGecko on-chain data** remains untested (no API key); the gameplay-influence test uses fixtures.
- Settlement uses `confirmed` commitment, which is acceptable for devnet only. Mainnet would need `finalized`, legal and compliance work, and an audit (docs/SOLANA.md §8).

---

# v0.7 status (still applicable)

v0.7 adds the **distribution platform**: discovery, game pages, profiles, creator dashboard, community, moderation, account deletion and a payments-disabled/test-mode marketplace. All of it is backed by PostgreSQL (migration 0005). Details: [docs/PLATFORM.md](docs/PLATFORM.md). Earlier sections below remain accurate, except where noted.

## v0.7 verification run

| Suite | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `TEST_DATABASE_URL=… npm test` | **107 / 107 pass** |
| `npm test` without PostgreSQL | 98 pass, 9 PostgreSQL tests skipped |
| `npm run test:e2e` (file store) | **18 / 18 pass**, 2 PostgreSQL-only platform tests skipped (run twice) |
| `E2E_DATABASE_URL=… npx playwright test` | **20 / 20 pass** (run twice) |
| `npm run db:migrate` on the dev database | Applied `0005_platform` |

### Implemented + tested (v0.7)

- **Multi-account HTTP test** (creator, two players, moderator, admin, guest), each area with its authorization failures:
  - publishing and visibility, private previews and version access
  - play tracking (members and guests, once only, capped duration)
  - ratings (must have played; no self-rating), comments, favourites, follows
  - exact statistics; discovery, search and recommendations
  - version releases with notes and parent chain; dashboard analytics and retention
  - server drafts; remix attribution; collections, portfolio, profiles, achievements
  - reports and moderation actions, roles, curation, audit log
  - suspension; test-mode marketplace splits and entitlements
  - rate limits; account deletion with anonymised aggregates
  - payments disabled by default; file-store servers report the platform unavailable
- **Browser, PostgreSQL:**
  - The creator loop across three browser contexts, through the UI: publish → discover/search → play → stats → rate/comment/favourite/follow → dashboard → v2 → profile and recommendations → report/hide/unhide → test-mode shop → account deletion.
  - Guest play via a private preview link counts in the owner's analytics; guests are refused the dashboard and admin pages.
- **Unit:** revenue splits (integer cents always sum); `PAYMENTS_MODE` must be `disabled` in production; `ADMIN_EMAILS` parsing.

### Bugs found by testing and fixed (v0.7)

- Migration 0005 used a non-IMMUTABLE function in an index expression and failed on PostgreSQL.
- `GET /api/games` collided with the v0.5 game-types route; that route is now `/api/game-types`.
- Studio autosave race: a timer scheduled before publishing overwrote the project's new game link, so the next publish created a duplicate game instead of a new version.
- Plays started from a private preview link weren't recorded, because the preview token wasn't passed through.

### Partial / not verified (v0.7)

- **No real payments.** Payment processing, KYC/tax, refunds and payouts are not implemented. Payments are disabled or test-mode only.
- **Session scores are client-reported.** Scores recorded with play sessions are labelled "self-reported"; only challenge scores are replay-verified.
- **No email verification, password reset, 2FA or automated content filtering.**
- **Rate limits are per process.**
- **The platform requires PostgreSQL.** The file-store mode shows originals, dailies and quick publishes only.

---

# v0.6 status (still applicable)

v0.6 replaces the inspector-only editor with **MOD Studio**, a visual workspace with a typed rules graph that runs inside the game runtime. Spec schema v4. Details: [docs/STUDIO.md](docs/STUDIO.md). Earlier sections below remain accurate, except where noted.

## v0.6 verification run

| Suite | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `TEST_DATABASE_URL=… npm test` | **103 / 103 pass** |
| `npm run test:e2e` (file store) | **18 / 18 pass** (twice in a row) |
| `E2E_DATABASE_URL=… npx playwright test` | **18 / 18 pass** |

### Implemented + tested (v0.6)

- **Graph compiler:**
  - Every required node category is present, with typed ports.
  - Rejected with clear messages: unknown node types, type mismatches, duplicate inputs, unconnected required inputs, bad or unknown parameters, effects the game doesn't support, cycles (nodes listed), oversize graphs.
  - Execution is in topological order.
- **The graph produces real behaviour** (unit):
  - *volatility > threshold ⇒ storm intensity ↑ and factory efficiency ↓* gives more storms (more than 1.5×) and less output (under 0.8×) over 15 seeds.
  - A rise-mode notification fires once.
  - Without the graph, play is identical to before.
- **Custom content:**
  - Custom resource variables and replace-mode objectives can win a game.
  - Volatility timer spawns and speed modifiers work.
  - Narrative Wars resource and difficulty nodes work.
  - Replays with rules are exact.
- **Spec v4:**
  - Graph issues come back with paths.
  - Cover images are checked by magic bytes (SVG, script URLs and fake PNGs rejected).
  - Custom Market Objects work in bindings and graphs; built-in ids can't be shadowed.
  - The engine resolves graph Market Object inputs, including custom ones.
  - v0.2 specs still round-trip unchanged.
- **HTTP:** a v4 publish with graph and cover; invalid graphs, unknown node types (e.g. `script`) and SVG covers rejected; challenges built from rules-driven specs verify by server replay, with rules included in the replay.
- **Browser** (Playwright):
  - **Acceptance:** archetype → drag-connected Market Object rule → objective and appearance → test → publish → play at the public URL, with the rule notification and timeline present.
  - Invalid graphs block publishing; cycle options are disabled.
  - Templates, version restore, export (no market data) and import (valid and invalid), remix attribution and parent link.
  - The account flow publishes from the studio as a verified creator.

### Bugs found while testing the studio (fixed)

- Three React render loops (unstable memo dependencies, an empty-graph fallback, and an un-memoized React Flow selection handler) crashed the workspace. An error boundary now shows any crash instead of a blank page.
- Rebuilding React Flow nodes dropped their measurements, so connections stopped rendering.
- Market City dropped `m:` market inputs from its parameters, so graph market inputs read 0.

### Partial / not verified (v0.6)

- **Studio drafts are per device (localStorage).** No server drafts, private previews or collaboration yet.
- **Live and historical testing** depends on a server CoinGecko key; it's exercised only with mocked data in unit tests.
- **Mobile:** the studio is usable at desktop widths; on mobile the layout stacks, but editing graphs on touch screens is not optimised.

---

# v0.5 status (still applicable)

v0.5 turns the runtime into a market-powered game engine and completes three games: Market City (rules v2), Volatility (rules v2) and Narrative Wars (rules v1). Rules and balance evidence: [docs/GAMES.md](docs/GAMES.md). The v0.4 and v0.3 sections below remain accurate, except where noted.

## v0.5 verification run

| Suite | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `TEST_DATABASE_URL=… npm test` | **93 / 93 pass** |
| `npm test` without PostgreSQL | 86 pass, 7 PostgreSQL tests skipped |
| `npm run test:e2e` (file store) | **18 / 18 pass** (run twice in a row) |
| `E2E_DATABASE_URL=… npx playwright test` | **18 / 18 pass** |
| `npm run db:migrate` on the dev database | Applied `0004_scores_daily` |

### Implemented + tested (v0.5)

**Rules runtime:**
- Serializable seeded RNG.
- `completeParams`: required and optional bindings, neutral defaults.
- Replay reproduces the exact final state for all three games.
- Replay rejects malformed, illegal, post-game, over-limit and wrong-rules-version actions.

**Market City:**
- Liquidity-driven construction slots and credit line; unlock rules; a choice event blocks the turn until it's resolved.
- Deterministic months.
- Volatility raises storm frequency (more than twice as many storms at 100 vs 0).
- A strategist wins ≥ 8/10 in neutral, bullish and calm markets; passive play wins 0; easy beats hard.

**Volatility:**
- Identical seed and inputs produce an identical layout (daily equivalence).
- Liquidity → density, volatility → moving obstacles, activity → events.
- Every barrier gap stays passable at all times.
- `run(n)` equals n single ticks; movement accelerates rather than teleporting.
- The planner completes ≥ 5/6 runs; idle completes 0.
- Invulnerability frames; assist mode halves the score.

**Narrative Wars:**
- Narratives move credits only, bounded to 0.94–1.06.
- Adjacency, orders, troops and ownership are validated.
- AI keeps world invariants and expands.
- A strategist wins at least once with every narrative against them, but doesn't win every time with all in their favour; passive play wins 0; every game ends.

**Competition** (HTTP):
- Challenge play settings are validated.
- Scores verified by server replay for all three games.
- A false client score → 409; unfinished, malformed or forged runs → rejected.
- Leaderboards order scores and don't expose replay logs.
- Daily challenges are stable across requests.
- Signed-in progression works.
- PostgreSQL: score ordering, daily first-writer-wins, `play` immutability.

**Browser gameplay** (Playwright):
- *Market City* played through the UI from founding to game over (all 30 months), then restarted.
- *Market City* decisions change state; save → reload → resume restores the exact month and credits.
- *Market City* storm scenario shows higher hazard risk.
- *Market City* **won through the UI** on a locked challenge, with a server-verified score.
- *Volatility*: start, steer, pause and resume with P/Esc, crash to game over, restart.
- *Volatility*: touch hold buttons; high-contrast and reduced-motion settings persist.
- *Narrative Wars*: build, attack, end turns to game over, restart.
- *Narrative Wars* **won through the UI** on a locked challenge, with a server-verified score.
- Challenge: locked settings, identical inputs in a second browser, verified score, leaderboard.
- Daily challenge: stable across reloads, playable.
- No console errors across these flows.

### Bugs found by gameplay testing and fixed

- A Narrative Wars troop-count change re-rendered the panel while the input was blurring, which threw a DOM error.
- Small integer incomes in Narrative Wars distorted the ±6% narrative bound to about ±40%; incomes now use one-decimal precision.
- Initial balance problems: Market City storms bankrupted every city, Volatility was not completable at neutral markets, and Narrative Wars narratives decided outcomes. All were retuned against simulation (docs/GAMES.md).

### Partial / not verified (v0.5)

- **Volatility victory through the real UI:** not tested. Real-time input timing can't be scripted deterministically; victory is verified via server replay of a planner's input log.
- **Balance is tuned with scripted bots,** not human playtesting.
- **No cloud saves:** saves are per device (localStorage).
- **Hard difficulty unlocks client-side only** (challenges fix their own difficulty).
- **Narrative Wars has no real-time multiplayer.** Asynchronous competition works via challenges, dailies and leaderboards.
- **Daily challenges use live data only when the server has a CoinGecko key;** without one they are labelled sandbox days.

---

# v0.4 status (still applicable)

v0.4 adds the market intelligence infrastructure: CoinGecko gateway, Market Object SDK, live/historical/sandbox modes, challenge captures and the Market Intelligence page. Details: [docs/MARKET_DATA.md](docs/MARKET_DATA.md). The v0.3 sections below remain accurate, except where noted.

## v0.4 verification run

Environment: macOS arm64, Node 26.7.0, PostgreSQL 16.14 (local), Chromium 159 (Playwright 1.65.2). **No CoinGecko API key was available.**

| Suite | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `TEST_DATABASE_URL=… npm test` (unit + HTTP + PostgreSQL) | **82 / 82 pass**, 0 skipped |
| `npm test` without PostgreSQL | 76 pass, 6 PostgreSQL tests skipped |
| `npm run test:e2e` (file store) | **12 / 12 pass** |
| `E2E_DATABASE_URL=… npx playwright test` | **12 / 12 pass** |
| `npm run db:migrate` on the v0.3 dev database | Applied `0003_market_captures` |

New tests:
- `tests/unit/market-sdk.test.ts`, `market-ingestion.test.ts`, `market-modes.test.ts` (37 tests)
- 2 HTTP integration tests, 1 PostgreSQL test
- 3 Playwright tests: Market Intelligence, challenge, Market Object binding

### Implemented + tested (v0.4)

- **Provider mapping:**
  - documented field names; numeric strings accepted;
  - missing or non-numeric values → null, never 0;
  - malformed payloads rejected;
  - trailing intraday `market_chart` point and incomplete OHLCV day dropped;
  - error codes mapped: 401/10002/10010/10011 → key rejected; 10005 → plan restricted; 429 + Retry-After; 400/10014; 5xx.
- **Ingestion:**
  - cache with per-request TTL and dataset minimums;
  - single-flight de-duplication;
  - coin (≤ 250) and pool (≤ 30) batching;
  - history bucketing;
  - per-family exponential backoff, plus a global pause on a rejected key;
  - daily and monthly credit budgets (only HTTP 200 consumes credit);
  - rolling per-minute rate limit with a bounded queue;
  - last-good fallback limited by each object's policy;
  - 24 h retention ceiling;
  - credentials only in the documented header (not in URLs, responses or logs).
- **Scale:** 1,000 concurrent players evaluating all 19 built-ins → ≤ 8 upstream calls; a repeat within the refresh interval → 0.
- **Market Object SDK:**
  - schema v1 with every required field;
  - static analysis (value kinds, catalogue membership, size limits);
  - transforms checked against exact expected values: SMA, EMA, log/simple returns, pctChange, realized volatility (closed form), normalize, invert, clamp, scale, threshold, weighted (reject/renormalize), relative (difference/ratio/% difference);
  - staleness flag/reject; output inversion; last-good bounds.
- **All 19 built-in objects** are valid. The range proxy is labelled as not volatility; realized volatility is a separate calculation.
- **Modes:**
  - live (mocked, documentation-shaped responses), with data and retrieval timestamps, provenance and attribution sources;
  - historical as-of computation from daily range data, including date validation and missing-dataset reporting;
  - sandbox: deterministic, seedable, labelled synthetic; all 19 objects evaluate.
- **No synthetic fallback:** live and historical failures (no key, outage, exhausted budget) yield unavailable readings or explicit errors.
- **Legacy compatibility:** inline v1–v3 rules produce exactly the v0.2 parameters in every sandbox scenario for both games.
- **Recorded series:** liquidity change is unavailable after one observation and correct after two.
- **Challenges:**
  - identical parameters for every player; stable SHA-256 input hash;
  - raw values withheld after retention on read and purged by the sweep; game inputs survive;
  - PostgreSQL trigger blocks any edit except clearing raw values;
  - creation refused when an input is unavailable.
- **API:** catalog, object readings, evaluation lab validation with field paths, resolve, challenges, the `demo` alias, and startup refusal when `CG_RETENTION_HOURS` > 24.
- **Browser** (Playwright):
  - Market Intelligence: catalogue, attribution links, inspect object, trace, scenario change alters output, invalid definition shows its path, live mode without a key errors;
  - a challenge link opened in a second browser page shows identical inputs and the game plays;
  - studio binds a parameter to a Market Object, previews, publishes, and the player shows the binding;
  - no horizontal overflow at 375 px on `/mod/market`.

### Implemented, not verified (v0.4)

- **Every live CoinGecko request with a real key.** Field names for `/coins/markets` (with `price_change_percentage`), `/coins/{id}/market_chart`, `/market_chart/range` (YYYY-MM-DD) and `/coins/categories` were confirmed with keyless public calls on 2026-12-02. Trending pools, new pools, multi-pool and pool OHLCV are implemented from the documentation only; keyless on-chain calls returned 401/429.
- **The `solana` network id against `/onchain/networks`.** It is inferred from documented pool ids.
- **Plan-specific limits:** Demo history depth, Basic multi-pool limit, and `interval=daily` behaviour on each plan.
- **The hourly retention sweep timer** (the purge function itself is tested).

### Partial (v0.4)

- **Usage counters are not persistent.** Budget, rate-limit and recorder state are in memory, per process, and reset on restart. CoinGecko's own dashboard remains authoritative.
- **Custom Market Objects** can be evaluated in the lab, but specs can reference only built-ins. They cannot be saved or shared yet.
- **No user-facing data deletion.** The API terms §6.1.3 deletion-on-request has no user action; captures hold no personal data.
- **Pool samples cover page 1 only** (≤ 20 pools).
- **The live per-client limit isn't credit-aware.** It is 120 requests/min. A client asking for many distinct uncached assets can still spend credits up to the global budget.

### Planned (v0.4)

- Persisted, shareable custom Market Objects.
- Persistent or shared usage accounting (Postgres/Redis).
- Optional background warming of popular objects.
- `/rwas/*` endpoints, once their response schema can be verified.
- Streaming or WebSocket data.

---

# v0.3 status (still applicable)

Status labels used below:
- **Implemented + tested:** code exists and an automated test or Playwright run verified it in this build.
- **Implemented, not verified:** code exists but nothing verified it end to end, usually because it needs something unavailable here (a real API key, a deployment).
- **Partial:** some of the capability exists; the gaps are listed.
- **Planned:** does not exist yet.

## Verification run (this build)

Environment: macOS arm64, Node 26.7.0, PostgreSQL 16.14 (local), Chromium 159 (Playwright 1.65.2).

| Suite | Command | Result |
|---|---|---|
| v0.2 baseline before changes | `npm test` (old JS tests) | 12 / 12 pass |
| v0.2 baseline in browser | Playwright smoke (8 tests, written from HANDOFF.md checks) | 8 / 8 pass |
| Typecheck | `npm run typecheck` | 0 errors |
| Unit + integration, PostgreSQL enabled | `TEST_DATABASE_URL=… npm test` | **56 / 56 pass**, 0 skipped |
| Browser E2E, file storage | `npm run test:e2e` | **9 / 9 pass** |
| Browser E2E, PostgreSQL storage | `E2E_DATABASE_URL=… npx playwright test` | **9 / 9 pass** |
| Migration CLI | `npm run db:migrate` (twice) | Applied 0001, 0002; second run "already up to date" |
| Legacy import CLI | `npm run db:import-legacy -- tests/fixtures/v0.2-publications.json` (twice) | 3 imported, then 3 skipped |

All 12 original v0.2 unit/HTTP assertions were ported to `tests/unit/runtime.test.ts` and `tests/integration/http.test.ts` and still pass. Without `TEST_DATABASE_URL`, the 5 PostgreSQL tests report as skipped rather than passing.

## Implemented + tested

**Game runtime**
- Market City: 12 turns, purchases, storms, scoring, restart. Rules unchanged from v0.2. (unit + E2E)
- Volatility: pure simulation (start, tick, steer); frame delta capped against tunnelling; deterministic course; crash and completion outcomes; pause/resume in the renderer. (unit + E2E)
- `GameDefinition` contract and registry; the spec schema derives targets and bounds from the registry. (unit)
- Market Object rules: normalize, clamp, and missing data → `null`, never zero; the game refuses to start with missing inputs. (unit)

**Market intelligence**
- Demo scenarios (normal / storm / quiet) clearly labelled synthetic. (unit + E2E)
- CoinGecko gateway with mocked upstream: payload validation, TTL cache with cache age, in-flight de-duplication, per-source exponential backoff, daily request budget, wrapped network errors. (unit)
- Live mode without a key returns `LIVE_DATA_NOT_CONFIGURED` and the UI shows an error, never demo data. (integration + E2E)

**Specs and compatibility**
- Versioned spec schema (v2) with v1 → v2 upgrade; structured field-level issues; unknown versions rejected; unknown fields stripped. (unit)
- v0.2 clients posting v1 specs still publish. (integration)
- v0.2 `.storage/publications.json` loads in place through the file store. (unit)
- v0.2 → PostgreSQL import preserves IDs, timestamps and parents, and is idempotent. (unit + PostgreSQL + CLI)

**Persistence**
- PostgreSQL repository: publications, users, sessions. (PostgreSQL integration)
- Versioned migrations: ordered, transactional, advisory-locked, checksum drift detected. (PostgreSQL integration)
- Database-level immutability of published versions (trigger); FK-protected remix parents. (PostgreSQL integration)
- Auto-migrate on start, publish, remix and persistence across restart on PostgreSQL. (PostgreSQL integration + E2E)
- JSON file store with atomic writes for development and tests. (integration + E2E)

**Creator studio and publishing**
- Inspector editing, client-side validation with the shared schema, live preview, publish, open, remix, parent link. (E2E)
- Publishing policy: anonymous publishing allowed by default outside production; when signed in, the author is the account name and the version is shown as "verified". (unit + integration + E2E)

**Authentication**
- Register, login, logout, `/api/auth/me`; scrypt passwords; hashed opaque session tokens; HttpOnly/SameSite cookie; expiry; duplicate email → 409. (unit + integration + E2E)

**Platform**
- Zod-validated environment with fail-fast startup; production requires `DATABASE_URL`. (unit + integration)
- Structured errors `{error, code, details, requestId}`; no internal message leakage. (unit + integration)
- Security: JSON-only POST (415), origin and `Sec-Fetch-Site` checks (403), 64 KB body cap (413), bounded rate limiters, security headers, HEAD support, static allowlist (no `/server.js`, no path traversal). (unit + integration)
- JSON-lines logging with request IDs and secret redaction. (unit; observed in dev server output)
- Mobile viewport (375 px): no horizontal overflow on discovery, player and studio. (E2E)

## Implemented, not verified

- **Live CoinGecko requests.** Superseded by the v0.4 section above.
- **Solana slot check** (`/api/solana`): caching and validation are written, but it was not called against a real RPC in tests.
- **`Secure` cookie flag in production.** It is set by code when `NODE_ENV=production`, but no HTTPS deployment exists to observe it.
- **CI workflow** (`.github/workflows/ci.yml`): never executed, because there is no git remote.
- **`docker-compose.yml`:** not started here; a local Homebrew PostgreSQL was used instead.
- **Session sweeper** (hourly `deleteExpired`): the query is covered indirectly; the timer itself was not observed firing.

## Partial

- **Authentication:** there is no email verification, password reset, account deletion, account lockout (only per-IP rate limiting) or OAuth/wallet sign-in.
- **Ownership:** publications record `owner_id`, but there is no "my publications" view and no owner-only actions such as unlisting.
- **Rate limits:** in-memory and per-process. Multiple instances would each enforce their own limits.
- **File store:** single-process only, capped at 1000 publications, users and sessions kept in JSON. Intended for development; production refuses to start without PostgreSQL.
- **CSP:** still allows `'unsafe-inline'` styles because the UI uses inline `style` attributes.
- **Data provenance:** retrieval time and cache age are shown; per-row upstream timestamps (`updatedAt`) are mapped but not displayed.

## Planned (not implemented)

- Node-based rules editor, draft saving, undo/redo, reusable Market Objects (HANDOFF prompt 2).
- Third game type (the `GameDefinition` interface is ready; no game exists).
- Moderation, reporting, takedown and deletion procedures; audit log.
- Historical scenario replay or streaming data.
- Deployment, monitoring and alerting; shared rate-limit store (e.g. Redis or Postgres) for multi-instance deployments.
- ESLint/Prettier configuration (only `tsc --strict` is enforced today).
- Wallet authentication, on-chain provenance, devnet tips. Product decisions on these are still open, and wagering, tokens and mainnet payments are explicitly excluded.

## Known blockers

1. **CoinGecko key:** live and historical data cannot be verified until an authorized key is provided. Run the Market Intelligence lab in live mode and `/api/market/status` first. Licensing for display and derived use (API terms §4.1.6, §6.2) also needs confirming.
2. **Deployment target:** none chosen. Production needs PostgreSQL, HTTPS (for `Secure` cookies) and `TRUST_PROXY=true` behind a proxy.
3. **Eligibility/licensing:** HANDOFF.md requires confirming hackathon eligibility for the shared FORGE foundation before submission. MOD v0.3 has no code dependency on it, but its history originates there.
4. **Not a git repository:** the change history from v0.2 exists only in this report. Initialise git before further work.
