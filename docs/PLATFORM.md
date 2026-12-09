# MOD distribution platform (v0.7)

MOD is a destination for discovering, playing, creating and growing an audience for market-powered games. All platform data is in **PostgreSQL** (migration `0005_platform.sql`). Every count shown (plays, players, ratings, favourites, followers, earnings) is computed from recorded rows; nothing is seeded, estimated or fabricated. On a server without `DATABASE_URL` (the JSON file store), the platform routes return `503 Community features require PostgreSQL`, and the site falls back to the originals, dailies and quick publishes.

## 1. Product areas

| Area | Route | What it shows (data source) |
|---|---|---|
| Discover | `/mod` | **Discovery sections:** featured and editor picks (admin curation), trending (play sessions in the last 7 days), recently published, categories.<br>**Search and filters:** title/tag search; category, archetype and sort filters.<br>**Recommended for you:** based on categories and archetypes you played or favourited, plus creators you follow; excludes games you already played. |
| Game details | `/mod/g/:slug` (stable URL) | **Game:** artwork, tagline, description, creator (follow), how-to-play, market integrations (bindings plus rules-graph inputs), version history with release notes, prominent Play button.<br>**Statistics** (recorded sessions): sessions, unique players, completions, win rate, average session.<br>**Community:** ratings with distribution, comments, related games, favourite, share link, add to collection, report.<br>**Owner and staff:** visibility controls and private-preview link for owners; hide/unhide for staff. |
| Play | `/mod/p/:version` | **Recording:** each run is recorded as a play session (start, then result). Guests are identified by an HttpOnly `mod_guest` cookie.<br>**Limits:** durations are capped at the wall-clock time since the session started; a result can be recorded only once, and only by whoever started the session. |
| Player profile | `/mod/me` | **Activity:** game history; saved games (this device); achievements computed from real activity; progression; server-verified challenge scores.<br>**Social:** favourites, followed creators, collections, cosmetics.<br>**Account:** profile settings and account deletion. |
| Creator profile | `/mod/u/:handle` | Published games, remixes, "remixed by others", followers/following, plays of their games, average rating, public collections (portfolio), follow, tip (test mode) |
| Creator dashboard | `/mod/dashboard` | **Projects:** server-synced studio drafts; every owned game including private ones, with visibility controls and versions.<br>**Analytics per game:** sessions, unique and returning players (retention = players with plays on 2 or more distinct days), completion and win rates, average session, comments, favourites, 14-day play sparkline.<br>**Earnings:** test-mode ledger only. |
| Moderation | `/mod/admin` | Open reports with the reported content; actions (hide game, hide comment, suspend user, dismiss); role management (admins); audit log; platform counts |
| Shop | `/mod/shop` | Products and their revenue split; test-mode purchases and creator listings when enabled; otherwise a clear "payments disabled" state |

## 2. Accounts, roles and authorization

- **Guests** can browse, play and appear in aggregate statistics. An account is required for persistent identity and for anything creator- or community-specific: publishing, rating, comments, favourites, follows, collections, reports and purchases.
- **Roles:**
  - `player` (default).
  - `moderator`: report queue, hide/unhide games and comments, suspend players.
  - `admin`: everything moderators can do, plus curation (featured, editor pick) and role changes. Only admins can suspend staff.
  - Bootstrap admins come from `ADMIN_EMAILS`.
- **Suspension** ends sessions immediately, blocks login, and makes the account unusable even with a live cookie.
- **Ownership** is checked on the server for every write:
  - Only owners can release versions, change settings, list their games as products, or edit their collections.
  - A game's archetype is fixed.
  - Authors are always the account's display name.
- **Visibility:**
  - `public`: listed.
  - `unlisted`: link only.
  - `private`: owner, staff, and holders of a secret preview link.
  - `removed`: the owner deleted their account.
  - Moderation `hidden`: the game leaves every public surface, and its versions return 404 to the public.
  - Version fetches (`/api/publications/:id`) apply the same rules, plus paid-access entitlements.
