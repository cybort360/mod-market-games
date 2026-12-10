# MOD: The market is your game engine

**Track:** Long Tail, a CoinGecko API hackathon on Solana. Consumer Apps.

**Status at 2026-12-10:** working hackathon build v0.14. The owner has approved public source publication and a synthetic-data public deployment. Everything in this document marked as verified was run on the author's machine. Fields that don't exist yet are marked **NOT YET AVAILABLE**. Nothing in this file is a projected or invented number.

| Field | Value |
|---|---|
| Public product URL | https://mod-production-1702c0e9.up.railway.app/mod/demo. Public synthetic-data demo. Production readiness passed on 10 December 2026. |
| Repository URL | https://github.com/cybort360/mod-market-games |
| Demo video (≤ 3 min) | 2:29 narrated, captioned MP4: https://github.com/cybort360/mod-market-games/releases/tag/hackathon-demo-v0.14. YouTube upload awaits the owner’s Chrome-profile selection. Source, captions, and verification are under videos/mod-demo. |
| CoinGecko API key | Claimed (Analyst access, `CG_PLAN=pro`). Live data **verified again 2026-12-10** with `npm run coingecko:check` (see §5). |

---

## 1. Concise description

MOD turns real market activity into programmable game mechanics. Anyone can play market-powered games, or build their own in a visual rules editor: bind a CoinGecko Market Object (such as Solana trending-pool liquidity) to a game parameter, wire rules on a canvas, test against live or labelled synthetic markets, then publish a versioned game that others can play and remix with credit.

## 2. Detailed product description

**Players** open MOD and play straight away, with no account or wallet. There are three original games:

| Game | What you do | What the market controls |
|---|---|---|
| **Market City** | Build a harbour city over 30 months. | Production, storms, build capacity, sector boosts. |
| **Volatility** | Fly an arcade course. | Debris density from Solana trending-pool liquidity, speed from SOL momentum, motion from volatility, events from on-chain transactions. |
| **Narrative Wars** | Command a faction on a strategy map. | Each army's economy, funded by its sector's (L1, DeFi, Meme, RWA) market-cap change. |

- **Markets set the conditions; decisions decide the outcome.** Each session locks its inputs at the start, so the game is fair and repeatable.
- **Daily and locked challenges** give every player identical inputs and seed. The server **replays every submitted move** before a score reaches the leaderboard.

**Creators** use MOD Studio, a node-based rules editor:
- **Game types:** start from a type, a template, or a remix.
- **Market Objects:** 25 built-in objects with documented provenance and methodology, plus custom objects.
- **Rules graph:** 30 typed node kinds (inputs, transforms, logic, actions, outputs). Cycle detection and type checking run on every edit; graphs are limited to 64 nodes and 128 edges.
- **Testing:** an integrated preview runs the **real game runtime** against live data or a sandbox scenario, with a rules debugger and timeline.
- **Publishing:** immutable versions with release notes, public, unlisted or private. Each game gets its own page with real play statistics, ratings, comments and version history.
- **Remixing:** a remix records its parent game and credits the original creator on the game page and on both profiles.

**What makes MOD a creation platform, not a set of hardcoded games:**
- The three flagships are themselves **specs**: data files that use the same schema, validation, runtime and publishing path as any creator's game.
- In the verified demo (§8), a new game was created from a blank game type and rebound to a different Market Object. Its mapping was changed, which changed gameplay under the same market. It was then published, played publicly and remixed by a second account, all with no code changes.
- Creators cannot run arbitrary code: there is no creator JavaScript, no expression evaluation, no network access.

**Community layer:** discovery (featured, trending, recommendations, search), creator dashboard with retention analytics, profiles, follows, favourites, collections, reports and moderation, account deletion.

