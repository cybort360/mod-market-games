# MOD games and rules runtime (v0.5)

**Principle:** markets shape each session's environment once, when the session starts. Player decisions and skill decide the result. Each game below includes simulation evidence for this, produced with the scripted players in `tests/unit/bots.ts`.

## 1. Shared rules runtime (`src/game/runtime/`)

| Capability | Where | How |
|---|---|---|
| Deterministic transitions | `types.ts` `GameDefinition` | `init(ctx) → state` and `step(state, action) → state`. Both are pure: no clocks, DOM or network. |
| Seeded RNG | `rng.ts` | mulberry32. The generator state is a single uint32 stored *inside* game state, so snapshots and replays reproduce every random draw. |
| Market Object bindings | `ParameterDefinition` | Each game declares its parameters: bounds, market role, whether a binding is required, and a neutral design value. `completeParams` fills unbound optional parameters with that neutral value and refuses to start when a required one is missing. |
| Variables, resources, events, objectives, failure | per game | `objectives(state)` (victory, milestone, failure guard) and `status(state)` (`playing` / `won` / `lost` with a reason) |
| Difficulty progression | `difficulties` | Three tiers per game. Hard unlocks locally after a win on normal. |
| Session snapshots, save/resume | `session.ts` `SessionRecord` | `{game, rulesVersion, params, seed, difficulty, options, actions}`. A save is a session. Resume replays the actions. |
| Replayable challenges | `market/captures.ts` | The capture locks params, play settings and a seed derived from the input hash. |
| Server-validated scores | `competition/service.ts` + `session.replay` | The server re-executes the submitted actions from the locked seed and parameters. Every action is parsed and validated. A score is accepted only if the run ended and the server's score equals the claimed one. |
| Versioned specifications | spec schema v3 + `rulesVersion` | Specs keep their format version. Each game carries a `rulesVersion` (city 2, arcade 2, wars 1), recorded with every save and score; replays under a different rules version are rejected. |

Simulation is independent of rendering. Renderers (`src/client/renderers/*`) draw state and turn input into actions through a `Controller` (`src/client/game/controller.ts`) that records the replay log. A generic shell (`src/client/game/shell.ts`) supplies difficulty and options, the tutorial, objectives, save/resume, accessibility toggles, the game-over summary, score submission and the leaderboard.

## 2. Market City (rules v2)

**Turn-based city economy, monthly turns.** It expands the v0.2 game (factories, housing, shields, storms, production) rather than replacing it.

### Controls

The month bar stays visible while scrolling through the game. Build, Policy and Research buttons move focus to each section. The bar shows remaining construction slots and keeps End month within reach.

Building cards show current count and level, base upkeep and power, jobs, prices, remaining credits after purchase, and visible reasons for blocked actions. An upgrade applies to every building of the selected type. Demolition opens an inline confirmation with the refund shown. Keep building or Escape cancels without recording an action.

Keyboard focus survives city updates. If a button becomes disabled, focus moves to its building card so the requirement stays available. New city decisions receive focus and block month advancement until resolved. Action feedback uses a persistent live region for screen readers.

Use Tab with Enter or Space for normal controls. Ctrl/⌘ + Enter ends the month while focus is inside the game. The shortcut respects pending decisions and ignores editable fields. Keyboard controls and the city log are available in the expandable log panel.

### Buildings

| Building | Cost | Upkeep | Power | Jobs | Role |
|---|---|---|---|---|---|
| Residential | 40 | 2 | −1 | 0 | Housing: 25 × level |
| Factory | 70 | 4 | −3 | 12 | Goods: 10 × level × production % |
| Commercial | 60 | 3 | −2 | 8 | Sells 8 goods × level for 2.5 credits each; adds happiness |
| Power plant | 80 | 6 | +10 | 4 | Pollutes |
| Solar | 120 | 2 | +6 | 1 | Clean power; needs Solar research |
| Research lab | 100 | 5 | −2 | 6 | 3 research × level × sector %; needs 60 residents |
| Storm defense | 90 | 5 | −1 | 2 | 25% hazard mitigation × level |

**Upgrades:** each building type can go to level 3 (×1.5, then ×2 output). Cost is `upgrade × count × level`.

**Technologies:**
- Automation: factories +30%.
- Smart grid: power +20%.
- Zoning: housing +20%.
- Resilience: mitigation +50%.
- Fintech: commerce income +25% × sector performance.
- Solar: unlocks solar arrays.
- Filters: pollution −40%.

