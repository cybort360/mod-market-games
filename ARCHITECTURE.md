# MOD architecture (v0.8)

MOD is a standalone game creation and distribution platform where market data drives game mechanics. This document describes the v0.3 architecture, the reasons behind each decision, and how it changed from v0.2.

MOD has no code, runtime or data dependency on FOUNDRY/FORGE. The v0.2 dead branches for the other product (`isMod`, `body.foundry`, `/foundry/studio?blank=1`, the "FORGE LABS" header label) were removed. The spec schema still accepts only `type: "mod"`.

## 1. Guiding decisions

| Decision | Choice | Why |
|---|---|---|
| Language | **TypeScript, `strict` + `noUncheckedIndexedAccess`** | Typed contracts between domains. The server runs `.ts` directly through Node's built-in type stripping (Node ≥ 22.18), so it has no server build step. `erasableSyntaxOnly` keeps every file strippable. |
| Server framework | **Keep `node:http`** plus a 60-line router | There are only 13 routes. Express or Fastify would add dependencies without fixing any problem v0.2 had. |
| Frontend framework | **Vanilla DOM + Canvas/SVG for the site and games; React 19 + React Flow 12 (MIT) only for MOD Studio** | The node editor needs pan/zoom, typed handles, drag-to-connect, selection and minimap. React Flow provides these maturely, and its idiomatic host is React. The studio is a code-split chunk (`/chunks/App-*.js`, ~445 KB minified) loaded only on `/mod/studio`. Other pages stay vanilla (~24 KB entry plus a shared chunk). No Next.js and no SSR rewrite. |
| Validation | **Zod v4**, one schema per boundary | The same spec schema runs in the browser (studio) and on the server (publish), so the two cannot drift. v0.2 had duplicated bound tables in `spec.js` and `builder.js`. |
| Database | **PostgreSQL 16 via `pg`** with plain SQL migrations | No ORM. The schema is small and the SQL is reviewable. Migrations are versioned, checksummed and lock-protected. |
| Storage fallback | JSON file store (v0.2-compatible) when `DATABASE_URL` is unset | Zero-setup local development and tests. It reads existing `.storage/publications.json` unchanged. It is refused in production (`NODE_ENV=production` requires `DATABASE_URL`). |
| Logging | Built-in JSON-lines logger (`src/platform/logger.ts`) | Structured, redacts secret-like keys, adds a request ID per request. No dependency. |

Runtime dependencies are `pg` and `zod`. Development dependencies are `typescript`, `esbuild`, `@playwright/test`, `@types/node` and `@types/pg`.

## 2. Module map

