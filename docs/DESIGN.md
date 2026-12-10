# MOD design system (v0.12)

MOD should feel like a premium product people trust on sight: calm, confident, spacious, and clearly its own brand. It must never look like a crypto dashboard. Styles live in [`src/client/styles/`](../src/client/styles/) as cascade layers (see *Stylesheet structure*), bundled into `/style.css` at build time. Every token and component is shown on the live catalogue at **`/mod/styleguide`**. Procedural game art lives in [`src/client/art.ts`](../src/client/art.ts). The design decision record is [docs/superpowers/specs/2026-12-03-premium-redesign-design.md](superpowers/specs/2026-12-03-premium-redesign-design.md).

## Principles

1. **One bold moment per surface.** On the landing page it is the live stage: a full-bleed Volatility course redrawn by a real (sandbox) market reading. Everything around it stays quiet.
2. **Art leads, words follow.** Cards and game rows put art first, with a title and creator beneath. There are no caps labels above headings.
3. **Few colours, used for meaning.**
   - Paper white is for text and primary actions.
   - Gold is for scores, prices and game actions.
   - Rise and fall are only for market moves, success and errors.
4. **Tools stay compact.** The studio workspace, HUDs and data tables keep dense controls; only their skin changed.
5. **Every game keeps its identity** inside its art and shell. The platform frame stays neutral.
6. **State is always explained.** Loading, empty, error, stale and validation states each have a defined treatment and plain-language copy. Data-mode labels, CoinGecko attribution and historical-proxy tags are always visible.

## Logo

The MOD monogram uses a filled, modular M with a separated gold segment. The wordmark uses outlined Space Grotesk 700, so exported SVGs do not depend on installed fonts. The header and footer share `src/brand.ts` with the generated favicon and downloadable assets.

Exports live in `docs/brand/`: dark-surface, light-surface and single-color lockups, a standalone symbol, transparent PNGs, and a review sheet. Run `npm run brand:export` to regenerate the SVG exports from the source. The regular build generates the same assets under `/brand/` using an explicit server allowlist. The Space Grotesk licence accompanies the exports.

## Colour tokens

| Token | Value | Use | Contrast |
|---|---|---|---|
| `--night` | `#0F1226` | Page background (midnight indigo, not black) | |
| `--deep` | `#161A33` | Panels, menus | |
| `--lift` | `#1D2242` | Rows, chips, hover | |
| `--well` | `#0B0E1E` | Inputs, canvases | |
| `--paper` | `#EEF0F8` | Text; primary button fill | 16.3:1 on night |
| `--mist` | `#A4A9C4` | Secondary text | 8.0:1 night, 7.4:1 deep |
| `--dim` | `#8E94B4` | Tertiary text | 6.2:1 night, 5.7:1 deep |
| `--gold` / `--gold-soft` | `#E9BC5A` / `#F3D9A0` | Scores, prices, game actions (dark label 10.3:1) | 10.4:1 night |
| `--rise` / `--fall` | `#4FD1B2` / `#FF7A90` | Market up/down, success, live, errors | 9.8:1 / 7.4:1 |
| `--sky` | `#9FB4FF` | Number ports and edges, code | 9.2:1 |
| `--hair` / `--hair-strong` | 8% / 16% paper | Borders and dividers | |

Legacy names (`--ink`, `--surface`, `--violet`, `--amber`, `--teal`, `--ember`, …) are aliased to these tokens, so older markup inherits the system. Violet is retired from the frame. Gradients appear only in game art, the stage scrim and the faint wash on challenge cards.

## Typography

| Role | Face | Notes |
|---|---|---|
| Display | **Space Grotesk** 500–700 | Page and game titles, hero, big numbers. Tracking −0.03 to −0.045em, line-height ~1. |
| Body / UI | **Manrope** 450–650 | 15px body, tabular figures for numbers. |
| Mono | **Geist Mono** | Code and node port types only. |

- **Hosting:** all three fonts are OFL-1.1 and come from `@fontsource-variable/*`. The build copies the Latin variable-weight woff2 files and their licences to `dist/client/fonts/`. `src/server/static.ts` serves them from an allowlist (`fonts/<name>.woff2`, `fonts/LICENSE-<name>.txt`) with immutable caching. The CSP is unchanged.
- **Scale (fluid with `clamp`):**
  - landing headline: 48–104px
  - flagship titles: 40–60px
  - page h1: 40–72px
  - h2: 28–52px
  - h3: 18px
  - body: 15px
  - labels: 12–13px
- **Case:** sentence case everywhere. Small labels have no caps or tracking. The one exception is the Narrative Wars in-game HUD, which keeps its military caps as part of that game's identity.

## Dropdown menus

Dropdowns use indigo surfaces, paper text, gold selection marks and a visible gold focus ring. Long option names wrap within a scrollable menu capped to the viewport. Studio menus render above scroll panels.

