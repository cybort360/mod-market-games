# MOD development handoff

## Manual acceptance checks

- Start locally. Open MOD on desktop and mobile viewport. Inspect browser console for errors. Play Market City through 12 turns and restart. Verify factory/home/shield purchases change state. Switch from normal to storm snapshot and compare outputs.
- Open Volatility. Start, change lanes using arrows and buttons, pause/resume, collide and restart. Verify changing density/speed in Studio changes the actual course. Verify a missing market field prevents play rather than silently substituting zero.
- MOD Studio: change title, author, rule range and theme; preview; publish; open public link; remix; publish and confirm parent link and original unchanged. Reload server and confirm persistence.
- Add authorized CoinGecko key, restart, verify live rows and the Solana trending pool sample. Confirm retrieval timestamp and provider attribution. Check failure path with a bad key; never display synthetic values as live.


## Coding-agent prompt 1 — Harden this alpha

Read README, source and tests. Preserve existing product routes and declarative schemas. Run the tests and actual browser smoke tests in Playwright. Fix issues, add regression tests, validate all data returned by providers, add per-source error backoff and API budget limits, bound request sizes and cache, expose source timestamps/staleness, and add typed schemas. Do not invent live data or claim untested integrations work. Keep demo and live modes clearly separated. Return exact test outputs and a list of unresolved issues.

## Prompt 2 — MOD creator experience

Improve MOD into a visually distinctive game platform. Replace the current inspector-only workflow with a node-based rules editor while preserving the safe declarative runtime. Add draft saving, undo/redo, rules validation, reusable Market Objects, input/output ports, templates and preview. Improve Market City with strategic tradeoffs, polished SVG/Canvas assets and progression. Polish Volatility with responsive controls, fair deterministic collision tests, and course completion. Add a third strategy game only after the two existing ones are complete. Add controlled historical scenario support only where data licensing and actual historical availability allow. Do not add wagering, native tokens, arbitrary user JS or mainnet payments.

## Prompt 4 — Deployment and safety

Move persistence to PostgreSQL with migrations, authenticated creator accounts, project ownership, immutable version records, parent attribution, rate limits, moderation and deletion procedures. Deploy this standalone product independently. Add secure Solana wallet authentication if appropriate and meaningful on-chain provenance without raw data commitments that violate licensing. Use devnet only if adding optional creator tips. Add CI, integration and E2E coverage, logs, monitoring and provider budget controls. Verify data license and hackathon shared-infrastructure eligibility before public commercialization/submission. Document actual deployment URLs only after deployment succeeds.

## Submission demo

MOD: open a game, explain how market inputs influence difficulty/production, modify a binding, preview a scenario, publish and play the published version. Show actual live integration separately from deterministic demo scenarios.


Disclose the original shared foundation and independently verify eligibility. Never present synthetic data as live.
