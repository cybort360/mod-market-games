# MOD premium redesign (v0.12) — design

## Intent

MOD works, but it reads as a capable prototype: dense panels, many small caps labels, a violet/amber palette and a system condensed headline font. The goal is for it to look like a proper high-end product — the kind of site a hackathon judge or a first-time player trusts on sight — while staying **MOD's own brand**. Cencori (cencori.com) was the user's reference for the *level* of polish: calm, few colours, large confident type, generous space. Nothing of Cencori's identity (wordmark, imagery, colours, copy, layout signatures) is copied.

## Goals

- A new visual system: bundled typefaces, a restrained palette, a type scale, spacing, radii, buttons, forms and motion rules, all as tokens in `public/style.css`.
- Rebuilt layouts for the surfaces people judge MOD by: the site frame (navigation), the landing page, Discover, and the game page (`/mod/g/:slug`) plus the play page frame around each game.
- Every other surface (Studio, Market, Shop, account, creator, people, challenge, the in-game HUDs and result dialogs) restyled through the tokens so it matches, without layout changes.
- Responsive to mobile, keyboard focus visible, `prefers-reduced-motion` respected, AA contrast.

## Non-goals

- No change to game rules, market data, payments, Solana, APIs or copy meaning.
- No layout rebuild of the Studio, Market, Shop or in-game screens (option C was declined).
- No new features.

## Anti-goals (a failure even if it "works")

- Looking like Cencori, or like a generic AI-generated landing page: cream + serif + terracotta, near-black + one neon accent, identical rounded SaaS cards with grey shadows, ALL-CAPS eyebrow labels over every heading, `A · B · C` meta strings, mono micro-labels, `→` on buttons.
- Looking like a crypto dashboard (tickers, neon greens, gradient washes).
- Breaking a game, a test hook, or a security setting.

## Constraints

- CSP stays exactly as is (`default-src 'self'`): fonts are self-hosted from `/fonts/`, no external requests.
- Fonts must be open-licensed: **Bricolage Grotesque** and **Geist** / **Geist Mono**, all OFL-1.1, from the `@fontsource-variable/*` npm packages (5.3.0), copied into `public/fonts/` at build time (woff2, Latin subset) with their licence files.
- Existing `id`s, `data-*` hooks and test-relied class names (`.rail`, `.tabbar`, `.topbar`, `.gamecard`, `.flagship`, `.objectives`, `#g-result`, …) keep working; where a structure changes, tests are updated in the same change.
- Hugeicons remain the only icon set. Each game keeps its own identity colours inside its art and HUD.
- Honesty rules still apply: data-mode labels (Live / Historical / Sandbox), "Powered by CoinGecko" attribution and proxy tags stay visible.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | Restyle only (tokens, fonts, buttons) on current layouts | Fast, zero test churn, but the dense panel structure remains — polished, not premium |
| **B** | **Restyle everything + rebuild the frame, landing, Discover and game pages** | **Chosen.** The surfaces that set first impressions change; tool screens keep their compact layouts that play and editing need |
| C | Rebuild every layout including Studio and HUDs | Most change, most time, most test breakage, spent on screens that already work |

## The design (decided)

### Colour

| Token | Value | Role |
|---|---|---|
| `--night` | `#0F1226` | Page background — deep midnight indigo, not black |
| `--deep` | `#161A33` | Raised surfaces (panels, menus, fields) |
| `--paper` | `#EEF0F8` | Primary text and the primary button fill |
| `--mist` | `#A4A9C4` | Secondary text (≥ 7:1 on `--night`) |
| `--gold` | `#E9BC5A` | Scores, prices, the one warm highlight |
| `--rise` / `--fall` | `#4FD1B2` / `#FF7A90` | Market up/down and success/error only |

Borders become hairlines (`rgba(238,240,248,.08)`); shadows are reserved for floating layers (menus, dialogs). Violet is retired from the chrome.

### Type

- **Display:** Bricolage Grotesque (variable; optical size on), weights 600–800, tracking −0.03em at large sizes. Page titles, game titles, hero, big numbers.
- **Body / UI:** Geist, 400/500/600, 15px body, tabular figures for numbers.
- **Mono:** Geist Mono, only for code and node port types.
- Scale (1.25 ratio, clamp-fluid): 12 · 13 · 15 · 18 · 22 · 28 · 36 · 48 · 64 · 88.
- Sentence case everywhere. Small labels lose their caps/tracking; most "kicker" labels above headings are removed outright.

### Layout and shape

- Max width 1240px, 24px gutters (16px on mobile); vertical section spacing 96–144px on marketing surfaces.
- Radii by hierarchy: 8px controls, 16px panels, 24px artwork; buttons are full pills.
- Buttons: primary = paper-white pill with night text; secondary = hairline pill; gold reserved for game actions (Play, Fly this course, purchases).
- Motion: one orchestrated load moment on the landing hero; elsewhere only motion that answers the user (press, open, hover lift on artwork). All neutralised under reduced motion.

### Site frame

Desktop: the left rail is replaced by a slim **top bar** — wordmark left; Discover, Studio, Market, Shop centred; data state + account pill right. The Studio route keeps a compact icon rail for its tools. Mobile: top bar + bottom tab bar as today, restyled. The MOD mark is redrawn in paper-white with a gold dot (no violet tile).

```
┌──────────────────────────────────────────────────────────────┐
│ MOD●      Discover  Studio  Market  Shop        ● Live  (Sign in) │
├──────────────────────────────────────────────────────────────┤
```

### Landing

The one bold moment: a **full-width live game scene** (the Volatility debris field drawn by `arcadePreview`) that is visibly reshaped by the market reading. The headline sits over it bottom-left; the reading → rule → world chain becomes a single quiet line beneath, with the Quiet / Normal / Storm switch.

```
┌──────────────────────────────────────────────────────────────┐
│                                                              │
│        [ live debris field, full bleed, ~70vh ]              │
│                                                              │
│  The market is                                               │
│  your game engine.                       Quiet Normal Storm  │
│  [Play the originals] (Open Studio)                          │
├──────────────────────────────────────────────────────────────┤
│ $9.36M trending liquidity  →  range map  →  density 41       │
└──────────────────────────────────────────────────────────────┘
  Three originals — large alternating art/text rows, not cards
  How it works — one sentence + the rules-graph illustration
  Community games — a calm grid, art first
  Footer — attribution, licensing, links
```

### Discover

Art-first grid with larger covers, title and creator only under each; filters become a single quiet row of pills; the featured game is a wide banner with the art carrying it.

### Game page and play frame

Game page: wide cover header with title, creator and one primary Play button; details (data sources, versions, remixes) in a calm two-column body. Play page: the game canvas centred with generous margins; data-mode controls collapse into one tidy settings bar above the game.

### Everything else

Inherits the tokens: fields, tables, tabs, notices, dialogs, chips, the studio's panels and node colours, Market and Shop lists, the in-game HUD frames and result dialogs.

## Delivery

1. Fonts + tokens + base components, then the **landing page first** — shown to the user for a reaction before the other pages change.
2. Frame, Discover, game and play pages.
3. Token pass over all remaining surfaces.
4. Desktop + mobile screenshots of every route; all test suites (unit/integration, both browser suites, Solana) green; `docs/DESIGN.md` rewritten for v0.12.

## Left to the builder

Exact component spacing, hover details, per-page copy trims (meaning unchanged), the exact woff2 subsetting, and how each game's identity colour sits against `--night`.
