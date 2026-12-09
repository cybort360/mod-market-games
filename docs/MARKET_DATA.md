# MOD market intelligence: sources, calculations and limitations

This document covers everything MOD reads from CoinGecko, how it turns those values into game inputs, and what MOD will not do. It reflects MOD v0.4. All endpoint facts were checked against the official CoinGecko docs (docs.coingecko.com) and the API terms on **2026-12-02**. CoinGecko can change its API and terms without notice, so recheck before relying on any of it.

## 1. Provider configuration

| | Demo plan | Paid plans (Basic / Analyst / Lite / Pro) |
|---|---|---|
| Base URL | `https://api.coingecko.com/api/v3` | `https://pro-api.coingecko.com/api/v3` |
| Auth header | `x-cg-demo-api-key` | `x-cg-pro-api-key` |
| `CG_PLAN` | `demo` | `pro` (covers every paid tier) |

- **Credits.** Docs: each HTTP 200 costs 1 credit; failed (4xx/5xx) requests cost none but still count toward the per-minute rate limit. MOD counts exactly that way.
- **Plan allowances** (pricing page, 2026-12-02). Set the budget variables to match your plan.
  - Demo: 10k credits/month, 100 calls/min.
  - Basic: 100k credits, 300/min.
  - Analyst: 500k credits, 500/min.
  - Pro: 5M+ credits, 1,000/min.
- **The key stays on the server.** It is only ever sent in the documented header. It never appears in URLs, API responses, logs or the browser bundle (`tests/unit/market-ingestion.test.ts`).
- **On-chain endpoints need a key.** A keyless probe of `/onchain/...` on 2026-12-02 returned 401. Keyless `/coins/*` calls worked, but MOD always sends a key.

## 2. Endpoints used

| MOD dataset | Endpoint | Batching / caching |
|---|---|---|
| `coin` | `GET /coins/markets?vs_currency=usd&ids=…&per_page=N&price_change_percentage=1h,24h,7d,30d` | Up to **250 ids per call**, coalesced within `CG_BATCH_WINDOW_MS`. Cache ≥ 60 s per id. |
| `coin-history` | `GET /coins/{id}/market_chart?vs_currency=usd&days=N&interval=daily` | Days are bucketed to 8/31/61/91/181/366, so objects with different windows share one call. Cache ≥ 1 h. |
| historical `coin` / `coin-history` | `GET /coins/{id}/market_chart/range?vs_currency=usd&from=YYYY-MM-DD&to=YYYY-MM-DD&interval=daily` | One 366-day call per coin per scenario date. Cache 6 h. The documented `YYYY-MM-DD` format is used because the docs don't say whether UNIX timestamps are seconds or milliseconds. |
| `category` | `GET /coins/categories` | One call returns every category. Cache ≥ 300 s. |
| `pool` | `GET /onchain/networks/solana/pools/multi/{addresses}` | Up to **30 addresses per call** (the Demo limit; Analyst+ allows 50). Cache ≥ 60 s. |
| `pool-history` | `GET /onchain/networks/solana/pools/{address}/ohlcv/day?aggregate=1&limit=N&currency=usd&token=base[&before_timestamp=s]` | `limit` ≤ 181. Cache 1 h (live), 6 h (historical). |
| `pool-sample` `trending-{5m,1h,6h,24h}` | `GET /onchain/networks/solana/trending_pools?duration=…&page=1` | Cache ≥ 60 s. |
| `pool-sample` `new` | `GET /onchain/networks/solana/new_pools?page=1` | Pools created in the last 48 h. Cache ≥ 60 s. |

- **Network id.** `solana` comes from documented pool ids (`solana_…`) and was already used by v0.2. The `/onchain/networks` docs example doesn't list it, and a live check was rate-limited, so it hasn't been confirmed against that listing.
- **Not used:**
  - `/coins/{id}/ohlc`: its candles become 4-day-wide beyond 30 days, which doesn't suit daily returns.
  - `/rwas/*`: listed in the endpoint overview but not documented in enough detail to implement without guessing field names.
  - Tokenized real-world assets are covered by categories and coin ids instead (§3).

## 3. Metric catalogue