```
src/
  platform/      Cross-cutting infrastructure (no domain knowledge)
    env.ts         Zod-validated environment → typed Env; .env loader
    errors.ts      AppError + error codes → HTTP status; client-safe wire format
    logger.ts      Structured JSON logger with redaction and child bindings
    http.ts        Router, JSON body reader (size cap, content-type), origin guard, cookies, security headers
    rate-limit.ts  Fixed-window limiter with bounded memory
  market/        Market intelligence (full reference: docs/MARKET_DATA.md)
    provider/coingecko.ts   Documented endpoints, Zod payload schemas, mappers, error-code classification
    ingestion/ingestion.ts  Central gateway: cache, single-flight, backoff, credit budgets, rate limit, retention
    ingestion/batcher.ts    Coalesces coin ids (≤250) / pool addresses (≤30) into chunked calls
    ingestion/source.ts     Dataset-level access (coins, history buckets, categories, pools, samples, OHLCV)
    ingestion/recorder.ts   ≤24 h log of live observations (liquidity/activity changes)
    sdk/catalog.ts          Datasets + metrics: units, upstream fields, supported modes (isomorphic)
    sdk/schema.ts           Market Object schema v1, transform language, static analysis, mode options
    sdk/math.ts             SMA, EMA, returns, pct change, realized volatility (pure)
    sdk/evaluate.ts         Pure evaluation → Reading (normalize, output, staleness, policies, trace)
    sdk/builtins.ts         19 built-in Market Objects
    sdk/legacy.ts           Inline spec rules → Market Objects
    modes/{live,historical,sandbox}.ts  One DataProvider per data mode
    engine.ts               Evaluates objects / resolves specs; one fetch per distinct source
    captures.ts             Immutable challenge inputs with raw-value retention
    service.ts, fixtures.ts, snapshot.ts, metrics.ts  Legacy /api/market snapshot path (via ingestion)
    solana.ts               Cached read-only slot probe
  solana/                   Optional Solana layer (docs/SOLANA.md); server holds no user keys
    siws.ts                 Sign-In-With-Solana message text, base58, ed25519 verification (node:crypto)
    verify.ts               Pure checks on jsonParsed transactions: transfers, memos, payer, splits
    rpc.ts                  Read-only RPC (devnet for settlement, mainnet-beta for link checks)
    service.ts              Challenges, wallet link/login, chain links, provenance, attestations, devnet payment intents
  client/solana/            Wallet Standard adapter + review dialogs (lazy chunk; System + Memo transactions only)
  game/          Game runtime: pure, deterministic, DOM-free (isomorphic). See docs/GAMES.md
    runtime/types.ts    GameDefinition<State, Action>: init/validate/step/status/objectives/score/parseAction
    runtime/rng.ts      Serializable seeded PRNG (state lives in game state)
    runtime/session.ts  SessionRecord, completeParams, replay (resume + server score validation)
    rules.ts            Legacy inline-rule resolution (v0.2 snapshot path)
    registry.ts         GAME_IDS + registry; source of parameter bounds and required bindings
    games/city.ts       Market City (rules v2)
    games/arcade.ts     Volatility (rules v2, 60 Hz fixed timestep, seeded layouts)
    games/wars.ts       Narrative Wars (rules v1, rule-bound AI factions)
    graph/catalog.ts    Rules-graph node catalogue (typed ports, params, effects) + per-game hooks contract
    graph/model.ts      Zod schemas: variables, objectives, scene, graph
    graph/compile.ts    Validation (types, cycles, limits, references) → execution order
    graph/runtime.ts    Pure evaluation, edge memory, modifiers/pulses, custom objectives, status combination
  competition/   Server-validated scores, leaderboards, daily challenges, progression
  community/     Distribution platform (PostgreSQL): games/versions/visibility, plays, ratings, comments, follows,
                 collections, discovery & recommendations, profiles, dashboard analytics, moderation, account
                 deletion, marketplace (revenue.ts splits; payments disabled or test-mode ledger), achievements
  spec/          Game specification schema (isomorphic)
    schema.ts      Versioned spec schema, v1→v2 upgrade, structured issues
    templates.ts   Studio originals
  auth/          Creator accounts
    password.ts    scrypt hashing (parameters stored in the hash)
    service.ts     Register / login / logout / session resolution
  publishing/    Immutable versions, remix attribution, ownership
  persistence/   Storage port + adapters
    types.ts       Repository interface
    postgres.ts    PostgreSQL adapter
    file.ts        JSON file adapter (v0.2 format)
    migrate.ts     Migration runner
    migrations/    0001_initial, 0002_immutable_publications, 0003_market_captures, 0004_scores_daily, 0005_platform
    legacy-import.ts  v0.2 publications.json → any repository
  server/        Composition root
    app.ts         Wires services to routes; request logging; error mapping
    static.ts      Allowlisted static assets
    main.ts        Env → logger → repository → gateway → server; graceful shutdown
  client/        Browser application (bundled to dist/client/main.js)
    api.ts         The only module that performs network I/O
    renderers/     One GameRenderer per game type (DOM/Canvas only)
    game/          controller (state + replay log), shell (settings, tutorial, objectives, rules HUD/timeline, save/resume, game over, scoring), storage, mount
    studio/        MOD Studio (React + React Flow): App.tsx workspace, ModNode, options, project drafts/versions, undo history
    pages/         home (Discover), game (details), people (profiles), creator (dashboard, moderation, shop), player, studio, market, challenge (+ daily), account
    provenance.ts  Mode controls, provenance tables, CoinGecko/GeckoTerminal attribution
    art.ts, ui.ts  SVG builders, formatting, provenance labels
```

Dependency direction is `server → (auth | publishing | market) → (persistence | spec | game) → platform`. `game`, `spec` and `market/metrics` import nothing that touches Node or the DOM, which lets the browser bundle and the server share them.

## 3. Game runtime: simulation, rendering and network are separated

```
  market inputs (resolved once per session by the server: /api/market/resolve or a locked challenge)
                    │  completeParams: required bindings must exist; optional ones use neutral design values
                    ▼
  GameDefinition.init({params, seed, difficulty, options}) → State   (RNG state stored inside State)
  GameDefinition.validate(State, Action) → reason | null
  GameDefinition.step(State, Action) → State                         (pure, deterministic)
                    │                                   ▲
                    ▼                                   │ actions
  client/game/controller (records the replay log) ── client/renderers/<game>.ts (draws, maps input)
                    │
                    ├─ save/resume: SessionRecord in localStorage → replay
                    └─ challenge score: POST actions → server replay(def, session) → verified score
```

- **`GameDefinition`** (`src/game/runtime/types.ts`) is the shared contract. It declares parameters (bounds, market role, required/neutral), difficulties, options, a tutorial, `maxActions` and `rulesVersion`.
- **Market City and Narrative Wars** are turn-based; their actions are player decisions.
- **Volatility** is real-time with a fixed 60 Hz timestep. Its actions are run-length input segments, so replays are exact and compact.
- **The AI factions in Narrative Wars** use the same `validate`/`apply` functions as the player.

## 3a. Market data flow

```
player / studio / lab ──POST /api/market/resolve|evaluate──► engine
  engine: collect distinct SourceRefs across all objects → DataProvider(mode).fetch once each
    live       → source → batcher/ingestion (cache · single-flight · backoff · budget · rate limit) → CoinGecko
    historical → source.coinRange / poolHistory (as-of 00:00 UTC)                                → CoinGecko
    sandbox    → deterministic generator (labelled synthetic)
  → readObject (pure): transform tree → raw → normalize(input) → output, staleness/failure policy, provenance
  → game parameters (inline rules compile to Market Objects; object rules map normalized → [low,high])
challenge: same resolution, frozen in market_captures (raw values expire ≤ 24 h)
```

