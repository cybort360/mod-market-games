# MOD Studio (v0.6)

MOD Studio is a visual workspace for creating, testing, publishing and remixing market-powered games without writing code. Everything a creator builds is a declarative **game specification** (schema v4). That spec runs in the same deterministic rules runtime as the built-in games, in the browser, in challenges and in server-side score replay.

## 1. Workspace

`/mod/studio` opens the project list: drafts on this device, blank projects per archetype, templates, the *Storm Front* rules example, and JSON import.

| Area | Contents |
|---|---|
| Top bar | Back to projects, title, archetype, remix attribution, autosave status, Undo/Redo, Save version, Library/Inspector toggles, Project menu (History, Export, keyboard help), Test game, Publish |
| Validation bar | Live result of the same schema and graph compiler the server uses. Publish is disabled until it is valid. |
| Left sidebar | Searchable **Nodes** (market input presets and every node category), **Market** (Market Object library: built-ins and reusable project objects; customize, edit, duplicate, delete), **Variables** (custom variables and resources), **Objectives** (custom objectives, objective mode) |
| Canvas | React Flow (MIT) editor: typed ports (● number, ◆ boolean), colour-coded categories, drag-to-connect with type and cycle checks, minimap, zoom, live values during tests |
| Inspector | Selected node: parameters, plus an accessible input-connection selector (an alternative to dragging), duplicate and delete. Otherwise: project settings (title, description, creator, theme, accent colour, tagline, cover image), scene settings and market bindings. |
| Bottom panel | Test settings, focused test view, stale-preview indicator, **Balance**, **Game preview** (the real game shell), **Rules debugger** (issues linked to nodes, execution order, live node values), **Timeline** (each rules evaluation: market inputs, rules fired, effects applied) |

Built-in Market Object cards separate units and observation windows from expandable methodology. Add node and Customize use a two-column action row, with the inspection link beneath. Project-object actions share the same wrapping layout.

Customize opens a visual editor for metadata, sources and metrics, existing calculation parameters, input/output mapping and freshness settings. Nested calculations retain their structure. Observation-window text is a label; history days and recording hours change the underlying source window. Advanced JSON supports changes outside the form, validates the full object schema, and keeps the ID stable so rules retain their references. Apply changes commits one undoable edit. Source changes require reviewing units, methodology, mappings and any separate historical proxy.

Project-object deletion opens a confirmation dialog. Market bindings and both Market Object and Market change nodes count as references. Referenced definitions stay protected until their references are removed or replaced. Unused objects support Cancel, Escape, deletion and Undo. Dialogs keep keyboard focus inside and return focus when dismissed.

The validation status scrolls to the debugger. Node issues, indexed schema issues and connection issues link to the affected node. Following a link reveals the graph and Inspector, centers the node, and focuses the node for keyboard use. Connection issues select their target node when present.

Library and Inspector toggle independently without removing graph state. The Inspector header returns to Project settings. On smaller screens, panels start closed to give the canvas room. Focus test area hides the graph while keeping the game mounted. Changes to the draft or market settings mark the previous preview until another test runs.

**Keyboard shortcuts:**
- Ctrl/⌘ Z: undo
- Ctrl/⌘ Shift Z or Ctrl Y: redo
- Ctrl/⌘ S: save version
- Ctrl/⌘ D: duplicate the selected nodes
- Delete or Backspace: delete the selection
- Ctrl/⌘ Enter: test
- ?: show the shortcut help

**Drafts:**
- Autosaved to this device (localStorage) 300 ms after every change.
- Up to 30 versions kept per project: manual saves and every publish.
- Any version can be restored, and the restore itself can be undone.
- Undo history holds 100 steps; rapid edits to the same field are merged into one step.

## 2. Rules graph

### Node catalogue (`src/game/graph/catalog.ts`)

