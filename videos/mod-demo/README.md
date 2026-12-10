# MOD hackathon demonstration

The film records the actual MOD web application. The source script and seven narrated scenes are in this directory. Raw recordings, generated voice audio, timing metadata, and renders stay ignored locally. The reviewed 2:29 MP4 and subtitles are published as [release assets](https://github.com/cybort360/mod-market-games/releases/tag/hackathon-demo-v0.14). The exported file is 1920 × 1080 at 30 fps.

- Product target: game creators and players.
- Story: one market snapshot, two playable mappings, visual editing, testing, publication, and attributed remixing.
- Format: 1920 × 1080, H.264/AAC, below three minutes.
- Footage: local MOD server, 1440 × 900 browser viewport, real UI interactions.
- Accounts: labelled demo creators created for filming. They do not represent real users or traction.
- Public demo: synthetic sandbox, live CoinGecko disabled, payments disabled.
- Live segment: recorded separately on the local configured server. A visible caption distinguishes this from the public demo.
- Narration: free local Pocket TTS, Marius preset. No paid voice or cloud-render credits.
- Captions: burned in and provided as an SRT sidecar.

## Reproduce

Run MOD with its PostgreSQL preview configuration, create an isolated Python environment with Pocket TTS and its dependencies, then:

```bash
python videos/mod-demo/generate-voice.py
node videos/mod-demo/record.mjs
python3 videos/mod-demo/render.py
```

`DEMO_BASE_URL` overrides the default local recording origin. The recorder creates two demo accounts and stores generated credentials only in process memory. Do not point the recorder at a database whose content must stay unchanged. The live scene needs a server-side CoinGecko key. The resulting `verification.json` records duration and per-scene browser errors.

This film is a product demonstration. Human first-use testing and a separate complete release rehearsal were not performed during this preparation.
