/**
 * @see {@link https://playwright.dev/docs/chrome-extensions Chrome extensions | Playwright}
 */
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  retries: 2,
  webServer: {
    // e2e runs against the production artifact: the template's dev manifest
    // CSP (script-src 'self' http://localhost:3303) silently stops the MV3
    // background service worker from starting in Chromium, so a dev-mode load
    // has no extension APIs to vote round-trips with.
    command: 'pnpm build && node scripts/ready-server.mjs',
    // start e2e test after the production build is fully prepared
    url: 'http://localhost:3303/',
    reuseExistingServer: true,
  },
})
