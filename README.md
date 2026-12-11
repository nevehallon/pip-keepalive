# PiP-KeepAlive

A Manifest V3 browser extension (Chrome/Chromium) that keeps videos playing in Picture-in-Picture when their tab is hidden, and gets eligible videos (and cover-wrapped audio players) into PiP automatically per site or manually on demand.

**Demo:** https://pip-keepalive.surge.sh

## Features

- Keeps PiP playback alive when the source tab goes to the background
- Per-site auto rules (URL patterns) that promote the playing media into PiP on tab switch
- Manual trigger: hover button on PiP-ready videos, plus an in-page media picker
- Audio-only players are wrapped in a cover so they can enter PiP too
- Starter rules seeded on first install; toggle rules from the popup, edit them in Options

## Install (unpacked)

```bash
pnpm install
pnpm build
```

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `extension/` folder.

For development, run `pnpm dev` and load the same `extension/` folder; `pnpm test` runs unit tests and `pnpm test:e2e` runs Playwright tests.

## License

MIT, see [LICENSE](LICENSE). Scaffolded from Anthony Fu's [vitesse-webext](https://github.com/antfu/vitesse-webext) starter.