Units:
- `USD`: US dollars
- `%`: percent (5 = 5%)
- `count`: integer count
- `ratio`: a plain ratio
- `score`: a dimensionless score

| Dataset · metric | Unit | Upstream field / calculation | Live | Hist. | Sandbox |
|---|---|---|:-:|:-:|:-:|
| coin · `price` | USD | `current_price` | ✓ | ✓ daily | ✓ |
| coin · `change_1h` | % | `price_change_percentage_1h_in_currency` | ✓ | – | ✓ |
| coin · `change_24h` | % | `price_change_percentage_24h_in_currency` (falls back to `price_change_percentage_24h`) | ✓ | ✓ computed | ✓ |
| coin · `change_7d` / `change_30d` | % | `price_change_percentage_7d/30d_in_currency` | ✓ | ✓ computed | ✓ |
| coin · `volume_24h` | USD | `total_volume` | ✓ | ✓ | ✓ |
| coin · `market_cap` | USD | `market_cap` | ✓ | ✓ | ✓ |
| coin · `market_cap_change_24h` | % | `market_cap_change_percentage_24h` | ✓ | ✓ computed | ✓ |
| coin · `range_24h_proxy` | % | `100 × (high_24h − low_24h) / current_price`. **Range proxy, not volatility** | ✓ | – | ✓ |
| coin-history · `price` / `market_cap` / `volume` | USD | `prices` / `market_caps` / `total_volumes` arrays | ✓ | ✓ | ✓ |
| category · `market_cap` / `market_cap_change_24h` / `volume_24h` | USD / % / USD | same-named fields | ✓ | – | ✓ |
| pool · `reserve_usd` | USD | `attributes.reserve_in_usd` | ✓ | – | ✓ |
| pool · `base_token_price_usd` | USD | `attributes.base_token_price_usd` (historical: daily close) | ✓ | ✓ | ✓ |
| pool · `fdv_usd`, `market_cap_usd` | USD | same-named attributes (`market_cap_usd` is null for unverified tokens) | ✓ | – | ✓ |
| pool · `volume_usd_{m5,h1,h6,h24}` | USD | `attributes.volume_usd.*` (historical: h24 = daily candle volume) | ✓ | h24 | ✓ |
| pool · `price_change_{m5,h1,h6,h24}` | % | `attributes.price_change_percentage.*` | ✓ | – | ✓ |
| pool · `transactions_{h1,h24}` | count | `transactions.*.buys + sells` | ✓ | – | ✓ |
| pool · `buyers_h24`, `sellers_h24` | count | `transactions.h24.buyers/sellers` | ✓ | – | ✓ |
| pool-history · `close`, `volume` | USD | `ohlcv_list[i][4]`, `[5]` | ✓ | ✓ | ✓ |
| pool-sample · `pool_count` | count | number of pools on page 1 (≤ 20) | ✓ | – | ✓ |
| pool-sample · `sum_reserve_usd`, `sum_volume_usd_h1`, `sum_volume_usd_h24` | USD | Σ over the sample | ✓ | – | ✓ |
| pool-sample · `sum_transactions_h1/h24` | count | Σ buys + sells | ✓ | – | ✓ |
| pool-sample · `median_price_change_h24` | % | median of `price_change_percentage.h24` | ✓ | – | ✓ |
| recorded · `value` | (wrapped) | MOD's own log of a live scalar metric (§6) | ✓ | – | ✓ |

**Tokenized real-world assets:**
- **Categories**, confirmed on `/coins/categories/list` on 2026-12-02: `real-world-assets-rwa`, `tokenized-gold`, `tokenized-stock`, `tokenized-treasuries`, `tokenized-commodities`, `tokenized-t-bills`, `tokenized-private-credit` and `real-estate` (the id CoinGecko uses for "Tokenized Real Estate").
- **Single assets:** use their coin ids. `pax-gold` and `tether-gold` were confirmed on `/coins/markets`.

**Data parsing rules:**
- Numeric fields may arrive as numbers or numeric strings, as the on-chain API returns them.
- Anything non-finite, empty or absent becomes `null` (missing). It is **never** converted to 0.
- Payloads that don't match the documented shape are rejected as `UPSTREAM_INVALID`.

## 4. Market Object SDK

