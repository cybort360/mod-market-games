# MOD: The market is your game engine

**MOD public platform.** MOD is a standalone platform for creating, playing, publishing and remixing games whose mechanics are driven by financial market data. It is an independent product with no dependency on FOUNDRY/FORGE.

- **Play and create:** [open MOD](https://mod-production-1702c0e9.up.railway.app/mod). Play originals without an account, or open Studio to create a game. [Optional guided comparison](https://mod-production-1702c0e9.up.railway.app/mod/demo). Public live CoinGecko and GeckoTerminal requests are enabled. Synthetic practice scenarios remain explicitly labelled. Public readiness passed on 10 December 2026. Deployment evidence is recorded in [submission verification](docs/HACKATHON_VERIFICATION.md).
- **Source:** [cybort360/mod-market-games](https://github.com/cybort360/mod-market-games).
- **Demo video:** [2:29 narrated, captioned MP4 and subtitle file](https://github.com/cybort360/mod-market-games/releases/tag/hackathon-demo-v0.14). [Watch on YouTube](https://youtu.be/Py77_WNicuK), link supplied by the owner.
- **Current verification:** [docs/HACKATHON_VERIFICATION.md](docs/HACKATHON_VERIFICATION.md)
- **Architecture:** [ARCHITECTURE.md](ARCHITECTURE.md)
- **Market data sources, calculations and limitations:** [docs/MARKET_DATA.md](docs/MARKET_DATA.md)
- **Games, rules runtime, scoring and balance evidence:** [docs/GAMES.md](docs/GAMES.md)
- **MOD Studio, the visual rules graph and spec v4:** [docs/STUDIO.md](docs/STUDIO.md)
- **Distribution platform (discovery, profiles, dashboard, community, moderation, marketplace):** [docs/PLATFORM.md](docs/PLATFORM.md)
- **Optional Solana layer (wallet identity, provenance, attestations, devnet payments):** [docs/SOLANA.md](docs/SOLANA.md)
- **Design system, game identities and responsive behaviour:** [docs/DESIGN.md](docs/DESIGN.md)
- **Deployment, environment variables and licensing:** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md), [docs/LICENSING.md](docs/LICENSING.md)
- **What works and what is verified:** [BUILD_STATUS.md](BUILD_STATUS.md)
- **Original v0.2 handoff and acceptance checklist:** [HANDOFF.md](HANDOFF.md)
- **Hackathon submission package and 3-minute demo:** [SUBMISSION.md](SUBMISSION.md), [DEMO_SCRIPT.md](DEMO_SCRIPT.md)

**Origin and hackathon scope.** MOD inherits a shared FORGE foundation. The separate hackathon feature is the one-snapshot comparison → guided creation → test → immutable publication → attributed remix journey. The first standalone commit, `84cf7a9`, records the combined snapshot on 10 December 2026. Earlier baseline authoring dates are not established by this Git history. [Origin disclosure and evidence](docs/submission/ORIGIN.md). Organizer confirmation has not been obtained.

## Public use

The main website leads to play and creation. Accounts support server-saved drafts, a cross-device cloud-draft list, versioned publishing and attributed remixing. Studio shows separate device/cloud save status, supports retry after failed cloud saves, and preserves a local duplicate when opening a cloud copy.

Account settings support password changes and downloadable, single-use recovery codes. Codes are hashed at rest, replacement invalidates the previous code, and credential updates revoke existing sessions. There is no email reset provider. Save a recovery code before losing access. Local drafts on shared devices survive sign-out.

Public routes: [help](https://mod-production-1702c0e9.up.railway.app/mod/help), [terms and creator rules](https://mod-production-1702c0e9.up.railway.app/mod/terms), [privacy](https://mod-production-1702c0e9.up.railway.app/mod/privacy). Disabled payment features stay out of primary navigation. The owner approved server-side CoinGecko credentials and stated confirmation of public live-data rights. Stored live-data challenges retain their separate licensing gate.

## Built on 10 December 2026

v0.14 connects a playable, one-snapshot rule comparison to guided Studio, repeatable testing, publishing and remixing. The current build also includes improved City and War controls, a searchable Studio library, collapsible panels, a visual Market Object editor, protected deletion with Undo, direct error navigation and a compact Project menu.

![Same market snapshot, two playable rules](docs/screenshots/hackathon/comparison-desktop.png)
![Current Studio rules graph](docs/screenshots/hackathon/studio-workspace-desktop.png)
![Visual Market Object editor](docs/screenshots/hackathon/studio-object-editor-desktop.png)
![Narrative Wars controls](docs/screenshots/hackathon/wars-controls-desktop.png)

Latest scoped verification: 136 unit tests, 21 Studio/browser journeys and 16 Studio visual/accessibility checks passed. These counts describe the latest local Studio work. Earlier complete PostgreSQL results have separate dates and scope in [verification](docs/HACKATHON_VERIFICATION.md). Human playtests and an additional complete release rehearsal were skipped at the owner's request. The existing [playtest protocol](docs/PLAYTEST.md) remains available.

## How the CoinGecko API is used

- **Server-side only.** The key is sent in the documented header and never reaches the browser.
- **Endpoints:** `coins/markets`, `market_chart` and `market_chart/range`, `coins/categories`, and GeckoTerminal `onchain/networks/solana/{trending_pools,new_pools,pools/multi,pools/{address}/ohlcv/day}`.
- **Market Objects:** 25 built-in objects turn API fields into game inputs through inspectable transforms: change, moving averages, realized volatility, relative performance, composites and Solana trending-pool aggregates.
- **Usage limits:** budgets, batching, backoff and ≤ 24 h retention.
- **Three separate modes:** live, historical and sandbox. Sandbox data is always labelled synthetic, and failed live data is never replaced with synthetic data.
- **Attribution:** "Data by CoinGecko API" appears wherever data is shown. Details: [docs/MARKET_DATA.md](docs/MARKET_DATA.md).
- **Verify live access with your key:** `npm run coingecko:check`. Verified again 2026-12-10: 24 / 25 live readings succeeded; the 6 h recorded-change object needs time to collect observations.

## How Solana is used

- **Gameplay:** Solana on-chain DEX pool activity (trending and new pools, via CoinGecko/GeckoTerminal) drives game parameters, for example Volatility's debris density.
- **Token links:** creators link games to real Solana tokens or pools, verified read-only against mainnet-beta. `npm run solana:check` runs these checks against the real network.
- **Optional wallet layer (Wallet Standard):**
  - sign-in with a single-use challenge
  - devnet publication provenance memos
  - signed achievement attestations
  - devnet tips and purchases, verified server-side
- **Verification and limits:** the wallet and payment flows are tested with real ed25519 cryptography against a local mock RPC. Mainnet payments are disabled. Details: [docs/SOLANA.md](docs/SOLANA.md).

## Requirements

- Node.js **22.18 or newer**. TypeScript runs natively through Node's type stripping.
- Optional: PostgreSQL 16. Without it, MOD uses a local JSON file store.

## Quick start

```bash
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:3000/mod. The other pages are:
- Studio: `/mod/studio`
- Market Intelligence: `/mod/market`
- Creator account: `/mod/account`

`npm run dev` rebuilds the client bundle and restarts the server whenever files change. Stop it with Ctrl+C.

### With PostgreSQL

```bash
npm run db:up
```

This uses Docker. Alternatively, use any PostgreSQL 16 instance. Then set `DATABASE_URL` in `.env`:

```
DATABASE_URL=postgres://mod:mod@127.0.0.1:5432/mod
```

Apply migrations. This also happens automatically on startup outside production.

```bash
npm run db:migrate
```

Optional: bring over v0.2 publications from `.storage/publications.json`:

```bash
npm run db:import-legacy
```

### Production

```bash
NODE_ENV=production DATABASE_URL=postgres://… npm run db:migrate
```

```bash
NODE_ENV=production DATABASE_URL=postgres://… npm start
```

Production refuses to start without `DATABASE_URL`. It also disables anonymous publishing and auto-migration by default, and marks session cookies `Secure`, so serve it over HTTPS. Set `TRUST_PROXY=true` when running behind a reverse proxy.

## Testing

```bash
npm run typecheck
```

```bash
npm test
```

This runs unit and HTTP integration tests. To include the PostgreSQL suite, point it at a **disposable** database (its schema is dropped):

```bash
TEST_DATABASE_URL=postgres://mod@127.0.0.1:5432/mod_test npm test
```

```bash
npm run test:e2e
```

These are Playwright browser tests against an isolated server. Set `E2E_DATABASE_URL` to run them on PostgreSQL. First-time setup needs `npx playwright install chromium`.

```bash
E2E_DATABASE_URL=postgres://mod@127.0.0.1:5432/mod_test npm run test:e2e:solana
```

This runs the Solana browser tests: a devnet-mode server, a local **mock** Solana RPC and an injected Wallet Standard test wallet.

```bash
npm run test:visual
```

This runs the visual and accessibility checks: full-page screenshots of every main surface (desktop and Pixel 7), compared against baselines with a 200-pixel tolerance, plus axe-core WCAG 2.2 AA scans that fail on serious or critical findings. Baselines are per platform (`tests/visual/__screenshots__/<platform>/`) because font rendering differs between macOS and Linux, so this suite is not part of CI. After an intended design change, review the diffs and refresh with `npm run test:visual -- --update-snapshots`.

The design system's live catalogue is at `/mod/styleguide` (not linked from the navigation). Styles live in `src/client/styles/` as cascade layers and are bundled into `/style.css` by `npm run build`; see [docs/DESIGN.md](docs/DESIGN.md).

```bash
npm run solana:check
```

This runs read-only checks against the **real** public devnet and mainnet-beta RPC. No keys or funds are involved.

## Games

Markets shape each session's environment once, at the start; your decisions decide the outcome. All three games run on one deterministic rules runtime: seeded RNG stored in state, Market Object bindings, objectives, failure conditions, difficulty tiers, save/resume, replayable challenges and server-validated scores.

- **Market City:** a city-building economy over monthly turns.
  - Seven building types with upgrades and seven technologies.
  - Power, jobs, taxes, goods, happiness, maintenance, a credit line, choice events, four victory objectives and three difficulties.
  - Market inputs: trading activity → industrial output; volatility → storms; liquidity → construction capacity and credit; sector performance → research.
- **Volatility:** a 60 Hz arcade survival run.
  - Smooth movement, three obstacle types, four power-ups, market events and three courses.
  - Pause/resume, assist mode, reduced motion, high contrast, touch controls.
  - Market inputs: liquidity → density; momentum → speed; volatility → moving debris; trading activity → events.
- **Narrative Wars:** asynchronous territory control against three rule-bound AI factions.
  - Each faction rides a CoinGecko market category, worth at most ±6% of its credit income, with catch-up and overextension rules, so markets can't decide the winner.

**Challenges and dailies.**
- Challenges lock inputs, seed and settings, so every player faces the same game.
- `/mod/daily/:game` serves one challenge per UTC day.
- Leaderboard scores are accepted only after the server replays your inputs.

The full rules and balance evidence are in [docs/GAMES.md](docs/GAMES.md).

## Platform

On the PostgreSQL deployment, MOD is a full game destination:
- **Discover:** featured, editor picks, trending, recent, search and filters, personalised recommendations.
- **Game pages** with real play statistics, ratings, comments, version history and related games.
- **Profiles:** player profiles (history, achievements, scores, favourites) and creator profiles (portfolio, remixes, followers).
- **Creator dashboard** with session analytics and retention.
- **Community:** following, favourites, collections and abuse reports.
- **Moderation and admin tools,** plus account deletion.

Guests can browse and play; an account is needed for persistent identity and creator actions.

The marketplace computes the proposed revenue splits (85/15 for sales, 95/5 for tips). **Payments are disabled by default** and can only run in a clearly labelled *test* mode with no real money; production refuses anything else. There is no token, land sale, loot box or wagering. See [docs/PLATFORM.md](docs/PLATFORM.md).

## Solana (optional)

A wallet is never required to play or create. With one, through any Wallet Standard wallet, creators and players can:
- **Link a wallet and sign in with it.** You sign a server challenge that expires after 5 minutes and works once; you never sign a transaction for this, and MOD never asks for a seed phrase.
- **Show a verified creator identity.**
- **Link games to real Solana tokens and pools.** MOD checks the accounts read-only on mainnet-beta.
- **Anchor publication provenance on devnet.** The memo holds the version id and a SHA-256 of the specification.
- **Receive attestations for replay-verified scores.**

When the server runs with `PAYMENTS_MODE=devnet`, it also offers **devnet** tips (95/5) and purchases (85/15). Each transaction is fully disclosed before you sign it, and the server verifies it on devnet before recording anything.

Transactions use only the System and Memo programs; no custom program is deployed. Mainnet payments are disabled behind a startup release gate. See [docs/SOLANA.md](docs/SOLANA.md), which separates what was verified against the real network from what was verified against a mock.

## Studio, publishing and accounts

**MOD Studio** (`/mod/studio`) is a visual game-creation workspace, built with React and React Flow and loaded only on that route:
- Start a blank project from an archetype, a template, an imported spec, or one of six rules examples that each teach one pattern (threshold, market change, comeback, custom resource, chance with cooldown, delayed event).
- Wire a typed node graph: Market Objects → transformations → logic → actions and outputs. The graph runs inside the real game runtime.
- Add custom variables, resources and objectives; configure the scene and appearance (cover art, colours, tagline).
- Undo/redo, autosave, version history and keyboard shortcuts.
- Test against sandbox, live or historical markets, with a rules debugger and timeline.
- Sandbox testing tools, all synthetic and labelled as such:
  - **Market over time** scripts (shock and recovery, calming, build-up, swings) that move market inputs during a run, so rules can react mid-game. City and Wars change once per month or turn over 24 synthetic days; Volatility changes once per 1,500-unit course segment.
  - **What-if values**: set each bound input by hand.
  - **Data seed and game seed**: reproduce a run exactly, or keep the seed of a run you just played.
  - **Balance check**: plays the draft many times with a skilled scripted player and a player who does nothing, across normal, storm, quiet and the chosen script. It reports win rate, length, score, the most common loss and rules that never fired. Scripted players are simple heuristics, not people.
- Logic nodes include cooldown, delay, seeded random chance and market change since the run started; the game event node takes an optional message.
- Save a selection of nodes as a reusable group (Shift-click to multi-select) and insert it into any project on this device.
- Publish immutable versions and remix with attribution.

There is no creator code: graphs are validated declarative data. See [docs/STUDIO.md](docs/STUDIO.md).

**Accounts are optional in development.** When you're signed in, versions publish under your account name and show as *verified*; anonymous names are self-declared.

## Market intelligence

MOD turns CoinGecko data into **Market Objects**: versioned, validated definitions of a game input. Each one records:
- its source and asset
- metric and unit
- observation window and refresh interval
- the transform it applies (moving averages, percentage changes, realized volatility, thresholds, weighted combinations, relative comparisons, …)
- normalization and output ranges
- staleness threshold
- missing-data and provider-failure policy

Games bind parameters either to a built-in Market Object or to an inline metric rule. **[docs/MARKET_DATA.md](docs/MARKET_DATA.md) documents every endpoint, field, formula and limitation.**

Data categories:
- coin prices and changes (1h/24h/7d/30d), volume and market cap
- daily history
- market categories, including tokenized real-world-asset categories (RWA, tokenized gold, stocks, treasuries, …)
- Solana DEX pools: liquidity, volume and transactions for single pools, the trending sample and new pools
- pool OHLCV
- realized volatility, computed separately from the labelled 24h high-low range proxy
- relative performance
- MOD-recorded liquidity and activity changes

Three modes, always labelled:

| Mode | What it is |
|---|---|
| **Live** | Genuine CoinGecko responses through one shared gateway. It batches requests (250 coin ids / 30 pools per call), caches and de-duplicates them, enforces daily and monthly credit budgets and a rate limit, and backs off exponentially when the provider fails. 1,000 concurrent players produce at most one upstream call per source per refresh interval. |
| **Historical** | Values as of 00:00 UTC on a past day, computed only from CoinGecko daily history. Datasets without documented history are reported missing. |
| **Sandbox** | Deterministic synthetic data for testing, never presented as market data. |

If live or historical data fails, the affected inputs become **unavailable**; MOD never silently switches to synthetic data. **Challenges** lock resolved inputs immutably (`/mod/c/:id`), so every player gets identical conditions. Raw provider values in a challenge are deleted after `CG_RETENTION_HOURS` (≤ 24 h, following the CoinGecko API terms); the locked game inputs remain.

### Live data setup

1. Get an authorized CoinGecko API key.
2. In `.env`, set `CG_API_KEY` and `CG_PLAN` (`demo` or `pro`).
3. Set the budget variables to match your plan: `CG_MONTHLY_CREDITS`, `CG_DAILY_BUDGET`, `CG_RATE_LIMIT_PER_MINUTE`.
4. Restart the server.

The key is sent only from the server, in the documented header. It never appears in URLs, responses, logs or the browser. `/api/market/status` and the Market Intelligence page show budget, cache and backoff state.

**Live authenticated requests were verified again on 10 Dec 2026:** 24 / 25 readings succeeded and all three games resolved every bound parameter. The six-hour recorded liquidity change needs observations collected over time. See [docs/HACKATHON_VERIFICATION.md](docs/HACKATHON_VERIFICATION.md). The optional read-only Solana slot check uses `SOLANA_RPC_URL`. Wallets and devnet transactions are described in [docs/SOLANA.md](docs/SOLANA.md).

## API

| Method | Path | Notes |
|---|---|---|
| GET | `/api/health` | Storage health |
| GET | `/api/config` | Live-data, anonymous-publishing and storage flags |
| GET | `/api/market?source=coins\|pools\|game&mode=sandbox\|live&scenario=…` | Legacy market snapshot (`demo` accepted as alias for `sandbox`) |
| GET | `/api/market/status` | Gateway budget, rate limit, cache, backoff and batching stats |
| GET | `/api/market/catalog` | Datasets, metrics, built-in Market Objects, attribution, modes |
| GET | `/api/market/objects/:id?mode=…&asOf=…&scenario=…` | Reading, provenance and trace for a built-in object |
| POST | `/api/market/evaluate` | Body `{object, mode}`: validate and evaluate any Market Object |
| POST | `/api/market/resolve` | Body `{spec, mode}`: resolve a game's bindings to parameters |
| POST / GET | `/api/challenges` (body `{spec, mode, play?}`), `/api/challenges/:id` | Lock / read immutable challenge inputs, seed and play settings |
| POST / GET | `/api/challenges/:id/scores` | Submit `{actions, clientScore?, playerName?}`: the server replays and verifies; GET returns the leaderboard |
| GET | `/api/daily/:game` | Today's challenge for `city`, `arcade` or `wars` |
| GET | `/api/games`, `/api/progress` | Game definitions; verified progression for signed-in players |
| GET | `/api/solana` | Cached slot check |
| GET | `/api/publications` | Latest 100 publications |
| GET | `/api/publications/:id` | One publication |
| POST | `/api/publications` | Body `{spec, parent?}`; must be `application/json` |
| POST | `/api/auth/register` \| `/login` \| `/logout` | Session cookie `mod_session` |
| GET | `/api/auth/me` | Current user or `null` |

Errors have the shape `{ "error": "message", "code": "VALIDATION_FAILED", "details": [{ "path": "rules.0.high", "message": "…" }], "requestId": "…" }`.

## Limitations

This is a working hackathon build. Public deployment, a public repository and the submission video are pending. Moderation tools are implemented. Email verification, password reset and a multi-instance rate-limit store are not implemented. See BUILD_STATUS.md for the full list.

There are no real-money transactions, tokens, wagering or arbitrary user code. Wallets are optional, and payments run only on Solana devnet, which has no monetary value. Sandbox data is synthetic. Nothing is financial advice. Confirm CoinGecko licensing and organizer eligibility before submitting or commercializing.
