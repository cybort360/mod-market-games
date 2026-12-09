# MOD premium redesign (v0.12) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give MOD its own premium look: bundled fonts, a new token system, a top-bar frame and rebuilt landing, Discover and game pages, with every other surface restyled through tokens.

**Architecture:** All styling stays in `public/style.css` (rewritten token layer + components). Fonts are copied from `@fontsource-variable/*` into `dist/client/fonts/` by the build and served by an allowlisted static route. Page markup changes are confined to `main.ts` (frame), `pages/home.ts`, `pages/game.ts`, `pages/player.ts` and the Discover grid.

**Tech Stack:** TypeScript, esbuild, plain CSS, Playwright, node:test.

**Spec:** `docs/superpowers/specs/2026-12-03-premium-redesign-design.md`

## Global Constraints

- CSP unchanged: `default-src 'self'` — no external font or asset requests.
- Fonts: Bricolage Grotesque, Geist, Geist Mono — OFL-1.1, `@fontsource-variable/*` 5.3.0, latin woff2 only, licences shipped.
- Tokens: `--night #0F1226`, `--deep #161A33`, `--paper #EEF0F8`, `--mist #A4A9C4`, `--gold #E9BC5A`, `--rise #4FD1B2`, `--fall #FF7A90`; hairline `rgba(238,240,248,.08)`.
- Radii 8 / 16 / 24 px; buttons are pills; primary = paper fill, night text.
- Sentence case; no caps eyebrow labels, no `·`-joined meta in new markup, no `→` on buttons.
- Keep test hooks: `.rail`, `.tabbar`, `.topbar`, `.gamecard`, `.flagship`, `.objectives`, `#g-result`, all ids and `data-*` used by tests.
- Data-mode labels, CoinGecko attribution and proxy tags stay visible.

## Review Focus

- Narrow widths (375px) on landing hero and top bar: nothing overflows horizontally — pinned by `tests/e2e/mobile.spec.ts` overflow assertion.
- Font route: an unknown or traversal font path is a 404, never a file read outside `dist/client/fonts` — unit test in `tests/unit/hardening.test.ts`.
- Reduced motion: the hero load animation is disabled under `prefers-reduced-motion` — CSS rule, checked in screenshots.
- Keyboard: every nav link and the scenario switch shows a visible focus ring on `--night`.
- Game identity colours still read on `--night` (City amber, Volatility cyan, Wars faction colours) — visual check per game.

---

### Task 1: Fonts served from MOD's own origin

**Files:** Modify `package.json`, `scripts/build-client.ts`, `src/server/static.ts`, `src/platform/http.ts` (no change expected — verify); Test `tests/unit/hardening.test.ts`.

**Produces:** `/fonts/bricolage.woff2`, `/fonts/geist.woff2`, `/fonts/geist-mono.woff2`, `/fonts/LICENSE-*.txt`, served as `font/woff2` with immutable caching.

- [ ] Install `@fontsource-variable/bricolage-grotesque`, `@fontsource-variable/geist`, `@fontsource-variable/geist-mono`.
- [ ] Test: `font assets are allowlisted` — `resolve('/fonts/geist.woff2')` is `'fonts/geist.woff2'`; `resolve('/fonts/../package.json')` and `resolve('/fonts/x.ttf')` are `null`.
- [ ] Build copies the three latin wght woff2 files + licences into `dist/client/fonts/`; `static.ts` adds pattern `/^fonts\/[a-z-]{1,40}\.woff2$/` and type `font/woff2`.
- [ ] Run `npm test` — PASS.

### Task 2: Token system and base components

**Files:** Rewrite `public/style.css` token layer, typography, buttons, forms, chips, notices, dialogs, tables; update `docs/DESIGN.md`.

- [ ] `@font-face` for the three families (`font-display: swap`), tokens from Global Constraints, type scale 12/13/15/18/22/28/36/48/64/88.
- [ ] Legacy token names (`--ink`, `--surface`, `--violet`, `--amber`, …) aliased to new tokens so untouched surfaces inherit the look.
- [ ] Build and screenshot `/mod/market` and `/mod/studio` to confirm inheritance.

### Task 3: Landing page first (user review gate)

**Files:** `src/client/main.ts` (frame), `src/client/pages/home.ts`, `public/style.css`.

- [ ] Frame: desktop top bar (wordmark, Discover/Studio/Market/Shop, data state, account pill); `.rail` kept only on the Studio route; mobile tab bar unchanged in structure; new mark (paper glyph + gold dot).
- [ ] Landing: full-bleed live `arcadePreview` hero with headline, CTAs and the scenario switch; one-line reading → rule → world strip; originals as alternating art/text rows; how-it-works; community grid; footer.
- [ ] Update `tests/e2e/mobile.spec.ts` / `platform.spec.ts` selectors only where structure moved.
- [ ] Screenshot desktop + mobile, show the user, adjust.

### Task 4: Discover, game page, play frame

**Files:** `src/client/pages/home.ts` (Discover grid), `src/client/platform.ts`, `src/client/pages/game.ts`, `src/client/pages/player.ts`, `src/client/provenance.ts` (markup classes only), `public/style.css`.

- [ ] Art-first cards (title + creator), pill filters, wide featured banner.
- [ ] Game page cover header + single Play; two-column details.
- [ ] Play frame: centred game, data settings in one bar.

### Task 5: Token pass over remaining surfaces + verification

- [ ] Studio, Market, Shop, account, creator, people, challenge, HUDs, result dialogs: fix any contrast/spacing that the alias layer leaves off.
- [ ] `npm run typecheck && npm test`, both Playwright suites, Solana suite — all PASS; `npm run screenshots` reviewed; BUILD_STATUS v0.12 entry.
