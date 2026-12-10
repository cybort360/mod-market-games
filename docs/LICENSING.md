# Data licensing and release gates

This is an engineering review of the terms that govern MOD's market data, and of what the code enforces as a result. **It is not legal advice.** Every item marked *blocker* needs confirmation from CoinGecko or counsel before a public, commercial launch.

**Sources read 2026-12-03:**
- CoinGecko API Terms of Service (https://www.coingecko.com/en/api_terms), "Latest Version: 5 Sept 2025".
- CoinGecko API pricing page (https://www.coingecko.com/en/api/pricing).
- CoinGecko attribution guide (https://brand.coingecko.com/resources/attribution-guide).

**Not read:** CoinGecko's general website terms, privacy policy and enterprise data-licence page, and any GeckoTerminal-specific terms. The API terms incorporate the website terms by reference.

## What the terms say, and what MOD does

| Topic | Terms (paraphrased; section) | MOD today |
|---|---|---|
| Attribution | "Powered by CoinGecko" must be shown prominently, in a legible font no smaller than 10 (§4.3). The guide adds GeckoTerminal wording for on-chain data, links, placement near the data, and no implied endorsement (§4.4). | The footer, Market Objects page and readings show **"Powered by CoinGecko"** → coingecko.com and **"On-chain data provided by GeckoTerminal"** → geckoterminal.com, at 11–12px. There is no endorsement language. The official logo is not used; the guide permits text attribution. |
| Caching / retention | Caching is discouraged; if used, refresh at least every 24 h, secure stored data, and delete on request or termination (§6.1). | Provider responses are held in memory for ≤ `CG_RETENTION_HOURS` (default and maximum 24). Raw values in locked challenges are deleted after retention, by a sweep every 10 min and on read. |
| Storing / deriving | No duplicating, storing or *deriving* from Data, including hashed data (§6.2). | **Gated.** `MARKET_DATA_LICENSE=unconfirmed` (the default) refuses live and historical locked challenges, which permanently store derived parameters and an input hash. Daily challenges then use sandbox data. In-memory per-request derivation (game parameters for a session) is not persisted. |
| Redistribution | No selling, sub-licensing, redistributing or syndicating access to the API (§4.1.6). Redistribution or resale of data needs a custom licence (pricing FAQ). | There is no API resale or syndication. Players see individual values inside game UIs and the Market Objects explorer, with attribution, fetched live and not stored. Showing values to end users is not explicitly banned but is a grey area (*blocker: confirm*). |
| Commercial use | Paid plans are "Commercial". The Demo plan has no commercial licence listed, and Basic is described as "personal use" in places. | In production with `CG_PLAN=demo`, startup logs a `licensing.demo_plan` warning. All commercial features (shop, tips, paid games) are disabled in production by `PAYMENTS_MODE=disabled`, which is enforced at startup. |
| Flow-down terms | Products offered to third parties need user terms that pass the API terms on to users (§7.1(a)–(f)). | Public terms, creator rules and privacy pages now exist at `/mod/terms` and `/mod/privacy`, linked from signup and the footer. This implementation does not establish legal sufficiency or provider approval. |
| Gambling | Data may not be used for or to promote gambling (§4.1.7(ii)). | No wagering, chance-based paid rewards or token exist; this is enforced by product scope. |
| Advertising | Data may not be used in or for targeting ads (§4.1.7(iii)). | No advertising. |
| Not financial advice | Data is for general information only (§12.1). | The footer says "Nothing here is financial advice." |
| On-chain | No explicit clause. §6.2 (storing or hashing data) plausibly covers writing data on-chain. | MOD never writes market data on-chain. Provenance memos hash only the creator's spec; attestations carry game results. |

## Third-party assets

- Icons: Hugeicons free pack (`@hugeicons/core-free-icons` 4.4.0), MIT licence. The paid Hugeicons Pro styles are not used.
- Fonts: Space Grotesk, Manrope and Geist Mono (`@fontsource-variable/*` 5.3.0), SIL Open Font License 1.1. The build copies the Latin variable-weight woff2 files and each licence text to `/fonts/`; they are served from MOD's own origin.
- All game art is original procedural SVG and Canvas (`src/client/art.ts`, renderers). No third-party game artwork or characters are used.

## Gates enforced in code

| Gate | Default | Where |
|---|---|---|
| `MARKET_DATA_LICENSE=unconfirmed` | on | `src/market/captures.ts` (refuses non-sandbox captures); `src/server/main.ts` (daily challenges use sandbox) |
| `PAYMENTS_MODE` must be `disabled` in production | on | `src/platform/env.ts` |
| `SOLANA_MAINNET_PAYMENTS`: any value is a startup error | on | `src/platform/env.ts` |
| Products, purchases, tips, payment intents refused unless payments are enabled | on | `src/community/service.ts`, `src/solana/service.ts` |
| Anonymous publishing off in production | on | `src/platform/env.ts` (`ALLOW_ANONYMOUS_PUBLISH`) |
| `CG_RETENTION_HOURS` ≤ 24 | enforced | `src/platform/env.ts` |
| Demo-plan production warning | on | `src/server/main.ts` |

## Release blockers (licensing and legal)

1. **Written confirmation from CoinGecko** (or an enterprise or custom agreement) covering:
   - persistent derived data in locked challenges (§6.2), before setting `MARKET_DATA_LICENSE=confirmed`;
   - public display of values to players in a creator platform;
   - which plan covers MOD's commercial use.
2. **Policy review:** public user terms, privacy and creator rules are implemented. Their legal sufficiency under §7.1 and applicable privacy law still requires owner review.
3. **GeckoTerminal terms** for on-chain data: not reviewed.
4. **Payments:** money-transmission, consumer-protection, tax and KYC review before any non-devnet payment (see [SOLANA.md](SOLANA.md) §8). In production, payments stay disabled.
5. **Creator content licensing:** the publish confirmation states the rights declaration and remix permission. Help/terms link to a copyright reporting process through the project issue tracker. A dedicated private support channel is not configured.

## Public-use update, 10 December 2026

Re-read https://www.coingecko.com/en/api_terms on 10 December 2026. The page still identifies the 5 September 2025 version. Section 6.2 retains its derivation/storage restrictions and section 7.1 requires user agreements and privacy disclosures. No written rights confirmation has been obtained. The public-use release does not enable stored live challenges, change `MARKET_DATA_LICENSE`, transfer the local CoinGecko key, or claim provider approval. A direct attempt to read https://www.geckoterminal.com/terms failed, so GeckoTerminal-specific terms remain unverified.

After the public-use release, the owner explicitly approved server-side key storage and stated that public live-data use is confirmed. The existing key was activated in the dedicated MOD Railway service, with budgets enforced. Written confirmation was not independently reviewed. This later decision supersedes the earlier key-local instruction for public per-session use. The stored live/historical challenge gate remains unconfirmed.