- **Rate limits** (per account or client):
  - publishing: 20/min
  - comments: 10/min
  - reports: 5/min
  - other community actions: 60/min
  - play tracking: 120/min
  - sign-in: 10/min

## 3. Publishing system

- **Drafts:** studio drafts autosave locally and, for signed-in creators, to `drafts` on the server. They are visible in the dashboard and restorable on another device.
- **Publish:** the studio's dialog chooses visibility, category and release notes. The first publish creates a **game**: a stable slug URL with an owner. Each later *Release version* adds an **immutable version**: a publication row linked to the game, with notes, its parent set to the previous version, and an immutability trigger from migration 0002.
- **Unpublish:** set the game to private. **Moderation** hides it.
- **Remixes:** record the source game (`remix_of_game`), and the first version's parent is the source version. Remix counts appear on both creators' profiles.

## 4. Community

- **Ratings** (1–5): one per account per game. Requires having played it; owners can't rate their own games.
- **Comments:** plain text, at most 1000 characters, always HTML-escaped. Authors can delete their own, staff can delete any, and hidden comments are visible only to their author and staff.
- **Social:**
  - Favourites, follows (not yourself) and collections, which can be public as a portfolio or private.
  - Shareable links.
  - Verified leaderboards, from the challenge system.
- **Reports:** target a game, comment or user, with a reason and details. Duplicate open reports are refused. Resolving one also closes other open reports about the same target, and every moderation action is written to `audit_log`.

## 5. Marketplace (disabled by default)

**Proposed revenue splits** (`src/community/revenue.ts`):

| Sale | Creator | MOD |
|---|---|---|
| Paid games | 85% | 15% |
| Premium templates | 85% | 15% |
| Cosmetic purchases | 85% | 15% |
| Creator tips | 95% | 5% |

Amounts are integer cents. The creator share is rounded down and MOD gets the remainder, so the two always sum to the price (tested for many amounts).

**`PAYMENTS_MODE`:**
- **`disabled`** (default, and the **only value allowed in production**, enforced at startup): no products can be listed and nothing can be bought.
- **`test`:** for verified demonstrations.
  - Purchases and tips create `orders` rows with `mode = 'test'` and grant entitlements.
  - There is **no payment processor, wallet or blockchain, and no money moves**. Every response and screen says so.
  - Paid games and premium templates require an entitlement to play or remix; cosmetics are cosmetic only.
  - Earnings in the dashboard sum test orders only.
- **`devnet`** (v0.8): tips and purchases are real Solana **devnet** transfers from the buyer's linked wallet to the creator's wallet and MOD's devnet treasury. Each is verified on devnet before the order and entitlement are recorded. The simulated purchase and tip routes are disabled in this mode, and mainnet stays disabled. See [SOLANA.md](SOLANA.md).

MOD has **no native token, no speculative land sales, no paid chance-based rewards and no real-money wagering**.

## 6. Account deletion

`/mod/me` → *Delete account* (password plus confirmation):
- Removes the account and, through cascades, its sessions, ratings, comments, favourites, follows, collections, drafts and entitlements.
- Owned games are set to `removed` and lose their owner link. Their immutable versions remain, unattributed.
- Play history keeps only anonymous aggregates (the user link is nulled). Verified scores become "Deleted player".
- An audit entry is written.

## 7. API (all JSON; writes require `application/json` and same origin)

**Discovery and games:**
- `GET /api/discover`; `GET /api/games?q=&category=&archetype=&sort=new|trending|rating|plays&page=`
- `POST /api/games` `{spec, visibility, category?, tags?, notes?, remixOf?}`
- `GET /api/games/:slugOrId[?preview=]`
- `POST /api/games/:id/versions` `{spec, notes}`
- `POST /api/games/:id/settings` `{visibility?, category?, tags?}`

