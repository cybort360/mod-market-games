# Current MOD public deployment

Public endpoint: https://mod-production-1702c0e9.up.railway.app/mod. The optional comparison walkthrough remains at `/mod/demo`. Final readiness evidence is recorded in HACKATHON_VERIFICATION.md.

The demo uses a dedicated Railway project, one persistent Node service, and a dedicated PostgreSQL database. The owner approved enabling live CoinGecko requests after confirming public-use rights. Payments remain disabled. The API key stays in server-only Railway variables, with daily/monthly limits of 500/10,000 credits. Stored live challenges remain gated. A newly generated attestation signing key is stored only in Railway service variables. The production image uses `tsconfig.build.json` to typecheck shipped application/build code without depending on excluded test helpers.

New Railway services use `.railway/railway.ts` for the Docker builder, pre-deploy migrations, one replica, and `/api/health/ready` healthcheck. Variables are explicitly unmanaged by IaC, preserving server-side secrets. The imported database and volume are retained. Run `railway config plan --environment production` before `railway config apply --environment production --yes`. The public source includes no credentials. The old `railway.json` below is retained as a legacy reference.

The following operations guide describes a complete deployment. Current demo status and deliberately skipped checks take precedence over historical instructions.

---

# Deploying MOD

**Historical setup guide:** the earlier local-only preference was superseded by public deployment approval. See the current deployment status above.

## Architecture to deploy

| Component | Requirement |
|---|---|
| **App server** | One long-running Node 24 process: HTTP API, static client, in-process market ingestion (cache, single-flight, budgets), rate limiters, a 10-minute maintenance sweep and the alert evaluator. **Do not run it on serverless or edge functions**: they would lose the ingestion cache and limiters between invocations, multiply upstream CoinGecko calls and never run the sweep. Run exactly **one instance**; limits and caches are per process. |
| **PostgreSQL** | 14+ (tested on 16). Managed, with automated daily backups and point-in-time recovery. |
| **TLS** | Terminated by the platform's edge proxy. Set `TRUST_PROXY=true` so rate limits use the real client IP. |
| **Outbound network** | `pro-api.coingecko.com` / `api.coingecko.com` (only if `CG_API_KEY` is set); Solana RPC endpoints (only for wallet features); `ALERT_WEBHOOK_URL` (optional). |

**Recommended host: Railway.** It provides a Docker-built service plus managed PostgreSQL with backups. `railway.json` holds the configuration: the Dockerfile build, `node scripts/migrate.ts` as the pre-deploy step, a `/api/health/ready` healthcheck and one replica. **Alternative: Fly.io**, using `fly.toml` and Fly Postgres; migrations run as the `release_command`.

## First deployment (Railway)

1. Push the repository to GitHub.
2. Create the project with a PostgreSQL database and a service named `mod`, built from the repository:
   ```bash
   railway init
   railway add --database postgres
   railway add --service mod
   ```
3. Set the variables (see [ENVIRONMENT.md](ENVIRONMENT.md)) on the `mod` service:
   ```bash
   railway variables --service mod \
     --set NODE_ENV=production \
     --set 'DATABASE_URL=${{Postgres.DATABASE_URL}}' \
     --set PUBLIC_ORIGIN=https://<your-domain> \
     --set TRUST_PROXY=true \
     --set PAYMENTS_MODE=disabled \
     --set MARKET_DATA_LICENSE=unconfirmed \
     --set "ATTESTOR_PRIVATE_KEY=$(openssl genpkey -algorithm ed25519 | awk '{printf "%s\\n", $0}')" \
     --set METRICS_TOKEN=$(openssl rand -hex 24)
   ```
   Optional variables: `CG_API_KEY` and `CG_PLAN`; `ALERT_WEBHOOK_URL`; `ADMIN_EMAILS`.
   macOS ships LibreSSL, which cannot run `openssl genpkey -algorithm ed25519`. Generate the attestor key with Node instead:
   ```bash
   node -e "process.stdout.write(require('crypto').generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}))"
   ```
4. Deploy. The pre-deploy step applies migrations; the healthcheck gates traffic:
   ```bash
   railway up --service mod
   ```
5. Generate a domain (or attach your own) in Railway → Settings → Networking. HTTPS is automatic.
6. **Verify the public app before announcing it:**
   ```bash
   curl -fs https://<domain>/api/health/ready
   curl -fsI https://<domain>/mod | grep -i strict-transport-security
   curl -fs https://<domain>/api/config
   ```
   - The readiness check must return `{"status":"ready",...}`.
   - `/api/config` must show `"paymentsMode":"disabled"`.
   - Then open `/mod` on desktop and mobile, play each original, register and publish a test game, and check `/api/metrics` with the token.

## CI/CD (`.github/workflows/ci.yml`)