A Market Object (`src/market/sdk/schema.ts`, `schemaVersion: 1`) is a versioned, validated JSON definition. Its fields:

| Field | Meaning |
|---|---|
| `id`, `schemaVersion` | Unique identifier (`[a-z0-9.-]`, 3–64 chars) and SDK schema version |
| `provider`, `asset {id, kind}` | Provider (`coingecko`, or `mod` for MOD-recorded series) and the primary financial asset identifier |
| `metric {label, unit}` | What the raw value measures, and its unit |
| `window` | Observation window the raw value describes (e.g. `24h`, `30d`, `point-in-time`) |
| `refreshSeconds` | Maximum acceptable cache age (30 s – 24 h). A dataset's minimum cache time always applies. |
| `methodology` | Human-readable description of the calculation |
| `transform` | Declarative transform tree (below) producing a scalar |
| `input {min,max,scale?}` | Normalization range: raw → 0…1, clamped. `scale: "log"` (min > 0) measures position on log10, for values spanning orders of magnitude |
| `output {low,high}` | Output range. `low > high` is allowed (descending mapping) |
| `stalenessSeconds` | Live data older than this is stale |
| `policy` | `onMissing: reject` · `onStale: flag \| reject` · `onProviderFailure: reject \| serve-last-good` · `maxLastGoodSeconds` |

**Reading fields:**
- `raw`, `normalized`, `output`, `unit`
- `status`: `ok | stale | unavailable`
- `dataTimestamp`: the oldest provider observation time among the object's sources
- `retrievedAt`, `ageSeconds`, `stale`
- `reasons[]`
- per-source provenance: provider, endpoint, data and retrieval time, cache state, whether last-good data was served
- an optional per-node calculation `trace`

### Transform operations (`src/market/sdk/math.ts`, `evaluate.ts`)

| Op | Definition |
|---|---|
| `metric` | Reads a catalogued metric (scalar or series) from a source reference |
| `const` | A constant |
| `last` | Last point of a series |
| `sma(n)` | Mean of each n-point window. Output is n−1 points shorter; each value carries the timestamp of its window's last point |
| `ema(n)` | α = 2/(n+1), seeded with the SMA of the first n points |
| `returns(log\|simple)` | `ln(Pᵢ/Pᵢ₋₁)` (requires positive values) or `Pᵢ/Pᵢ₋₁ − 1` |
| `pctChange(n?)` | `(last / point n before last − 1) × 100`. Default compares against the first point. Division by 0 → missing |
| `realizedVolatility(n, A)` | `stdev_sample(last n daily log returns) × √A × 100`. Needs n+1 positive daily points with median spacing within ±10% of 1 day. Default A = 365 (crypto trades every day) |
| `normalize(min,max,scale?)` | `clamp((x−min)/(max−min), 0, 1)`; with `scale: "log"`: `clamp((log10 x − log10 min)/(log10 max − log10 min), 0, 1)`, x ≤ 0 → 0 |
| `invert(min,max)` | `min + max − x` (for a 0–1 value, use min 0, max 1 → `1 − x`) |
| `clamp(min,max)` | Bounds a value |
| `scale(f, o)` | `x × f + o` |
| `threshold(steps, below)` | Value of the last step whose `min ≤ x`; otherwise `below`. Step minimums must strictly ascend |
| `weighted(inputs, missing)` | `Σwᵢxᵢ / Σwᵢ`. With `missing: reject` any missing component makes the result missing; `renormalize` uses the available components only (all missing → missing) |
| `relative(a, b, method)` | `difference` a−b · `ratio` a/b · `percentDifference` (a−b)/\|b\|×100. Used for relative asset performance |

**Safety:**
- Trees are data, never code.
- Static analysis checks the value kind (scalar vs series) of every input and that each metric is in the catalogue.
- Limits: depth ≤ 8, ≤ 40 nodes, ≤ 12 distinct sources, `periods` ≤ 365.
- Every invalid definition is rejected with field-level paths.

### Realized volatility vs the range proxy