**The economy each month:**
- **Power ratio** scales production and research; a shortage hurts happiness.
- **Staffing** (employed ÷ jobs) scales output.
- **Income** = employed × tax rate + goods sold × 2.5. Upkeep rises as infrastructure condition falls.
- **Debt** below zero is allowed down to the credit line, at 4% monthly interest.
- **Happiness** blends employment, unemployment, services, pollution, tax mood, blackouts and storms.
- **Population** grows when happiness ≥ 50 and housing is free; it shrinks when happiness < 35.

**Player decisions:**
- Build order, upgrades and demolition.
- Tax rate: low gives −40% tax and +6 happiness; high gives +50% tax and −12 happiness.
- Research path, and when to repair (3 credits per point).
- **Choice events**, which the player must resolve:
  - Labor dispute: pay, or accept half output next month.
  - Investment offer: +150 credits now, but the credit line shrinks.
  - Clean-air protest: pay for cleanup, or lose happiness.
- Random events: export boom, research grant, migration wave, supply shortage.

**Market bindings:**

| Parameter | Market role | Template binding | Effect |
|---|---|---|---|
| `production` 25–250 | Solana trading activity | trending-pool 24h volume (inline) | Factory output |
| `storm` 0–100 | Volatility | SOL 24h range proxy (inline) | Storm chance `(4% + 26% × storm) × difficulty`; severity up to 15 + 0.4 × storm |
| `capacity` 0–100 | Liquidity | `mo.solana-trending.liquidity` | 2–4 builds per month; credit line 100–500 |
| `sector` 50–150 | Sector performance | `mo.category.artificial-intelligence.change-24h` | Research and fintech output |

**Win and lose conditions:**
- **Victory:** population, reserves, happiness ≥ 55 and research targets met before the term ends.
  - Easy: 250 / 600 / 40, 30 months.
  - Normal: 320 / 800 / 70, 30 months.
  - Hard: 420 / 1100 / 100, 28 months.
- **Defeat:** bankruptcy (debt beyond the credit line), abandonment, revolt (3 months at happiness < 15), infrastructure collapse, or the term ending first.

**Score:** population × 3 + reserves ÷ 2 + happiness × 4 + research × 2 + infrastructure × 2. A victory adds 2,000, plus 100 per month left.

**Balance evidence** (40 seeds per cell; strategist wins / passive wins):

| | Neutral market | Bullish | Calm | Extreme volatility (95) |
|---|---|---|---|---|
| Easy | 40 / 0 | 40 / 0 | 40 / 0 | 37 / 0 |
| Normal | 40 / 0 | 40 / 0 | 40 / 0 | 13 / 0 |
| Hard | 30 / 0 | 30 / 0 | 0 / 0 | 0 / 0 |

Regression tests: `tests/unit/games.test.ts` requires ≥ 8/10 strategist wins in three markets, 0 passive wins, and more storms at high volatility.

## 3. Volatility (rules v2)

A fixed-timestep (60 Hz) arcade survival game.

**Flight:**
- **Smooth movement:** vertical acceleration up to 300 units/s.
- **Inputs:** a per-tick direction. Hold ↑/↓ or W/S, hold the on-screen buttons, or drag on touch screens.
- **Collisions:** axis-aligned boxes, with invulnerability frames after a hit (1 s; 0.75 s after a shield absorbs one).

**Courses** (`course` option; the challenge layout is identical for every player):
- **Sprint:** 3,000 units.
- **Endurance:** 6,000 units, with a steeper speed ramp.
- **Gauntlet:** 4,000 units, at 1.35× intensity.

**Course contents:**
- **Obstacle types:** static debris, drifting debris (sine motion) and barrier pairs. Every barrier column keeps a gap of at least 110 units, which tests check at all times.
- **Power-ups:** data shards (+25), shield (absorbs one hit), slow-time (60% speed for 4 s) and repair (+1 hull).
- **Events:** gust (pushes the ship), debris surge (denser obstacles for 300 units) and shard shower.

**Market bindings:**

| Parameter | Market role | Template binding | Effect |
|---|---|---|---|
| `density` 0–100 | Pool liquidity | trending-pool liquidity (inline) | Column spacing 175 − 1.05 × density (minimum 70) |
| `speed` 60–180 | Momentum | SOL 24h change (inline) | Scroll speed × 1.2; ramps +25% over the course (endurance +40%) |
| `intensity` 0–100 | Volatility | `mo.solana.realized-vol-30d` | Share of moving obstacles (up to 70%) and their amplitude |
| `events` 0–100 | Trading activity | `mo.solana-trending.transactions-24h` | 0.5–3 events per 1,000 units |

**Difficulty:** hull 4 / 3 / 2, speed ×0.85 / ×1 / ×1.15.