## 3. Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Storefront + game pages<br/>vanilla TS, lazy route chunks]
    GR[Game renderers<br/>SVG / Canvas]
    ST[MOD Studio<br/>React + React Flow]
    WL[Wallet Standard adapter<br/>optional]
  end
  subgraph "MOD server (one Node 24 process)"
    API[HTTP API<br/>validation · rate limits · CSRF · CSP]
    SPEC[Spec schema v4 +<br/>graph compiler]
    RT[Deterministic game runtime<br/>replay verification]
    MKT[Market engine<br/>Market Object SDK · live / historical / sandbox]
    ING[CoinGecko gateway<br/>budgets · batching · single-flight · ≤24h retention]
    SOL[Solana service<br/>SIWS challenges · tx verification]
    OPS[Metrics · alerts · maintenance]
  end
  PG[(PostgreSQL<br/>migrations 0001–0006)]
  CG[(CoinGecko API +<br/>GeckoTerminal on-chain)]
  RPC[(Solana RPC<br/>devnet · mainnet read-only)]
  UI --> API
  ST --> API
  GR --> RT
  WL -- signs --> RPC
  API --> SPEC --> RT
  API --> MKT --> ING --> CG
  API --> SOL --> RPC
  API --> PG
  RT -. same code in browser and server .- GR