- **`range_24h_proxy`** is a single-day high-low range divided by price. It is labelled "proxy — NOT volatility" everywhere. Its built-in object, `mo.solana.range-proxy-24h`, says so in its methodology.
- **Realized volatility** (`mo.solana.realized-vol-30d`) is computed separately from 31 completed daily closes, giving 30 log returns.
- **Partial-day points are dropped.** `market_chart` appends a trailing intraday point (observed 2026-12-02); MOD drops it, and any other point not at exactly 00:00 UTC, so returns use equal daily spacing. Pool OHLCV drops the current, incomplete day.
- **Revisions.** CoinGecko notes daily values may be revised for up to 2 days, so the latest values can still change.

### Built-in objects (`src/market/sdk/builtins.ts`)

All 19 are validated at startup and in tests. Each object's `methodology` field holds the exact formula.
- **Changes and relative performance:** SOL 24h change; SOL vs BTC 7d; PAX Gold 24h change; tokenized gold vs BTC 7d.
- **Volatility:** SOL 24h range proxy; SOL 30d realized volatility.
- **Trend:** SOL price vs SMA(7); BTC EMA(12/26) spread; SOL 7d volume change.
- **Solana pools:** trending-pool liquidity, 24h volume and activity acceleration; new-pool 24h volume; recorded 6h change in trending liquidity.

### Historical proxies

**Why:** some data has no history in the API. Trending and new Solana pools are point-in-time lists; category market-cap changes and the 24h high-low range are not in daily history.

**How it works:**
- An object may declare a `historicalProxy {label, methodology, transform, input}` that is used **only in historical mode**.
- Every proxied reading carries `proxy {label, methodology}` and a first reason `historical proxy: …`. The game shows a "historical proxy" tag next to the input.
- Live and sandbox modes never use proxies.

| Object | Historical proxy | Input range |
|---|---|---|
| Trending-pool liquidity | SOL market cap | log $10B–$300B |
| Trending-pool 24h volume | SOL 24h volume | log $500M–$20B |
| Trending-pool 24h transactions | Raydium (RAY) 24h volume | log $3M–$300M |
| New-pool 24h volume | BONK 24h volume | log $3M–$300M |
| SOL 24h high-low range | 2.5 × 7-day realized daily volatility | 0–20% |
| Layer 1, DeFi, Meme, AI category changes | ETH, UNI, DOGE, TAO 24h change | −10…10% |
| RWA / tokenized-gold category changes | ONDO / PAXG 24h change | −10…10% / −5…5% |

**Verification:**
- **Coin ids:** checked on the live API on 2026-12-03 (`fetch-ai` was rejected because its 24h change read exactly 0.00%).
- **Resolution:** all three flagships resolved every input historically as of 2026-12-01, and over 30-day windows (2026-11-02 → 12-01) with no missing days.
- **Still live-only:** MOD-recorded objects (e.g. the 6h liquidity change) have no proxy. The play page and studio disable Historical for games that bind them, and name the inputs.

### Calibration against live data (2026-12-03)

The first authenticated run showed that the original linear ranges ($0–5M liquidity, $0–10M volume, 0–200K transactions) were set without live data. Every trending-pool object sat at 100, so live gameplay could not react to Solana activity. The ranges were recalibrated against five live samples (trending 5m, 1h, 6h, 24h, and new pools) and switched to a log scale:

| Object | Live observations | Input range (log) | Live output |
|---|---|---|---|
| `mo.solana-trending.liquidity` | $13.6M–$15.8M | $300K–$300M | 55 |
| `mo.solana-trending.volume-24h` | $51M–$124M | $1M–$3B | 50 |
| `mo.solana-trending.transactions-24h` | 572K–933K | 30K–30M | 48 |
| `mo.solana-new-pools.volume-24h` | $9.8K–$20K | $300–$3M | 39 |
| `mo.market.heat` (trending-volume component) | as above | $1M–$3B | 52 overall |

- **Sandbox:** pool magnitudes were rescaled to match. Normal: Σ liquidity ≈ $9.4M, volume ≈ $71M, 840K transactions. New pools are about 1,000× smaller.
- **Templates:** the Volatility and Market City templates now bind density and production to these objects instead of linear inline rules.
- **Guard:** `tests/unit/calibration.test.ts` requires the observed magnitudes to map inside 20–80 and to respond to a 10× change either way.
- **Caveat:** this is one day of observations, not a long-run distribution. Recheck periodically with `npm run coingecko:check`.
- **Categories:** RWA category and tokenized-gold category 24h market-cap changes.
- **Composites:** SOL storm level (threshold); SOL calm score (inverted); market heat (weighted).

