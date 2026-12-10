# Public-use follow-up, 10 December 2026

MOD 0.15 is deployed for public play and creation at https://mod-production-1702c0e9.up.railway.app/mod. The walkthrough remains optional. [Public-use changes and current verification](PUBLIC_USE.md) records 158 backend checks, 58 full-suite browser checks, four production-setting checks and a real hosted signup/save/publish/play/remix/recovery run. The hosted run used temporary accounts and unlisted games, then removed the accounts. These checks supersede the earlier deliberately skipped full release rehearsal for the specific flows covered. Human playtests and real-wallet/devnet checks remain outside this evidence. After a later explicit approval, public live requests are enabled with server-only credentials and enforced budgets. Payments and stored live-data challenges remain disabled.

---

# MOD v0.14 verification

10 December 2026, Africa/Lagos. Public source and a sandbox-only deployment are now authorized. Current publication evidence appears in the final section. The earlier sections retain their historical local-only scope. No hackathon submission has been sent.

## Built

- `/mod/demo`: two playable liquidity mappings use one resolved snapshot. Only density changes. Game seed 7, Normal difficulty, Sprint and assist-off stay fixed.
- Course previews use the actual deterministic layout generator, including initial moving-obstacle positions.
- Sandbox scenarios and optional live CoinGecko data have separate labels. A failed live request removes the previous game and displays an error.
- “Build your version in Studio” opens an editable guided project. The selected rule carries into Studio. Guided tests start with synthetic Storm, data seed 7 and game seed 7.
- Save, publish, public play and remix preserve the creator’s rule. The publication banner includes a copy-link action.
- Original and published play pages explain each bound parameter’s effect beside the game.
- Duplicated published projects no longer retain the original game ID or stable URL. Publishing a duplicate creates a separate game.
- Studio market source selectors have accessible names. Cross-document transitions are disabled to prevent Chromium abort errors during fast navigation.
- README and submission evidence agree on the current version and verification. DEMO_SCRIPT.md provides a 2:50 recording sequence. PLAYTEST.md provides a first-use observation protocol.

## TypeScript and build

`npm run typecheck`: passed. Both development and optimized production client builds succeeded. The final optimized client passed all four comparison and guided-creation browser checks after cross-document transitions were disabled.

## Unit and HTTP integration

`TEST_DATABASE_URL=… npm test`: 152 passed, zero failed, zero skipped. PostgreSQL migrations, immutable publications, account authorization, production gates, competition and Solana verification were included.

The new comparison test checks projected results against the market engine for both rules across Storm, Normal and Quiet. Other inputs and readings stay identical. Additional tests reject unavailable liquidity and verify independent ownership of duplicated projects.

## File-store browser journey

30 passed, zero failed. Two PostgreSQL-only tests skipped in this mode and executed in the PostgreSQL run below.

## PostgreSQL browser journey

32 passed, zero failed, zero skipped. Includes multi-account publishing, feedback, analytics, subsequent releases, moderation, private previews, daily challenges and server-verified winning scores.

The new guided journey checks reload persistence, publication content, public play and the remix parent link. The comparison checks fixed settings, rule switching, mobile play and explicit provider failure.

## Solana browser journey

2 passed. Uses a local mock RPC and real signed wire transactions. Covers wallet linking and sign-in, provenance, disclosed devnet tips, cancellation and failed transactions. These results do not establish a real-network payment or third-party wallet-extension run.

## Desktop and mobile accessibility and visuals

47 passed. One full editor screenshot is intentionally skipped on mobile because graph editing is designed for desktop. Includes automated WCAG 2.2 AA checks on the comparison and guided Studio, in addition to existing pages.

Visual baselines were refreshed for the intended changes after inspection. A second run without snapshot updates also passed 47 checks, with the same mobile workspace skip. Submission screenshots appear in `docs/screenshots/hackathon/`. The actual local comparison and guided editor had zero horizontal overflow at the inspected desktop and mobile sizes.

## Live CoinGecko check

`npm run coingecko:check`: 24 of 25 live readings succeeded. All three games resolved every bound parameter. The six-hour recorded liquidity change correctly needs observations accumulated over time. Seven upstream credits were used during this check, with no backoff reported.

The local browser also resolved the new comparison in Live mode with attribution and retrieval time visible. Provider values vary, so stored screenshots are evidence of a run, rather than expected future values.

## Local preview

`http://127.0.0.1:3300/mod/demo` runs with an isolated PostgreSQL preview database and the configured server-side CoinGecko key. `/api/health/ready` returned `ready`, with storage and client bundle checks true. Payments stay disabled.

Test databases were created specifically for this verification on a separate local PostgreSQL instance. The existing application database and saved publications were not used.