| Category | Nodes |
|---|---|
| Input | Market Object (presets for price, momentum, volume, liquidity, volatility, sector performance), Market change (since the run started), Game variable, Custom variable, Player action, Timer, Number |
| Transformation | Normalize, Clamp, Invert, Average, Weighted combination, Arithmetic (add/subtract/multiply/divide/min/max), Compare (>, ≥, <, ≤, =, ≠) |
| Logic | AND, OR, NOT, Threshold, Conditional branch, Event trigger (rise/fall/change), Cooldown, Delay, Random chance (seeded by the run) |
| Action | Change difficulty, Modify movement speed, Generate resources, Spawn obstacles, Adjust environment, Modify game state, Update objective |
| Output | Visual indicator (gauge), Resource counter, Notification, Game event (with an optional message) |

### What each action means per game

| Node | Market City | Volatility | Narrative Wars |
|---|---|---|---|
| Change difficulty (±%) | Upkeep | Course speed | Rival income |
| Modify movement speed | — (hidden) | Course speed | — (hidden) |
| Generate resources | Credits, research, residents, custom resources | Shards, hull, custom | Credits, materials, research, capital troops, custom |
| Spawn obstacles | Immediate storm (8 severity per count) | Debris ahead of the ship | Rebel troops in neutral territories |
| Adjust environment | Storm intensity, factory efficiency, happiness, tax income, research output | Vertical drift | World economy, your income |
| Game event | Storm, export boom | Gust, debris surge, shard shower, shield, slow time | Uprising, windfall |

### Typing, validation and limits (`compile.ts`)

**Validation** (identical in the studio and on the server):
- Ports are typed `number` or `boolean`; connections must match.
- One edge per input; required inputs must be connected; no self-connections.
- Node types must be catalogued and supported by the game.
- Parameters are type- and range-checked, and selections must exist (Market Objects, signals, variables, objectives, resources, events). Unknown parameters are rejected.
- Cycles are detected with Kahn's algorithm and reported with the nodes involved. The studio also refuses cycle-creating connections as you draw them.

**Limits:** at most 64 nodes, 128 edges, a chain depth of 24, 16 variables, 8 objectives and 12 custom Market Objects.

### Execution (`runtime.ts`)

- **When rules run.** The compiled graph runs in topological order at each game's evaluation point: Market City at the start of each month's simulation, Narrative Wars at the end of each turn (before the AI acts), Volatility every 30 ticks (0.5 s).
- **Inputs.** Market Object values are **locked for the session** (exposed as `m:<id>` parameters), so challenges stay fair and replayable. Game values come from the state at the start of each evaluation.
- **Continuous vs. one-off effects.** Difficulty, speed and environment actions are continuous modifiers, active while their *When* input is true. Resource, spawn, state, objective, notification and event nodes fire once, either *every* evaluation while active or only on the *rise*.
- **State.** Rule memory, variables, objective targets, HUD values and a timeline of up to 200 entries live **inside game state**. Saves, resumes, challenges and server replay therefore reproduce rule behaviour exactly; tests check replay equality with rules.
- **Plain games unchanged.** A spec without studio content plays exactly as before; the balance and replay tests are unchanged.

### Safety

- No creator JavaScript, no expression strings, no `eval`, no network access from rules, no server code execution.
- Arithmetic is a fixed operator enum. Division by zero yields 0, and results are bounded.
- Text parameters (labels, notifications) are plain text, at most 80 characters, always HTML-escaped when rendered.
- Cover images must be PNG, JPEG or WebP data URLs, checked by magic bytes, at most ~115 KB. They are rendered only through `<img>` (SVG is rejected).
- Spec request bodies are capped at 320 KB.

## 3. Game specification v4

v4 adds optional `appearance` (accent, background, cover, tagline), `scene` (objective mode and per-game settings), `variables`, `objectives`, `graph` and `objects` (custom Market Objects; ids must not shadow built-ins).

Every v1, v2 and v3 document is a valid v4 document; `upgradeSpec` only bumps `schemaVersion`. Tests confirm that v0.2 publications and templates round-trip unchanged.

**Scene settings:**
- Market City: starting credits, months, population goal, reserves goal.
- Volatility: course length.
- Narrative Wars: turns, territories needed for dominance.

**Objective mode:**
- `extend`: built-in goals and custom victory objectives must all be met.
- `replace`: only the custom victory objectives count.
- In either mode, custom failure objectives end the game when met, and built-in failure conditions still apply.

## 4. Test, publish, remix