### Game binding (spec v3)

A game rule can bind a parameter in one of two ways:
- **Inline rule (spec v1+):** `{asset, metric, min, max, low, high}`. It is compiled to an equivalent Market Object. Tests confirm this reproduces v0.2 parameters exactly in every sandbox scenario.
- **Object reference (spec v3):** `{object: "<built-in id>", low, high}`. The object's normalized 0…1 value is mapped to `[low, high]` within the game parameter's bounds.

## 5. Ingestion

`src/market/ingestion/ingestion.ts` handles every upstream request in this order:
1. **Cache.** A response newer than the requester's TTL is served from cache. Every response is dropped after `CG_RETENTION_HOURS` (≤ 24).
2. **Single-flight.** Concurrent requests with the same key share one upstream call.
3. **Backoff.** After a failure, that endpoint family backs off exponentially (5 s doubling to 5 min), or for the `Retry-After` period on a 429. A rejected key (401/403, codes 10002/10010/10011) pauses all families for 5 min.
4. **Budget.** Daily (`CG_DAILY_BUDGET`) and monthly (`CG_MONTHLY_CREDITS`) credit limits. Exhausted → `BUDGET_EXHAUSTED`.
5. **Rate limit.** A rolling one-minute window (`CG_RATE_LIMIT_PER_MINUTE`). Requests queue for up to 5 s, then fail with `RATE_LIMITED`.
6. **Fetch, then validate** against the documented schema, then store in the cache.

**On top of the gateway:**
- **Batchers** (`batcher.ts`) coalesce coin and pool lookups into chunked calls and keep a per-item cache.
- **The engine** fetches each distinct source once per evaluation, however many objects use it.
- **Measured result** (`market-ingestion.test.ts`): 1,000 concurrent players evaluating all 19 built-ins produce at most 8 upstream calls (1 coins batch, 1 categories, 1 trending, 1 new pools, plus bucketed histories). A repeat within the refresh interval makes 0 calls.

**Failure handling:**
- **Never synthetic.** A failed live or historical fetch makes the affected readings `unavailable`, with the reason shown.
- **Last-good data.** Only objects whose policy is `serve-last-good` may use the last real CoinGecko response, within `maxLastGoodSeconds`. It is marked "provider failed; serving last good response".
- **Clear errors.** `PLAN_RESTRICTED` (code 10005) and `PROVIDER_REJECTED` produce explicit messages.

## 6. MOD-recorded series (liquidity and activity changes)

- **Why:** CoinGecko returns pool liquidity (`reserve_in_usd`) only as a current value; no history endpoint is documented. Changes in liquidity therefore come from MOD's own observations.
- **How:** each fresh live retrieval of a `coin`, `category`, `pool` or `pool-sample` metric is appended to an in-memory log. The log is kept for ≤ 24 h and capped at 1,440 points per series.
- **Result:** `recorded` sources expose that log, e.g. `mo.solana-trending.liquidity-change-6h`.
- **Limitations:**
  - It is empty until MOD has made at least two observations, and only covers times when someone was requesting that metric.
  - It resets on restart and is per-process.
  - A trending sample's pool membership can change between observations.
  - Activity changes over short windows also use documented per-window fields directly (e.g. `volume_usd.h1` vs `h24` in activity acceleration).

## 7. The three modes

| Mode | Source | Labelled as | Failure behaviour |
|---|---|---|---|
| **live** | Real CoinGecko responses via §5 | `LIVE · CoinGecko`, plus attribution | Unavailable readings or an error. Never synthetic |
| **historical** | `market_chart/range` daily and pool OHLCV daily, as of 00:00 UTC on a chosen past day (≤ `CG_HISTORY_MAX_DAYS`, default 365; pools ≤ ~6 months) | `HISTORICAL · CoinGecko daily data as of …` | Datasets with no documented history are reported missing (categories, pool samples, pool liquidity/transactions, 1h change, range proxy). Changes are computed from daily points 1/7/30 days apart |
| **sandbox** | Deterministic generator (`modes/sandbox.ts`), seeded; v0.2 fixture values for known coins and the pool sample | `SANDBOX · synthetic … — not market data`, no CoinGecko attribution | Always available |

