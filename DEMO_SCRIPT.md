# MOD submission demo recording

The final recording uses the real application at a 1440 × 900 viewport, exported at 1920 × 1080 with narration and captions. The exact exported duration appears in videos/mod-demo/verification.json and remains below three minutes. Demo accounts run on the isolated local PostgreSQL preview. The live-data scene is labelled as a local recording. The public demo intentionally uses synthetic sandbox data and has payments disabled.

The recorded narration is in videos/mod-demo/scenes.json. The sequence below is the original planning script, not a claim of second-exact final timestamps. Public app: https://mod-production-1702c0e9.up.railway.app/mod/demo. Public source: https://github.com/cybort360/mod-market-games. The final video link is listed in SUBMISSION.md.

## 0:00 to 0:20. The problem and result

Open `/mod/demo`.

Say: “Small game creators need changing worlds without writing a data integration. MOD turns Solana market activity into game rules. Here, one liquidity snapshot produces two flight courses because I changed one rule.”

Show both course previews and density values. Both use the real course generator. Explain the fixed game seed and unchanged speed, intensity and event inputs.

## 0:20 to 0:45. Play the difference

Select “Play original rule”. Dismiss the tutorial, start, and steer briefly. Select “Play reversed rule” and start again.

Say: “Thin liquidity packs this course with debris. Reversing the mapping clears space under the same conditions. Markets shape the environment. The player still steers and earns the score.”

Synthetic Storm currently resolves to density 64.82 for the original rule and 45.18 for the reversed rule, at data seed 7. Use the values visible during the recording rather than reciting stored measurements.

## 0:45 to 1:05. Prove the integration

Select Live CoinGecko, wait for resolution, then open “Inspect the snapshot and mapping”. Keep retrieval time and attribution visible.

Say: “Live mode reads the Solana trending-pool sample through CoinGecko and GeckoTerminal. Both versions reuse this response. A provider failure shows an error instead of switching to synthetic values. The source key stays on the server.”

If live access fails, show the error honestly and identify the separate sandbox demonstration. The 10 Dec verification resolved every input for all three games.

## 1:05 to 1:45. Create

Select “Build your version in Studio”. The guided project opens with synthetic Storm and fixed data and game seeds.

Rename the game in Project settings. Choose “Thin liquidity, more debris”, then “Test guided game”. Switch to “Thin liquidity, less debris” and test again. Show the changed density and identical game seed.

Say: “This is the same game specification used by the originals. I choose a mapping, test the real runtime, and save a version. Studio also supports typed node graphs for timers, thresholds and gameplay actions.”

Briefly show a second prepared Studio tab with the Storm Front example and its connected nodes. Keep the primary guided project open.

## 1:45 to 2:20. Publish and remix

Return to the guided project. Publish publicly with a release note. Open the public game. Switch to a second creator account, remix, and publish. Show the parent attribution.

Say: “Publishing preserves an immutable version. Another creator starts from this version and publishes a remix with the original credited. The public game keeps the rule I tested.”

## 2:20 to 2:40. Fair competition and Solana

Show a prepared daily challenge, its fixed settings and leaderboard.

Say: “Daily challenges lock the market inputs and game seed for everyone. The server replays submitted moves before accepting a score. Solana pool data drives the gameplay. Wallet identity and provenance are optional.”

Only show a wallet transaction after a real-wallet verification. Mock-RPC payment tests do not establish a real-network transaction.

## 2:40 to 2:50. Closing screen

Show the mobile comparison and return to the two rules.

Say: “MOD lets you play, change a rule, publish, and remix. The market supplies the conditions. You build the game. Data by CoinGecko API.”

## Before recording

- Register two local test creator accounts. Use separate browser profiles.
- Recheck live access with `npm run coingecko:check`.
- Prepare the secondary graph and challenge tabs.
- Confirm the submitted URL and public repository work from a fresh browser.
- Keep API keys, passwords, account settings and terminal environment output off screen.
- Record at no more than three minutes. Upload only after reviewing the full recording.
