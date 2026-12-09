# Environment variable reference

Every variable is validated at startup by `src/platform/env.ts`. An invalid or missing value stops the process with one message listing every problem. Local development reads `.env` (see `.env.example`); set variables in the host's secret store in production. **Secret** values never reach the browser, API responses, error messages or logs.

## Core

| Variable | Default | Production | Notes |
|---|---|---|---|
| `NODE_ENV` | `development` | `production` | Production enables HSTS, `upgrade-insecure-requests`, Secure cookies, asset caching and compression, and hides source maps. It also enforces the production rules below. |
| `HOST` | `127.0.0.1` | `0.0.0.0` (set in the Dockerfile) | |
| `PORT` | `3000` | platform-provided (image default 8080) | |
| `LOG_LEVEL` | `info` (`warn` in test) | `info` | One of `debug`, `info`, `warn`, `error`, `silent`. |
| `PUBLIC_ORIGIN` | — | **required**, `https://` | The origin users reach. Used for wallet sign-in messages. |
| `TRUST_PROXY` | `false` | `true` behind the platform proxy | Uses the first `X-Forwarded-For` entry for rate limiting. Never enable it without a proxy that overwrites that header. |

## Storage

| Variable | Default | Production | Notes |
|---|---|---|---|
| `DATABASE_URL` (secret) | — (JSON file store) | **required** | `postgres://…`. The community, marketplace and Solana features need it. |
| `DB_AUTO_MIGRATE` | on outside production | off | Production migrates via `node scripts/migrate.ts`. |
| `STORAGE_DIR` | `.storage/` | — | File store directory (development only). |

## Accounts and abuse limits

| Variable | Default | Notes |
|---|---|---|
| `SESSION_TTL_HOURS` | `168` | 1–2160. Sessions are opaque; only a SHA-256 hash is stored. |
| `ALLOW_ANONYMOUS_PUBLISH` | on outside production; off in production | |
| `ADMIN_EMAILS` | empty | Comma-separated. Matching accounts become admins at sign-in. |
| `API_RATE_LIMIT_PER_MINUTE` | `600` | Per-client budget for all `/api/*` calls; health probes are exempt. Route-specific limits (sign-in, publish, comments, reports, plays, wallet, market) apply on top. |

## Market data (CoinGecko / GeckoTerminal)

| Variable | Default | Notes |
|---|---|---|
| `CG_API_KEY` (secret) | — | Without it, only sandbox data is available. Sent only as the documented request header. |
| `CG_PLAN` | `pro` | `pro` or `demo`. In production, `demo` logs a licensing warning (no commercial licence). |
| `CG_DAILY_BUDGET` | `500` | Credits per UTC day. |
| `CG_MONTHLY_CREDITS` | `10000` | Set to your plan. |
| `CG_RATE_LIMIT_PER_MINUTE` | `30` | Upstream attempts per minute. |
| `CG_RETENTION_HOURS` | `24` | 1–24 (API terms §6.1.1). |
| `CG_HISTORY_MAX_DAYS` | `365` | Oldest historical scenario offered. |
| `CG_BATCH_WINDOW_MS` | `15` | Batching window for coin and pool lookups. |
| `MARKET_DATA_LICENSE` | `unconfirmed` | `confirmed` enables live and historical locked challenges, which persist derived data (§6.2). Set it only with written confirmation from CoinGecko; see [LICENSING.md](LICENSING.md). |

## Payments and Solana

| Variable | Default | Production | Notes |
|---|---|---|---|
| `PAYMENTS_MODE` | `disabled` | **must be `disabled`** | `test` is a simulated ledger; `devnet` uses Solana devnet demonstrations (needs PostgreSQL). |
| `SOLANA_MAINNET_PAYMENTS` | — | must be unset | Any value is a startup error (release gate). |
| `MOD_TREASURY_DEVNET` | — | — | Required when `PAYMENTS_MODE=devnet`. A public base58 address only, never a key. |
| `DEVNET_LAMPORTS_PER_CENT` | `10000` | — | Fixed demonstration conversion. |
| `SOLANA_DEVNET_RPC_URL` (secret if it embeds a key) | `https://api.devnet.solana.com` | | Settlement verification. |
| `SOLANA_MAINNET_READ_RPC_URL` (secret if it embeds a key) | `https://api.mainnet-beta.solana.com` | | Read-only token and pool link checks. |
| `SOLANA_RPC_URL` | `https://api.mainnet-beta.solana.com` | | Legacy cached slot probe. |
| `ATTESTOR_PRIVATE_KEY` (secret) | dev: generated into `.storage/attestor-dev.pem` | **required** with a database | ed25519 PKCS#8 PEM (`\n` escapes allowed). MOD's platform key for attestations. Rotating it invalidates verification of old attestations. |

## Operations

| Variable | Default | Notes |
|---|---|---|
| `METRICS_TOKEN` (secret) | — (metrics disabled, 404) | At least 24 characters. Send it as `Authorization: Bearer …` to `GET /api/metrics`. |
| `ALERT_WEBHOOK_URL` (secret) | — | An `https://` endpoint that receives `alert.*` events as JSON, at most once per rule every 15 min. |

## Production rules enforced at startup

The server refuses to start in production unless all of these hold:
- `DATABASE_URL` is set.
- `PUBLIC_ORIGIN` is set and uses `https://`.
- `ATTESTOR_PRIVATE_KEY` is set.
- `PAYMENTS_MODE=disabled`.
- `SOLANA_MAINNET_PAYMENTS` is unset.
- `CG_RETENTION_HOURS` is 24 or less.
