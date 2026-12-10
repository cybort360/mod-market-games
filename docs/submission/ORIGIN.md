# MOD project origin and hackathon scope

## Prior work

MOD was split from a shared FORGE foundation. The standalone repository began as a snapshot of an existing working tree, rather than a full import of the foundation's original history. The authoring date of that v0.2 baseline is not established by this repository.

The baseline included concepts and implementation inherited before the standalone Git history. MOD does not claim the entire initial snapshot was created during the current hackathon.

## Separate hackathon feature

The submitted feature is the compare-and-create journey:

1. One resolved Solana trending-pool liquidity snapshot generates two playable flight-course mappings.
2. Both mappings use the same game seed and unchanged remaining parameters.
3. A player carries the chosen mapping into guided Studio, changes the rule and tests the real runtime.
4. Publishing records an immutable game specification. Another creator remixes that version with attribution.

The feature's owning files include `src/client/pages/demo.ts`, `src/spec/liquidity.ts`, the guided Studio flow in `src/client/studio/App.tsx`, and `tests/e2e/demo.spec.ts`. The source separates synthetic sandbox and live CoinGecko requests.

## Evidence and limits

The first standalone Git commit is `84cf7a9`, recorded on 10 December 2026 at 00:43:31 +01:00. It contains the feature and the earlier baseline together. It does not prove when every inherited file was first authored.

Subsequent commits on 10 December record the typography, identity, City and War controls, Studio layout, library refinement, visual object editor, protected deletion, validation navigation, and project menu. `BUILD_STATUS.md` records earlier development dates as project notes, not independent Git evidence.

## Eligibility status

The official Consumer Apps listing permits an existing project with a new, clearly separate feature built from 1 December, documented in the README. This disclosure identifies MOD's separate feature and inherited foundation. Organizer confirmation has not been obtained. No organizer approval is claimed, and no message has been sent on the owner's behalf.

Official listing: https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data