**Accessibility:**
- Assist mode: +2 hull, 20% slower, score halved (recorded in the session).
- Reduced motion: no starfield; outlines instead of blinking.
- High contrast.
- Pause with P or Esc, and automatically on blur or a hidden tab.
- Screen-reader announcements; 44 px touch targets.

**Score:** distance ÷ 5 + shards × 25 − hits × 50. A completed course adds 500 plus remaining hull × 200. Assist mode halves the total.

**Replay validation.** Actions are run-length input segments `{dir, n ≤ 600}`. The server replays them tick by tick; `run(n)` is equivalent to n single ticks (tested).

**Balance evidence** (12 seeds each):

| Player | Neutral | Calm | Wild (all parameters ≈ max) |
|---|---|---|---|
| 8-tick look-ahead planner | 12/12 on every difficulty (sprint) | 12/12 | easy 7/12, normal 4/12, hard 1/12 |
| 4-tick planner | 10/12 on normal (sprint); worse on longer courses | — | — |
| Idle (no input) | 0/12 | ~0 | 0/12 |

## 4. Narrative Wars (rules v1)

**Asynchronous turn-based territory control:** one player against three AI factions on 12 territories. Asynchronous competition works through challenges and dailies: every player faces the identical seed, market inputs and faction, and server-verified scores go on a leaderboard. Real-time multiplayer is not implemented.

### Controls

The sticky turn bar shows the current turn and remaining orders. Map, Orders and Research buttons move focus to each section. End turn lets rival factions complete their moves.

Map clicks inspect territories. Clicking a territory you own also selects the command origin. Attacks and moves require their explicit buttons in the adjacent-territory cards. Native territory pickers provide a mobile and keyboard alternative to the map.

Recruiting and sending use separate number fields with steppers. Recruiting supports 1–50 troops and a Max affordable preset. Sending supports 1, Half and Max presets and keeps one troop at the origin. Invalid amounts stay visible and disable the relevant actions. Editing a quantity preserves the input element and keyboard focus.

Each adjacent-territory card shows the defending troop count, attack and defense strengths, and the battle-roll variation. The preview reports an advantage or disadvantage, rather than a probability. Costs and blocked-action requirements appear beside structures, recruitment and research. Moves and attacks spend one order. Recruitment, construction and research spend resources.

Use arrow keys to move focus across map rows and columns. Enter or Space inspects the focused territory. Ctrl/⌘ + Enter ends the turn while focus is inside the game, excluding editable fields. Action feedback uses a persistent live region.

**Factions and their market narratives:**

| Faction | Narrative | CoinGecko category (id confirmed 2026-12-02) |
|---|---|---|
| Builders Guild | Layer 1 infrastructure | `layer-1` |
| Yield Collective | DeFi | `decentralized-finance-defi` |
| Meme Syndicate | Meme culture | `meme-token` |
| Vault Consortium | Tokenized real-world assets | `real-world-assets-rwa` |

**Economy:**
- Territories yield credits and materials.
- Structures: market (+60% credits), mine (+60% materials), fort (+50% defense), academy (+3 research).
- Technologies: logistics (+1 order), siegecraft (+25% attack), bulwark (+25% defense), trade (+20% credits), industry (+20% materials).
- Troops cost 8 credits and 4 materials, plus 0.25 upkeep per turn.

**Combat:** attack = troops × siegecraft × U(0.8, 1.2), against defense = troops × (1 + terrain + fort + bulwark) × U(0.8, 1.2). Moves and attacks use orders (4 per turn).

**AI factions** act through exactly the same `validate`/`apply` functions as the player, deterministically from the state's RNG.

**How markets influence the game without deciding it:**
- `economy` (world activity, 50–150) scales income for *every* faction equally.
- Each category parameter maps linearly to **0.94–1.06 × credit income** for its faction only. Materials and research are market-neutral.
- Trailing factions get a +20% catch-up bonus; runaway leaders (more than 1.5× the average territory count) pay a 10% overextension penalty.
- Faction incomes use one-decimal precision. Integer rounding of small incomes would have stretched the ±6% bound to about ±40% (found during balancing).

**Win and lose conditions:**
- **Victory:** control 8 of 12 territories, or lead the rankings when the war ends (turn 30 / 28 / 26).
- **Defeat:** losing your capital, elimination, or another faction leading at the end.

**Score:** territories × 100 + structures × 25 + troops × 3 + battles won × 30 + technologies × 40. A victory adds 1,500, plus 60 per turn saved.

**Balance evidence** (normal difficulty, 60 seeds; one fixed strategist vs the AI):