```

- **The same runtime runs on both sides.** The deterministic game runtime (`src/game`) executes in the browser for play and on the server for score verification.
- **Market data stays server-side.** It is fetched only through MOD's gateway; the API key never reaches the browser.
- **Details:** [ARCHITECTURE.md](ARCHITECTURE.md), [docs/MARKET_DATA.md](docs/MARKET_DATA.md), [docs/GAMES.md](docs/GAMES.md), [docs/STUDIO.md](docs/STUDIO.md).

## 4. How the CoinGecko API is used

- **Endpoints** (server-side only, key sent as the documented header):
  - `/coins/markets`
  - `/coins/{id}/market_chart` and `/market_chart/range`
  - `/coins/categories`
  - GeckoTerminal on-chain `/onchain/networks/solana/trending_pools`, `/new_pools`, `/pools/multi/{addresses}`, `/pools/{address}/ohlcv/day`
- **Market Object SDK:** 25 built-in objects turn API fields into game inputs through declared, inspectable transforms:
  - normalization, percent change, moving averages, EMA spread, realized volatility (sample stdev of daily log returns × √365), relative performance, weighted composites, thresholds
  - aggregates over the first page of Solana trending pools: Σ liquidity, Σ 24h volume, transactions, activity acceleration
  - Each reading carries provider, retrieval time, data timestamp, status and a trace. The Market Objects page lets anyone inspect and test them.
- **Long tail on Solana:** the on-chain objects read **trending and newly created Solana DEX pools**, which is the long tail the hackathon targets. For example, Volatility's debris density comes from trending-pool liquidity.
- **Three clearly separated modes:**
  - **Live:** real API.
  - **Historical replay:** pick a window (7, 30, 90, 180 or 365 days) and each City month, Wars turn or Volatility course segment uses the next real market day. Inputs with no history in the API (trending pools, categories, the 24h range) use **declared, labelled proxies** (e.g. SOL market cap for trending-pool liquidity). Verified live: all three flagships resolved every day of a 30-day window for 1–4 credits.
  - **Endless mode:** each game has an Endless option (no term or turn limit; Volatility's course never ends and keeps speeding up).
  - **Sandbox:** deterministic synthetic scenarios, always labelled "SANDBOX · synthetic … not market data". A failed live request is **never** replaced with synthetic data; the reading is reported unavailable.
- **Gateway:** daily and monthly credit budgets, upstream rate limit, per-endpoint exponential backoff, batching (up to 250 coins or 30 pools per call), single-flight de-duplication, and in-memory retention of 24 h or less.
- **Attribution:** "Data by CoinGecko API" beside the data, and "Powered by CoinGecko" plus "On-chain data provided by GeckoTerminal" in every page footer.
- **Licensing gate:** live and historical *locked* challenges store derived parameters, which API terms §6.2 restricts. They stay disabled until rights are confirmed (`MARKET_DATA_LICENSE`); see [docs/LICENSING.md](docs/LICENSING.md).

## 5. CoinGecko verification: what is real and what is synthetic

| Claim | Evidence | Status |
|---|---|---|
| Gateway logic (budgets, batching, backoff, 429/401 handling, retention, malformed payloads, no synthetic fallback) | 15+ unit tests against documentation-shaped fixtures | **Verified (fixtures)** |
| Live mode without a key refuses with an explicit error and shows no demo data | Browser test `live mode without a server key…` | **Verified** |
| Market conditions change gameplay | Unit test (Solana trending-pool liquidity reshapes the Volatility course); browser demo with sandbox scenarios | **Verified with sandbox and fixtures** |
| **Authenticated live CoinGecko responses** | `npm run coingecko:check`, run 2026-12-03 16:17 UTC with the hackathon key | **VERIFIED: 24 / 25 live readings** from CoinGecko and GeckoTerminal (Solana trending and new pools), each with a retrieval timestamp. All three flagships resolved every parameter from live data; 7 credits used. The one miss, the 6 h liquidity change, correctly reports "not enough observations" because it needs two MOD-recorded observations over time. |

## 6. How Solana is used

| Integration | How it works | Verified by |
|---|---|---|
| **Solana on-chain market data drives gameplay** | GeckoTerminal trending and new Solana pools → Market Objects → game parameters | Authenticated CoinGecko and GeckoTerminal responses verified again 2026-12-10. All game bindings resolved. See §5 and docs/HACKATHON_VERIFICATION.md. |
| **Verified token and pool links** | A creator links a game to real Solana mints or pools; MOD verifies the account read-only on **mainnet-beta** (SPL Token or Token-2022 mint, decimals; pools must be program-owned, non-executable accounts) | **Real network:** the USDC mint (6 decimals) and wrapped SOL mint (9 decimals) verified in the browser demo; the Token Program address correctly refused as "not a mint"; `npm run solana:check` passes 5 of 5 |
| Wallet sign-in and creator identity | Wallet Standard; server-issued, expiring, single-use Sign-In-With-Solana challenge; ed25519 verified server-side; replay-protected | Real ed25519 keys in tests; browser test with an injected test wallet. No third-party wallet extension was tested. |
| Publication provenance | Memo `mod:v1:pub:<version>:<sha256(spec)>` signed by the creator's wallet on devnet, confirmed server-side | Local **mock** RPC (decodes real wire transactions, checks signatures). Not yet executed on real devnet. |
| Achievement attestations | MOD's ed25519 attestor key signs replay-verified scores; optional devnet memo anchor | Real cryptography; anchor tested on the mock RPC |
| Devnet tips (95/5) and purchases (85/15) | Full disclosure before signing; System transfers + SPL Memo; server verifies payer, recipients, exact lamports, memo, success and time window; idempotent | Mock RPC. The devnet airdrop API returns HTTP 410, so no real devnet payment was made. Mainnet payments are blocked at startup. |

- **No custom on-chain program, no token, no market data on-chain.** Details: [docs/SOLANA.md](docs/SOLANA.md).

## 7. User journey

1. **First visit:** `/mod/demo` compares original and reversed liquidity mappings against one shared snapshot and game seed 7. Each preview uses the real course generator, and either version is playable. The landing page says "The market is your game engine." An interactive sandbox demonstration switches between Quiet, Normal and Storm scenarios, and the Volatility course redraws accordingly (Storm: $3.6M of trending-pool liquidity gives density 65; Quiet: $31.2M gives 43).
2. **Play:** open a flagship, read the short tutorial, play. The game shows exactly which market inputs shaped this session and whether they are live or synthetic.
3. **Compete:** take today's challenge. Same inputs and seed for everyone; the score is verified by server replay.
4. **Create:** open the studio, pick a game type, bind Market Objects to parameters or wire a rules graph, and test in the preview.
5. **Publish:** choose visibility and release notes. The game gets its own page; play statistics, ratings and comments come from real activity.
6. **Grow:** others remix the game, with credit shown on the remix page and both profiles. The creator dashboard shows sessions, retention and completion.
7. **Optional, on Solana:** link a wallet for portable identity, verify linked tokens, anchor provenance, receive attestations.

## 8. Verified demonstration (run 2026-12-03 in Chromium on localhost, PostgreSQL)

| # | Step | Observed result |
|---|---|---|
| 1 | Discovery page | Landing, live scenario demo, discovery rows |
| 2 | Play a flagship | Volatility run: score, hull and course progress update |
| 3 | Markets → gameplay | Normal → Storm sandbox scenario: density 55.1 → 64.8, speed 128 → 142, volatility 41 → 90, labelled "SANDBOX · synthetic … not market data". With **live** data selected: density 51.4, labelled "LIVE · CoinGecko" with retrieval time and attribution. |
| 4–5 | Studio, new game from the Volatility type | Blank project created, validation "Valid ✓" |
| 6 | Bind a Market Object | Debris density ← **Solana trending-pool liquidity**, output 90 → 20 |
| 7 | Change the rule | Same storm market: density **64.8 → 42.4** after inverting the mapping to 10 → 100. On live data: 51.4 → 59.7. |
| 8 | Publish | "Liquidity Drift" published publicly with release notes |
| 9 | Play the public version | Public page lists the binding; the published version kept its inverted rule under storm |
| 10 | Remix by another account | "Liquidity Drift remix" by Remix Pilot; the page shows "Remix of **Liquidity Drift** by **Demo Creator**"; the original is unchanged |
| 11 | Solana | Real mainnet verification of the USDC and wrapped SOL mints on the remix page; non-mint refused |

**Re-measured after recalibration:** the numbers in rows 3 and 7 were re-measured after the Market Object recalibration below. Row 3 comes from the play page; row 7 comes from `/api/market/resolve`, the same call the studio preview makes. The first demo run used the old linear ranges (Storm density 79.9 → 23.0).

**Defects found during the demo and fixed:**
- The remix page didn't name or link the original game and its creator.
- The studio minimap covered graph nodes.
- The collapsed studio rail leaked a "Dashboard" label.
- The landing scenario demo had a race where an older response could win (found by a test).
- **Calibration** (found by the first live run): the Solana trending-pool objects used linear ranges ($0–5M liquidity, $0–10M volume, 0–200K transactions), set without live data. They all saturated at 100 on real values ($13.6M, $55M, 844K), so live gameplay couldn't react to Solana activity. The ranges were recalibrated on a log scale against five live samples; live outputs are now 55, 50, 48 and 39. Details: [docs/MARKET_DATA.md](docs/MARKET_DATA.md).

## 9. Screenshots (captured by `npm run screenshots` from the running app)

They were captured from a **local development database**. Every account in them ("Ada Okafor", "Demo Creator", "Remix Pilot") is a test account created during development and the demo, and their play counts come from those test sessions. They are not real users or traction.

| | |
|---|---|
| ![Rule comparison](docs/screenshots/hackathon/comparison-desktop.png) | ![Studio workspace](docs/screenshots/hackathon/studio-workspace-desktop.png) |
| ![Visual object editor](docs/screenshots/hackathon/studio-object-editor-desktop.png) | ![War controls](docs/screenshots/hackathon/wars-controls-desktop.png) |

More in [docs/screenshots](docs/screenshots): Market City, Narrative Wars, published game, Solana verified links, Market Objects, mobile.

## 10. Installation

Requirements: Node ≥ 22.18 (tested on 26) and optionally PostgreSQL 14+.

```bash
npm install
cp .env.example .env
npm run dev
```

Then open http://localhost:3000/mod. Without further setup, sandbox data and the JSON file store work.

For the full platform (accounts, publishing, community, Solana), add PostgreSQL:

```bash
npm run db:up
```

Set `DATABASE_URL=postgres://mod:mod@127.0.0.1:5432/mod` in `.env`, then run `npm run dev` again; migrations apply automatically in development. For live data, set `CG_API_KEY` and `CG_PLAN` in `.env`, then verify:

```bash
npm run coingecko:check
```

Tests:

```bash
npm run typecheck
TEST_DATABASE_URL=postgres://…/mod_test npm test
npm run test:e2e
npm run solana:check
```

## 11. Business model (proposed, not operating)

- **Revenue splits** (implemented and tested in test mode and devnet; disabled in production): 85% creator / 15% MOD on paid games, premium templates and cosmetics; 95% / 5% on tips.
- **Possible later tiers:** creator Pro (larger games, private playtests, analytics exports) and sponsored challenges.
- **None of this is live.** There are no real payments, no revenue and no users beyond test accounts. Real payments need a processor or mainnet release plus legal and compliance review (see §13).

## 12. Competitive differentiation

| Category | What they do | What MOD adds |
|---|---|---|
| Game creation platforms (e.g. Roblox Studio) | Powerful creation tools | No market data as a game input |
| Crypto games and prediction or trading games | Market engagement | Usually built around wagering or tokens. MOD has **none**: markets shape the world, and skill decides the outcome. |
| Market dashboards | Inform | MOD makes the data *felt* through play |

**MOD's specific combination:**
- a documented Market Object SDK with provenance
- a typed, validated, sandboxed rules graph that anyone can author
- deterministic replay-verified competition on identical market inputs
- versioned publishing with remix attribution