**Test.** ▶ Test resolves the draft's bindings and graph inputs in **synthetic sandbox** (normal, storm or quiet), **live markets**, or a **historical scenario** date. Live and historical need a server CoinGecko key and never fall back to synthetic data. The game then runs inside the bottom panel, with the debugger and timeline attached.

**Sandbox tools.** All values below are synthetic and labelled as such.
- **Market over time.** A script blends the three scenarios across synthetic days (shock and recovery, calming down, build-up, swings) and plays as a replay timeline:
  - Market City and Narrative Wars move once per month or turn over 24 days.
  - Volatility moves once per 1,500-unit course segment, so its script plays its phases in order (two segments on the default course).
  - Market Object and Market change nodes see the new values, and the Timeline tab shows them per step.
- **What-if values.** Set each bound game parameter and each graph Market Object by hand.
- **Seeds.** *Data seed* fixes the synthetic data; *Game seed* fixes the game's random draws. After a run, *Keep this seed* pins the seed you just played.
- **Balance check** (bottom panel):
  - Plays the draft with a skilled scripted player and with a player who does nothing, against normal, storm, quiet and the selected script, using a fixed seed list. That is 12 runs per case on City and Wars, and 6 on Volatility.
  - Reports win rate, average length, average score, the most common loss and action nodes that never fired, with plain-language findings.
  - The scripted players are simple heuristics that do not understand custom rules, so read the numbers as a rough guide.

**Node groups.**
1. Select nodes (Shift-click to add to a selection) and save them as a named group.
2. Groups live on this device and appear under *Nodes → Your groups*.
3. Inserting a group adds copies with fresh ids. Settings that refer to variables or objectives the project lacks show up in the Rules debugger.

**Rules examples.** The six examples on the studio home each teach one pattern; `tests/unit/sandbox.test.ts` validates them.

**Publish.**
1. The spec must pass validation.
2. The studio checks that every binding and graph input resolves in sandbox.
3. It then posts the immutable version.

The public URL `/mod/p/<id>` plays the game with its rules, HUD, timeline, cover and tagline. Each new publish of the same project is linked as a child of the previous version, so the version chain is visible from the game page.

**Remix.** *Remix in Studio* on any published game creates a project with remix attribution ("Remix of …"). Its first publication records the original as its parent.

**Export / import.**
- **Export** downloads `{format: 'mod-game-spec', spec}`, a validated spec. Specs contain bindings only, never market values, readings or provider data.
- **Import** validates and upgrades the file before creating a new project. Invalid files are rejected with the first issues listed.

## 5. Verified acceptance workflow (Playwright, `tests/e2e/smoke.spec.ts`)

**"Studio acceptance".** Every step runs through the UI with no source changes:
1. Blank Market City project.
2. Title, description, tagline, accent colour and PNG cover.
3. Volatility Market Object → Threshold, connected by a real canvas drag.
4. Threshold → *Adjust environment: storm intensity +50*, *Adjust environment: factory efficiency −40*, and a notification, connected via the inspector.
5. Duplicate (Ctrl+D), undo, redo, delete.
6. Population goal set to 150, plus a custom objective "Endure 2 storms".
7. Save version (Ctrl+S), then reload; the autosaved draft is intact.
8. Test in the sandbox storm scenario. The timeline shows the storm and factory effects; the debugger shows `thre1.above`.
9. Publish, then open the public URL. The cover, tagline, changed objectives, rule notification and timeline are all present.

**Other studio tests:**
- Invalid graphs block publishing.
- Cycle-creating options are disabled.
- Type-mismatched drags are refused.
- Templates, version restore, export without market data, import (valid and invalid), remix attribution and the parent link all work.

## 6. Limitations

- **Drafts are per device** (localStorage). Server-side drafts, private previews and collaboration belong to the distribution-platform work.
- **Market inputs are constant within a session.** This is a deliberate fairness choice; values change between sessions and days. Rules can still react to in-game values, timers and player actions over time.
- **No custom art pipeline beyond a cover image.** Games use the built-in archetype art with creator colours.
- **Three supported archetypes.** Creators configure them; they cannot add new mechanics, by design (constrained, safe system).