| Market | Neutral | Player's narrative min, rivals' max | Player's narrative max, rivals' min | Economy boom | Economy bust |
|---|---|---|---|---|---|
| Strategist wins | 18/60 (30%) | 8/60 | 27/60 | 26/60 | 11/60 |
| Passive wins | 0 | 0 | 0 | 0 | 0 |

The fair share against three AIs is 25%. Tests require that a strategist can win even with every narrative against them, that a favourable market doesn't guarantee victory, and that passive play never wins.

## 4a. Endless mode and historical replays

**Endless** is a per-game option (recorded in the session, so saves, resume and server replay carry it):

| Game | Standard | Endless |
|---|---|---|
| Market City | Meet all four objectives within the term (30 months on normal) | No term limit and no victory end. Meeting every objective is a one-time milestone (+2,000) and play continues until bankruptcy, abandonment, revolt or infrastructure collapse. Score adds months survived × 60. |
| Narrative Wars | Dominance (8 territories) or lead the rankings when the war ends | No turn limit. The war ends only with total control (all 12 territories, +3,000) or losing your capital. Score adds turns survived × 40. |
| Volatility | Fixed-length course (Sprint, Endurance, Gauntlet) | **Endless course**: generated one 1,500-unit segment at a time and never completes. Speed ramps up to +60%. It ends when the hull is destroyed. Score adds market days cleared × 150. |

**Historical replay** (play page: Data mode Historical → *Replay window* 7, 30, 90, 180 or 365 days, plus the end date):
- **Server:** `POST /api/market/timeline {spec, end, days}` resolves the game's bindings for every day in the window, reading each asset's history once and every day from that single fetch. A 30-day replay of a flagship cost 1–4 CoinGecko credits in the live check.
- **Client:** each day's parameters are completed, and the game receives the timeline.
- **Per game:** each **City month**, each **Wars turn** and each **Volatility 1,500-unit segment** uses the next market day. When the window runs out it loops, so 7 days in a 30-month City repeat about four times, and an Endless run never runs out.
- **HUD:** the current market day is shown in the stats, log and canvas.
- **Proxies:** inputs with no history in the API use declared, labelled historical proxies; see MARKET_DATA.md.

**Determinism:**
- A standard run without a timeline uses exactly the original rules and layout, so existing challenges, saves and scores are unchanged.
- With a timeline or Endless, Volatility switches to a segmented layout. Each segment is generated from (seed, segment index, that day's parameters) and appended ahead of the ship.
- Every run, including Endless runs with timelines, replays exactly. Tests: `tests/unit/endless.test.ts` and `tests/unit/timeline.test.ts`.

**Limits:**
- Locked challenges and daily challenges use a single parameter set; replays are for free play.
- `maxActions` was raised to 20,000 for City and Wars so long Endless runs can still be saved and replayed.

## 5. Tutorials, progression, persistence

**Tutorials and objectives:**
- Each game has a 4-step tutorial. It shows on first play, and any time from "How to play", together with this session's market inputs.
- Objectives show live progress bars.

**Game over:** an outcome screen with the reason, an itemised score table, *Play again* (same seed) and *New run* (new seed). Challenges add score submission and a leaderboard.

**Progression:**
- **On this device:** plays, wins and best score per game, plus Hard unlocking. Saves are stored per challenge or practice key.
- **Signed-in players:** progression computed on the server from their verified challenge scores (`/api/progress`).

**Daily challenges** (`/mod/daily/:game`):
- One per UTC day per game, created on first request.
- Uses live data when the server has a CoinGecko key. Without one, it's an explicitly labelled sandbox day; if live data is configured but unavailable, the request fails rather than falling back to synthetic data.
- Fixed difficulty (normal) and options: Volatility uses the sprint course; Narrative Wars uses a faction picked from the day's seed.

## 6. Art and licensing

All visuals are original and generated in code: SVG isometric buildings, a hexagonal territory map and canvas-drawn ships, debris and power-ups. No external images, fonts, characters or third-party artwork are used. No real-money wagering, tokens or payments.

## 7. Known limitations

- **Volatility victory isn't proven through the real UI.** Its UI tests cover play, pause, restart and a verified (losing) run. Victory is proven through server replay of a planner's input log, because a deterministic real-time victory through the UI isn't practical.
- **Hard is unlocked client-side only.** It isn't a security boundary: challenges fix their own difficulty.
- **Saves are local to the device** (localStorage). There is no cross-device cloud save.
- **No real-time multiplayer for Narrative Wars.**
- **Balance comes from scripted bots,** not human playtesting.