## Still pending

- First-use sessions with people unfamiliar with MOD. Automated playthroughs do not measure enjoyment or comprehension.
- Recording and reviewing the final demo video.
- Public repository, hosting and verification from a fresh remote browser. These stay pending under the request to keep the build local.
- Organizer confirmation for the disclosed shared baseline and any applicable market-data rights. Existing release gates stay in place.

Rubric checked against the [official Consumer Apps listing](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data) on 10 December 2026. The build focuses on visible data use, a complete creation journey, Solana pool integration and a clear demo.


## Typography and dropdown refinement, 10 December

Space Grotesk replaces Bricolage for display text. Manrope replaces Geist for body text and controls. Fonts and licences are self-hosted, and preload URLs match the new files. Geist Mono stays for code.

Open dropdown menus follow the indigo and gold theme in supporting browsers, with dark native fallbacks elsewhere. Pointer, Escape, arrow-key selection and disabled-option behavior passed the new browser regression. Arcade previews no longer intercept keys from focused form controls or pickers.

TypeScript and the optimized build passed. Nine targeted browser checks passed, covering menu interaction, guided publishing, remixing and mobile gameplay. Eight asset and production-hardening tests passed. Submission screenshots and visual baselines were refreshed for the typography change.

The final visual and accessibility run passed 47 checks against the refreshed baselines without updating them. The existing desktop-only workspace capture was skipped on mobile.


## MOD logo, 10 December

A modular M and outlined Space Grotesk wordmark replace the earlier line-and-dot mark in the header, footer and favicon. The identity includes editable dark, light and single-color SVGs, a standalone symbol, transparent PNGs, and a review sheet under `docs/brand/`. The SVG exports and inline website logo share one source in `src/brand.ts`.

TypeScript and the optimized build passed. Nine asset and hardening tests passed, including the new explicit logo-route allowlist and SVG content type checks. Desktop and mobile browser checks found two correctly rendered logo placements, no page errors and no horizontal overflow. Home navigation and all five SVG routes worked. The visual and accessibility suite passed 47 checks after refreshing the intended logo changes, with the existing desktop-only workspace capture skipped on mobile.


## Market City controls, 10 December

The City renderer now has a sticky month bar, section navigation, readable purchase cards, visible validation reasons, clearer policy and research controls, preserved keyboard focus, a month shortcut, and two-step demolition. A persistent live region announces accepted actions. Events focus their decision controls and prevent month advancement until resolved. Gameplay rules and replay action formats are unchanged.

TypeScript and the optimized client build passed. Four control regressions passed: build and capacity focus, demolition confirm/cancel/Escape, pending-event focus and blocking, and 375-pixel touch navigation. Four desktop/mobile visual and accessibility checks passed against the refreshed City snapshots. The existing City full playthrough, save/resume, storm-risk and server-verified winning challenge tests also passed during the browser run.

Desktop (1440 × 1000) and Pixel 7 inspection found no horizontal overflow. Screenshots are under `docs/screenshots/hackathon/city-controls-*.png`.


## Narrative Wars controls, 10 December

Narrative Wars now has a sticky turn and order bar, section navigation, explicit attacks, separate recruitment and sending fields, quantity steppers and presets, mobile territory pickers, battle previews, visible costs and requirements, preserved keyboard focus, and a persistent action announcement region. Map clicks inspect territories. The battle rules, action formats and score calculations are unchanged.

Eight control and mobile browser checks passed. They cover map inspection without spending orders, arrow-key focus, independent quantities, invalid amounts, resource costs, garrison limits, blocked-action focus, explicit touch attacks, and the existing mobile game journeys. The four focused War regressions passed again after final section-spacing adjustments.

The full Narrative Wars playthrough and a winning locked challenge completed through the updated controls. The server accepted the winning score after replaying the submitted actions. The City winning challenge also passed in this run. All four desktop/mobile visual and accessibility checks passed against the refreshed baselines without updating them. The inspected desktop and mobile layouts had zero horizontal overflow. Screenshots are under `docs/screenshots/hackathon/wars-*.png`.

## Studio workspace redesign, 10 December

The start screen now uses the shared display typography, wider game artwork and clearer blank/template actions. The editor gives the graph more space, adds a searchable node and saved-group library, independent Library and Inspector toggles, a Project settings shortcut, and a separate test dock with a focused preview. Draft or market-setting changes flag an older preview until the creator tests again. Graph state and the mounted game survive panel and focus changes. Existing validation, autosave, history, import/export and publishing paths stay available.