- **Every PR and push:** typecheck, then unit and integration tests on a PostgreSQL service. Then the browser suites (file store, PostgreSQL, Solana mock-RPC) and a Docker build with a container smoke test: migrate, start in production mode, check readiness, HSTS and disabled payments.
- **`main`:** after both jobs pass, `deploy` runs `railway up` and verifies `PUBLIC_URL`. This runs only when the `DEPLOY_ENABLED=true` repository variable and `RAILWAY_TOKEN` secret are set, through a `production` environment that should require a reviewer.
- **Deployment previews:** enable Railway *PR Environments* (project settings). Each pull request then gets its own service and database copy at its own URL, built from the same Dockerfile.

## Database migrations

- Migrations are versioned and checksummed SQL files in `src/persistence/migrations`, applied in order under an advisory lock, one transaction each. Startup refuses to run if an applied file changed.
- Production never auto-migrates (`DB_AUTO_MIGRATE` defaults off); the release step runs `node scripts/migrate.ts`.
- Migrations are written to be backward compatible with the previous release (additive columns and tables), so a rollback of the app does not require a schema rollback.

## Backups and restore

- **Managed backups:** enable daily backups with ≥ 7 days retention on the PostgreSQL service (Railway: Database → Backups).
- **Logical backup** before every release and on a schedule. Store it encrypted, off-platform:
  ```bash
  pg_dump --format=custom --no-owner "$DATABASE_URL" > mod-$(date +%F).dump
  ```
- **Restore into a fresh database,** then point `DATABASE_URL` at it:
  ```bash
  pg_restore --no-owner --clean --if-exists -d "$NEW_DATABASE_URL" mod-YYYY-MM-DD.dump
  ```
- **Test a restore** at least monthly: restore into a scratch database and run the readiness probe.
- **Not needed in backups:** market data. Provider responses are memory-only and raw challenge values expire within 24 h.

## Rollback

1. **App:** redeploy the previous successful deployment (Railway → Deployments → previous → Redeploy), or `git revert` and push.
2. **Schema:** migrations are additive. If one must be undone, restore the pre-release `pg_dump` into a new database and switch `DATABASE_URL`. Do not hand-edit `schema_migrations`.
3. **Verify:** check `/api/health/ready`, `/api/config` and the metrics error rate after every rollback.

## Operations

**Probes:**

| Probe | Path | Meaning |
|---|---|---|
| Liveness | `GET /api/health/live` | The process is serving. |
| Readiness | `GET /api/health/ready` | Storage is reachable and the client bundle is present (503 otherwise). |
| Legacy | `GET /api/health` | Storage health. |
| Metrics | `GET /api/metrics` with `Authorization: Bearer $METRICS_TOKEN` | Prometheus text. Returns 404 when no token is configured. |

**Metrics** cover:
- requests by route template, method and status
- a latency histogram per route
- CoinGecko daily and monthly credit usage and limits, backoff groups, cache entries
- rate-limited requests, rate-limiter keys
- RSS, heap, uptime and event-loop p99

**Logs:** one JSON object per line, written to stdout. Secrets are redacted by key name; request logs carry the path but not the query string.

**Alerts** are evaluated every 60 s and emitted as `alert.*` error log lines. If `ALERT_WEBHOOK_URL` is set, each one is also sent as a JSON POST, at most once per rule every 15 min.

| Alert | Fires when |
|---|---|
| `alert.error_rate` | 5xx responses are more than 5% of at least 20 requests in the window |
| `alert.event_loop_lag` | event-loop delay p99 exceeds 250 ms |
| `alert.database_unavailable` | the database health query fails |
| `alert.upstream_budget` | 80% or more of the daily or monthly CoinGecko budget is used |
| `alert.upstream_backoff` | the provider is in backoff |
| `alert.probe_failed` | the alert probe itself throws |

**Capacity notes:**
- One process handles the measured local load easily: the API p95 is under 10 ms with 300 games and 6,000 plays (see BUILD_STATUS.md).
- The heaviest work is scrypt password hashing, capped at 4 concurrent with a 64-request queue.
- Server-side replay of challenge scores is bounded by each game's action limits.

## Public accounts release

Migration `0007_public_accounts` adds nullable `users.recovery_hash` and default-empty `drafts.project` columns. The migration is additive and compatible with old application code. Existing accounts continue working. Recovery codes become available after a signed-in user confirms the current password in account settings. Updating credentials atomically replaces the hash and revokes prior sessions in PostgreSQL. A reset consumes the code with compare-and-swap so concurrent reuse has one winner.

Cloud draft metadata retains remix ancestry and stable publication identity when restored on another device. Existing legacy drafts have empty metadata. Device versions are preserved as duplicates before opening a cloud copy. Cloud saves are explicit about pending, successful and failed states and retry after reconnect.

The public deployment uses one process with per-process limits. Hosting continuity, backup retention, private support delivery and CoinGecko credentials are operational choices. Do not report backup schedules or email delivery as configured without separate evidence.