## 13. Known limitations and security assumptions

**Release blockers:**
- Public source publication and a synthetic-data deployment are authorized. The owner subsequently approved server-only CoinGecko key storage and confirmed public live-use rights. Public live requests are now enabled with enforced budgets. Payments remain disabled. The final video status appears in the submission fields above.
- Live CoinGecko data verified again 2026-12-10: 24 / 25 readings, every game binding resolved. Six-hour change needs accumulated observations.
- Real devnet transactions not executed.
- No third-party wallet tested.
- Terms, privacy and creator rules are now implemented. Owner/legal review is still needed before claiming compliance with CoinGecko API terms §7.1.
- No email verification, password reset or 2FA.
- Automated desktop and mobile accessibility checks cover the main surfaces. Current results appear in docs/HACKATHON_VERIFICATION.md.
- Rate limits and caches are per process (single instance).

**Data licensing:** see [docs/LICENSING.md](docs/LICENSING.md). Live and historical locked challenges are gated off until CoinGecko confirms rights.

**Security** ([BUILD_STATUS.md](BUILD_STATUS.md)):
- CSP and HSTS; same-origin and JSON-only writes.
- Parameterized SQL; validated, bounded specs; server-side score replay.
- scrypt passwords with bounded concurrency; per-client and per-account rate limits; storage quotas.
- Secrets never sent to clients or logs.
- **Assumptions:** a single app instance behind a TLS proxy; the RPC and the provider report truthfully; devnet settlement at `confirmed` commitment.

## 14. Roadmap

**Submission preparation:**
1. Public repository created at cybort360/mod-market-games. Source publication is authorized.
2. Public Railway deployment supports live CoinGecko requests following owner approval. Synthetic practice remains available.
3. The actual-browser video is rendered and reviewed at 2:29, with local narration and captions.
4. Origin disclosure is complete. Organizer confirmation is not obtained (§15).
5. Human playtests and another full release rehearsal were skipped at the owner’s request.

**Next:**
- A real-wallet devnet run (manual procedure in docs/SOLANA.md §9).
- Terms of service and privacy policy.
- Email verification and password reset.
- More game types beyond the three archetypes.
- Shareable challenge cards.

**Later:** creator monetisation, after licensing, legal and payment reviews.

## 15. Origin and eligibility disclosure

MOD inherits a shared FORGE foundation. The separate hackathon feature is a comparison that resolves one Solana trending-pool liquidity snapshot into two playable rule mappings, then carries the selected mapping through guided creation, repeatable testing, immutable publication and attributed remixing.

The first standalone Git commit is `84cf7a9`, on 10 December 2026 at 00:43:31 +01:00. It contains both the new feature and inherited code. This repository does not prove the original v0.2 baseline's authoring date. Later 10 December commits record the current controls and Studio improvements. Earlier development dates in BUILD_STATUS.md are project notes, not independent Git evidence.

The official listing permits an existing project with a new, clearly separate feature built from 1 December and described in the README. This document identifies the separate feature and discloses the inherited foundation. Organizer confirmation has not been obtained. No approval is claimed, and no organizer message has been sent.

Full evidence: [origin disclosure](docs/submission/ORIGIN.md). A [draft organizer question](docs/submission/ORGANIZER_MESSAGE.md) is prepared for review.

Rules and judging source: [official Consumer Apps listing](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data), checked 10 December 2026. The entry is intended for this one track.