The game runtime still receives only a `Record<param, number>`. Simulation is unchanged and has no knowledge of market data. Rendering never fetches.

## 4. Specifications and compatibility

- **v1** (MOD v0.2) specs have no `schemaVersion`. **v2** (v0.3) adds `schemaVersion: 2`. **v3** (v0.4) also allows a rule `{target, object, low, high}` that binds a built-in Market Object. Earlier rules remain valid v3 rules.
- `upgradeSpec` converts v1/v2 to v3. `validateSpec` / `checkSpec` always return v3 and reject unknown future versions.
- Inline rules compile to Market Objects. A test confirms v0.2 parameters are identical in every sandbox scenario.
- Compatibility paths, each covered by tests:
  - v0.2 clients posting v1 specs still publish (`tests/integration/http.test.ts`).
  - Existing `.storage/publications.json` loads unchanged through the file adapter (`tests/unit/services.test.ts`).
  - `npm run db:import-legacy` moves v0.2 data into PostgreSQL, keeping IDs, `createdAt` and parent links. It is idempotent (`tests/integration/postgres.test.ts`).
  - Stored specs are re-validated and upgraded when read from PostgreSQL.

## 5. Persistence

- `Repository` (`src/persistence/types.ts`) is the only storage API that domain services see.
- PostgreSQL schema: `users`, `sessions` (stores SHA-256 token hashes only), `publications` (`parent_id` FK with `ON DELETE RESTRICT`, `owner_id` FK, `schema_version`, `spec jsonb`) and `schema_migrations`.
- Migration `0002` adds a trigger that rejects any `UPDATE` to publication content. Published versions are immutable at the database level; a remix is a new row.
- The migration runner applies files in order, one transaction each, under `pg_advisory_lock`. It refuses to run if an applied file's SHA-256 changed. Migrations run automatically on startup outside production; in production run `npm run db:migrate` explicitly.

## 6. Errors, validation and environment

- Every failure is an `AppError` with a code (`VALIDATION_FAILED`, `RATE_LIMITED`, `UPSTREAM_UNAVAILABLE`, …) that maps to an HTTP status.
- Wire format: `{ error: string, code, details?: [{path, message}], requestId }`. `error` stays a string, so v0.2-style clients keep working.
- Unknown exceptions become `500 Internal server error`; the real message goes only to the log. v0.2 returned raw exception text, including parser internals, with status 400.
- `loadEnv` validates every variable at startup and exits with one message listing all problems. Production requires `DATABASE_URL`, and defaults to no anonymous publishing and no auto-migration.

## 7. Security model

| Concern | v0.2 | v0.3 |
|---|---|---|
| Cross-site POST | Origin checked only if present; `text/plain` bodies accepted (verified: 201) | `application/json` required (415 otherwise, which forces a CORS preflight); Origin and `Sec-Fetch-Site` checked |
| Error leakage | Raw `e.message` returned for any failure | Client-safe messages; internal errors logged with a request ID |
| Rate limiting | One global Map entry per IP, never pruned | Bounded limiters for publish (20/min), auth (10/min) and live market/RPC (120/min) |
| Upstream abuse | Every `/api/solana` call hit the RPC; CoinGecko errors retried immediately | Slot cached 10 s; CoinGecko per-source exponential backoff and daily budget (`CG_DAILY_BUDGET`) |
| Provider data | Mapped without structural validation | Zod-validated payloads; non-numeric values become `null` |
| Identity | Creator names self-declared | Optional accounts; signed-in publishes use the account name and are marked "verified" |
| Sessions | — | 256-bit random token, only its SHA-256 stored; HttpOnly, SameSite=Lax, Secure in production; expiry checked on use and swept hourly |
| Passwords | — | scrypt (N=16384, r=8, p=1), per-user salt, timing-safe compare, dummy hash for unknown emails |
| Headers | CSP, nosniff, frame-deny | Adds COOP, Permissions-Policy, `form-action 'self'` |
| HTTP methods | `HEAD` → 405 | `HEAD` supported; 405 includes `Allow` |

## 8. Tooling

| Command | Purpose |
|---|---|
| `npm run dev` | esbuild watch + `node --watch` server |
| `npm run build` | Client bundle (minified when `NODE_ENV=production`) |
| `npm run typecheck` | `tsc` strict, no emit |
| `npm test` | Unit + integration tests (PostgreSQL tests run when `TEST_DATABASE_URL` is set) |
| `npm run test:e2e` | Playwright against an isolated server (file store, or `E2E_DATABASE_URL`) |
| `npm run db:up` / `db:migrate` / `db:import-legacy` | Local Postgres via Docker, migrations, v0.2 import |

`.github/workflows/ci.yml` defines typecheck → tests with a Postgres service → Playwright. It has not been executed, because this repository has no remote yet.