The implementation uses native select semantics with [customizable select styling](https://developer.mozilla.org/en-US/docs/Learn_web_development/Extensions/Forms/Customizable_select) in supporting browsers. Other browsers keep dark native menus. Keyboard selection, disabled options, form values and React change events retain browser behavior. Arcade keyboard shortcuts ignore form and picker focus.

## Spacing, shape and motion

- **Spacing:** a 4px grid: `--s1` … `--s9` = 4, 8, 12, 16, 24, 32, 56, 96, 144. The content width is 1240px, with 24px gutters (16px on mobile). Sections are 96px apart.
- **Radii follow hierarchy:** 8px for controls, 16px for panels and cards, 24px for large artwork, and full pills for buttons, chips and the segmented control.
- **Shadows** only on floating layers (dialogs) and large artwork.
- **Motion:**
  - One orchestrated moment: the landing copy and stage bar rise in on load.
  - Everything else answers the user: button press, card art zoom on hover, dialog fade-and-rise, skeleton shimmer.
  - All of it is neutralised under `prefers-reduced-motion`, and the games also have their own Reduced-motion toggle.

## Frame

- **Desktop top bar:** a sticky, blurred bar with the wordmark on the left, Discover / Studio / Market / Shop in the centre (plus Dashboard and Moderation for staff), and the data state and account pill on the right.
- **Brand mark:** a paper-white "M" with a gold dot.
- **Mobile:** the top bar shows the wordmark and account; the fixed bottom tab bar (`.tabbar`) gives navigation, with the active icon in gold.
- **Footer:** columns for brand, data attribution (Powered by CoinGecko, Data by CoinGecko API, GeckoTerminal) and ground rules, then the fine print.
- **Studio:** the start screen uses a 1120px content width with game artwork, a guided entry, local drafts and compact examples. The workspace runs full width: searchable library, flexible graph canvas, project/node inspector, and a separate test dock. Library and Inspector collapse independently. At 900px and below, visible panels stack with the graph. The test dock offers a focused view and flags stale previews. Studio styles live in `studio.css`, including the guided flow. History, Export and keyboard help use a native Project menu disclosure with Escape and outside dismissal. Custom Market Objects use a form editor with optional JSON, while deletion dialogs list protected references and support restoration through project Undo.

## Components

| Component | Classes | Notes |
|---|---|---|
| Buttons | `button`, `.button`, `.secondary`, `.ghost`, `.amber`, `.small`, `.big`, `.iconbtn` | Pills. Primary is paper with a night label; secondary is a hairline outline; `.amber` (gold) is reserved for game actions and purchases. Heights are 44px by default, 34px for `.small` and 52px for `.big`. |
| Forms | `input`, `select`, `textarea`, `label`, `.check`, `.fieldgrid` | Well background, hairline border, paper focus halo, custom select chevron. `aria-invalid` shows a fall-coloured border. |
| Segmented control | `.seg` | Pill track; the pressed option is paper. |
| Section heads | `.section-head`, `.section-head.lead` | `.lead` sets a large title on the left and a short paragraph on the right. |
| Landing stage | `.stage`, `.stage-art`, `.stage-copy`, `.stage-bar`, `.chain` | Full-bleed `heroScene()` art with the copy over a left scrim. On mobile the art sits on top and the copy below. |
| Originals | `.flagships` > `.flagship` | Alternating art and text rows; stacked on mobile. Each identity sets `--accent`. |
| Game card | `.gamecard` | 4:3 art with a hover zoom and a paper "View game" chip; title, creator and real stats. |
| Featured | `.featured`, `.feature-main`, `.feature-side` | Wide art banner plus side picks. |
| Game hero | `.game-hero` | Full-bleed art with a scrim and the title in display type. |
| Play page | `.playhead`, `.databar`, `.shell-bar` | Title block with actions, then calm outlined bars for data mode and game options. |
| Status | `.tag`, `.dot` | Outline pills; live is rise, sandbox is gold. |
| Notices | `.notice` (`.error`, `.good`, `.warn` / `.stale`) | Tinted panels. |
| Empty / loading | `.empty`, `.skeleton`, `.loading` | Dashed outline empty state with an action. |
| Dialogs | `.overlay` > `.panel` | Blurred backdrop, fade-and-rise. |
| Panel headings | `.panel > .kicker:first-child` | Rendered as a 15px paper heading. |
| Editor nodes | `.modnode`, `.port`, `.h-number`, `.h-boolean` | Indigo nodes with a category stripe; number edges in sky, boolean edges in gold. |

## Icons

Every UI icon comes from the **Hugeicons free pack** (`@hugeicons/core-free-icons`, MIT licence), rendered as inline SVG through `icon()` and `iconPath2D()` in `src/client/icons.ts` and `src/client/studio/Icon.tsx`. Icons are decorative next to text labels. Icon-only controls carry an accessible label. The top bar shows text only; the mobile tab bar shows an icon above each label.

## Game identities

| Game | Accent | Where |
|---|---|---|
| **Market City** | Gold | `cityArt`; `.shell.city`. A night-time isometric city whose windows light up with its condition. |
| **Volatility** | Cyan `#7fe7ff` | `arcadeArt` / `heroScene` (the landing stage); canvas renderer; `.shell.arcade`. Debris count follows the density parameter. |
| **Narrative Wars** | Parchment `#E7C08A`, serif titles | `warsMapArt`; `.shell.wars`. A heraldic strategy map. |

## Stylesheet structure

`src/client/styles/index.css` declares the layer order and imports one file per layer. esbuild bundles them into `dist/client/style.css`, served as `/style.css`.

| Order | Layer / file | Holds |
|---|---|---|
| 1 | `tokens` | Colour, type, spacing and radius tokens. `@font-face` sits outside the layer. |
| 2 | `base` | Resets, typography, focus, reduced motion, the `.hi` icon default |
| — | `transitions.css` (unlayered) | Cross-page View Transitions (`@view-transition` must stay unlayered) |
| 3 | `controls` | Buttons and form fields |
| 4 | `frame` | Top bar, footer, mobile tab bar |
| 5 | `components` | Panels, status, notices, dialogs, data, artwork, game cards |
| 6 | `pages` | Landing, discovery, game details, play page |
| 7 | `games` | Gameplay shell and per-game identities |
| 8 | `studio` | Workspace and editor nodes |
| 9 | `extras` | Auth, dashboard, contextual icon rules, style guide |
| 10 | `responsive` | Breakpoints, last so they refine every layer |

**Rules of the cascade:**
- A later layer beats an earlier one regardless of specificity. A context rule must therefore sit in the same layer as the default it refines, or in a later one.
- A general default such as `.hi` belongs in `base`, so that refinements like `nav.primary a svg` can win.
- Responsive rules that must not override specific components exclude them, for example `.panel:not(.overlay > .panel, .workspace .panel, .databar)`.
- **Unlayered CSS beats every layer.** React Flow's stylesheet (`/xyflow.css`) is unlayered, so every rule that styles a React Flow element stays unlayered at the end of `studio.css`. That includes the `.port .react-flow__handle`, `.h-number` and `.h-boolean` handle rules.

**How the split was checked:** for every element on ten routes plus the Studio workspace, at desktop and Pixel 7 sizes, the styles computed with the layered bundle were compared against the same rules flattened back into their original single-file order. After the fixes above, the only remaining difference was a hover state.

## Page transitions

- **What runs:** cross-document View Transitions, as CSS only, with no library. The top bar and tab bar stay still while the content fades and rises (160ms out, 320ms in).
- **Opting out:** browsers without support navigate normally, and `prefers-reduced-motion` turns transitions off.
- **Guard in `main.ts`:** leaving a page while its own incoming transition is still running, or within 600ms of it appearing, makes Chromium abort with a console error. The `pageswap` handler skips the outgoing transition in that case.
- **Limitation:** in automated Chromium, about 60% of navigations animated during testing. The others were silently dropped by the browser, with no error, and navigated normally. MOD's code never skipped one; the cause wasn't pinned down. The transition is an enhancement, not something the site relies on.

## Quality checks

- **`npm run test:visual`** (local, not CI) runs two suites:
  - **Snapshots:** 19 screenshots (10 desktop at 1440×900, 9 on Pixel 7; the Studio workspace is desktop-only), mostly full-page, with a tolerance of 200 pixels.
    - Masked: resolution timestamps and ingestion counters (they change per run) and live game surfaces (canvas glow and SVG weather run on a clock).
    - Practice-game seeds are pinned, and the pointer is parked before each capture.
  - **axe-core WCAG 2.2 AA:** scans 9 routes on both viewports; a serious or critical finding fails the run.
- **Lighthouse (landing, 2026-12-03):** Accessibility, Best Practices and SEO all scored 100 on desktop and mobile.
- **Speed (throttled to "Fast 3G" with 4× CPU slowdown):**
  - Layout shift is 0.000–0.025 on all pages; it was 0.33 (desktop) and up to 0.82 (mobile) before the page area reserved a full screen of height.
  - The Studio start screen paints in about 2.3s instead of 12.5s, because it is plain HTML that React takes over.

## Accessibility

- **Focus:** a 2px paper ring with a 3px offset on every focusable element, a skip link, and `aria-current` on navigation.
- **Contrast:** every text token meets WCAG AA against both backgrounds (see the table). Games keep their High-contrast mode.
- **Reduced motion:** honoured globally and per game.
- **Touch:** targets are at least 34px, 44px by default, and 52px for gameplay holds.
- **Layout:** no horizontal overflow at Pixel 7 width on any main route (checked by `tests/e2e/mobile.spec.ts` and the v0.12 visual review). Anchor targets clear the sticky bar (`scroll-padding-top`).
- **Fixes from the axe audit:**
  - Cover art is decorative (`aria-hidden`).
  - Art links that duplicate a title or Play link leave the keyboard and screen-reader order (`tabindex="-1"`, `aria-hidden`).
  - The Narrative Wars map is a labelled group whose territory buttons contain no text; the labels are drawn in a separate, non-interactive layer.
  - Scrollable tables are focusable regions.
  - Game-card title links are at least 24px tall.