**Community:**
- `POST /api/games/:id/rating` `{stars}`
- `POST /api/games/:id/comments` `{text}`; `POST /api/comments/:id/delete`
- `POST /api/games/:id/favourite` `{on}`
- `POST /api/users/:handle/follow` `{on}`
- `POST /api/collections`; `POST /api/collections/:id/items` `{gameId, on}`
- `POST /api/reports` `{targetType, targetId, reason, details}`

**Profiles, dashboard and drafts:**
- `GET /api/users/:handle`
- `GET|POST /api/me/profile`; `POST /api/me/delete` `{password, confirm: "DELETE"}`
- `GET /api/dashboard`
- `GET /api/drafts`; `POST /api/drafts/:id`; `POST /api/drafts/:id/delete`

**Play tracking:**
- `POST /api/plays` `{versionId, preview?}`
- `POST /api/plays/:id/finish` `{outcome, score, durationMs}`

**Moderation and admin:**
- `GET /api/admin/queue`
- `POST /api/admin/reports/:id/resolve` `{action, note}`
- `POST /api/admin/games/:id/moderation` `{state}`
- `POST /api/admin/games/:id/curate` `{featured?, editorPick?}`
- `POST /api/admin/users/:id/status` `{status}`
- `POST /api/admin/users/:handle/role` `{role}`

**Shop:**
- `GET /api/shop/products`; `POST /api/shop/products`
- `POST /api/shop/products/:id/purchase`
- `POST /api/users/:handle/tip` `{amountCents}`

**Renamed:** the game-type definitions moved from `/api/games` to `/api/game-types`.

## 8. Verification

**HTTP** (`tests/integration/platform.test.ts`). Five independent accounts (creator, two players, moderator, admin) plus a guest go through the whole loop: publish, play, feedback, improve, grow. Each area also checks the authorization failures:
- **Publishing:** create and publish; private previews and version access; owner-only release, settings, products and collections; fixed archetype.
- **Plays and feedback:** member and guest plays, recorded once and capped; ratings, comments, favourites, follows.
- **Stats:** exact statistics on the details page.
- **Discovery:** trending and recent lists, search by title and tag, filters, personalised recommendations.
- **Improve:** v2 release with a version chain and notes; creator dashboard analytics; server drafts.
- **Growth:** remix attribution on both profiles; collections and portfolio; player profile and achievements.
- **Moderation:** role grants; reports (with duplicates refused); hide comment and game, unhide; curation; audit log.
- **Suspension:** sessions end and login is blocked.
- **Marketplace (test mode):** splits of 849/150, 169/30 and 475/25; entitlement-gated premium content; no self-purchase.
- **Rate limits** and **account deletion** with honest aggregates afterwards.
- **Payments disabled:** another test checks disabled payments are refused, and file-store servers report the community as unavailable.

**Browser** (`tests/e2e/platform.spec.ts`, PostgreSQL). Separate browser contexts for creator, player and admin run the full loop in the UI:
1. Studio publish (public, with notes).
2. Discovery and search.
3. Play to game over.
4. Stats update; rate; comment (rendered as text); favourite; follow.
5. Creator dashboard analytics; release v2 with notes.
6. Player profile achievements and history; recommendations.
7. Report → admin hides → player sees it unavailable, creator sees the notice → unhide.
8. Test-mode shop listing and purchase, with the split shown; earnings.
9. Account deletion.

A second test covers a private preview link, a guest playing via the preview link (counted in owner analytics), and guests blocked from the dashboard and admin.

## 9. Limitations

- **Client-reported scores.** Score values in play sessions come from the game client; they're labelled "self-reported". Only challenge scores are server-verified by replay.
- **Rate limits are per process** (in memory).
- **No email verification, password reset or two-factor authentication.**
- **No automated content filtering.** Moderation is report-driven and manual.
- **Recommendations are rule-based** (categories, archetypes, follows), not machine-learned.
- **No real payments.** Production payments need a real provider, KYC/tax handling, refunds, chargebacks and legal review; none of that is implemented.
- **The file-store deployment** has no platform features.