TypeScript and the optimized production build passed. The file-store browser run passed 42 checks, including guided publishing/remixing, the full Studio acceptance journey, invalid graphs, history/import/export, scripts, manual values, balance checks, groups, and four new workspace regressions. The only initial failure was an outdated Endless-mode selector from the previous War layout. Both Endless checks passed after correcting the selector and rerunning after the build completed. The four workspace regressions also passed again against the final build. Two PostgreSQL browser cases were skipped because E2E_DATABASE_URL was unset.

All eight Studio desktop/mobile screenshot and accessibility checks passed again without snapshot updates. Inspected widths of 1440, 1024 and 393 pixels showed no horizontal overflow or browser errors. The local unit/integration run passed 142 checks, with 11 PostgreSQL cases skipped because TEST_DATABASE_URL was unset. Current Studio screenshots are under docs/screenshots/hackathon/studio-home.png and studio-workspace-*.png.


## Studio editing and navigation, 10 December

The Studio now provides a visual Market Object editor with optional advanced JSON, direct navigation from validation issues to graph nodes, protected object deletion with confirmation and Undo, and a compact Project menu for History, Export and keyboard help. Object IDs stay stable during editing. Deletion protection includes parameter bindings and both market-input node types. Schema indexes and edge errors resolve to existing graph nodes. New dialog handling traps focus and restores the invoking control when available.

TypeScript and the optimized production build passed. All 136 unit tests passed, including reference protection and error-path resolution. A scoped browser run passed 21 checks: visual editing and persistence, invalid form and JSON recovery, stable IDs, complex calculations, protected deletion, Cancel/Escape, Undo/Redo, removing an object while its editor is open, hidden-panel error navigation, menu keyboard/dismissal/export, and the existing Studio acceptance, publishing, remix, history and sandbox workflows. These browser checks used isolated file storage, not the PostgreSQL platform cases.

All 16 Studio desktop/mobile visual and accessibility checks passed against the refreshed baselines. Separate inspections at 1440, 1024 and 393 pixels found zero horizontal overflow and no browser or automated accessibility findings in the editor and deletion dialog. Screenshots include studio-object-editor-*.png, studio-project-menu-*.png and studio-object-delete-*.png under docs/screenshots/hackathon.


## Public demo and submission preparation, 10 December

Public app: https://mod-production-1702c0e9.up.railway.app/mod/demo. Public repository: https://github.com/cybort360/mod-market-games. The owner explicitly approved public source/history publication, then selected hosting without live data and approved a newly generated platform attestation signing key in the dedicated Railway service. No CoinGecko key or metrics token was uploaded.

Railway project mod-market-games uses a separate PostgreSQL database and one persistent Node process. The first container build exposed a production typecheck dependency on an excluded test helper. Docker now uses tsconfig.build.json for shipped code. The supported Railway IaC file configures the Docker builder, pre-deploy migrations, one replica and readiness checks. Variables remain unmanaged by IaC. The reviewed infrastructure plan contained only non-destructive service-setting updates.

Deployment ec9158e5-7735-4951-abc8-2ea9bb3749c3 succeeded. Public /api/health/ready returned status ready, storage postgres, and both storage and clientBundle checks true. Public /api/config returned liveConfigured false, historicalAvailable false and paymentsMode disabled. These are basic deployment checks, not a new complete release rehearsal.

The demo film uses seven real browser recordings, free local Marius narration and burned-in captions. Source labels remain visible. One scene shows a successful local live CoinGecko resolution and explicitly distinguishes the public synthetic-data deployment. Recording accounts are test identities, not user traction. Per-scene browser error lists, exported duration and encoding details appear in videos/mod-demo/verification.json.

The README now describes the separate hackathon feature and links the origin disclosure. Initial standalone Git history begins with commit 84cf7a9 on 10 December and does not independently prove the inherited baseline's authoring date. Organizer confirmation remains unobtained. A draft question is prepared but was not sent.

Human playtests and another complete release rehearsal were skipped at the owner's request. The existing protocol is docs/PLAYTEST.md. Final hackathon submission and organizer communication were not authorized or performed.

Final video export: 149.144 seconds, 1920 × 1080, 30 fps, H.264 video and AAC audio, about 10 MB. Selected frames were reviewed after refining narration/interaction timing. Audio analysis showed a decoded peak of -1.2 dB. All seven captured scenes reported zero browser errors. Public video files and captions are attached to the hackathon-demo-v0.14 GitHub release. YouTube upload is pending the owner's browser-profile choice.

Public /mod/demo and /mod/studio loaded at 1440 and 393 pixels. Both comparisons were visible, with zero page errors and zero horizontal overflow in the four route/viewport checks. The full staged Git object scan covered 453 blobs and found no known local credential values or common credential patterns. No private environment files, raw recordings, generated voice audio, model weights or credential state were staged.