`mode=demo` is still accepted as an alias for `sandbox`.

Historical mode requires `CG_API_KEY`. The Demo plan's history limit isn't stated on the endpoint pages, so MOD defaults to 365 days. Basic is documented as 2 years.

## 8. Challenges: immutable session inputs

- **Locking.** `POST /api/challenges {spec, mode}` resolves the spec once and stores:
  - the mode options and spec
  - the resolved parameters
  - the readings, with timestamps and provenance but **without raw provider values**
  - a SHA-256 `inputHash`
- **Playing.** `GET /api/challenges/:id` and `/mod/c/:id` give every player the same parameters. Nothing is fetched again.
- **Immutability.** A PostgreSQL trigger (migration 0003) rejects any change except clearing expired raw values.
- **Licensing and retention:**
  - The CoinGecko API terms (§6.1, version of 5 Sept 2025) discourage storing data; where data is cached, they require refreshing it at least every 24 h and deleting it on request or termination.
  - MOD therefore keeps raw provider values in a separate field with `rawExpiresAt = created + CG_RETENTION_HOURS` (≤ 24 h). They are withheld on read after that time and purged hourly.
  - The derived game inputs stay, so a challenge remains playable.
  - Sandbox captures hold no provider data and don't expire.
- **Not yet built:** deleting a user's data on request (terms §6.1.3) is not exposed as a user-facing action; see BUILD_STATUS.

## 9. Attribution

The CoinGecko brand guide asks for visible, linked attribution near the data:
- **Price data:** "Powered by CoinGecko" → https://www.coingecko.com
- **On-chain data:** "On-chain data provided by GeckoTerminal" → https://www.geckoterminal.com

MOD shows them:
- in the site footer;
- on the Market Intelligence page;
- next to live or historical readings, in the player, studio, challenge and lab views, for exactly the providers that supplied the data;
- never on sandbox data.

The API terms (§4.2.iii) also mention "Powered by Coingecko". The two documents word this differently; review it before commercial use.

## 10. API

| Endpoint | Purpose |
|---|---|
| `GET /api/market/catalog` | Datasets, metrics, built-in objects, attribution, available modes |
| `GET /api/market/objects/:id?mode=live\|historical\|sandbox&asOf=&scenario=&seed=` | Reading + trace for a built-in object |
| `POST /api/market/evaluate {object, mode}` | Validate and evaluate any Market Object definition (lab) |
| `POST /api/market/resolve {spec, mode}` | Resolve a game spec's bindings to parameters |
| `POST /api/challenges {spec, mode}` / `GET /api/challenges/:id` | Lock / read immutable challenge inputs |
| `GET /api/market/status` | Budget, rate-limit window, cache, backoff and batching statistics (no secrets) |
| `GET /api/market?source=&mode=&scenario=` | v0.2/v0.3 snapshot endpoint, now served through the same ingestion layer |

## 11. Limitations (honest list)

- **No real API key was used.** All tests use mocked responses shaped like the docs. The only live calls were keyless reads of `/coins/markets`, `/coins/{id}/market_chart`, `/coins/{id}/market_chart/range` and `/coins/categories` on 2026-12-02, used to confirm field names; nothing from them was stored. Trending pools, new pools, multi-pool and pool OHLCV parsers have **not** been exercised against real responses.
- **Usage counters are per-process and in memory.** Budget, rate-limit and the recorder reset on restart and aren't shared across instances. CoinGecko's own account usage is the source of truth.
- **Pool samples are only page 1** (≤ 20 pools). Pages beyond 10 need Analyst+.
- **No per-pool observation time is documented**, so pools use the retrieval time as their data timestamp.
- **The Demo plan's history limit isn't documented.** If a request exceeds it, CoinGecko's error is shown as-is.
- **No custom objects in specs yet.** Creators can evaluate custom Market Objects in the lab, but game specs can only reference built-ins. Saving and sharing custom objects is not implemented.
- **No market data in tests.** Fixture values in tests are invented test numbers and are labelled as such.
