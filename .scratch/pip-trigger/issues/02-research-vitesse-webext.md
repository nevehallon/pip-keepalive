# vitesse-webext & the rebuild surface

Type: research
Status: resolved
Blocked by:

## Question

Ground the handoff spec in the chosen stack (https://github.com/antfu-collective/vitesse-webext, Vue 3 LTS + `<script setup>` + TypeScript). Verify against the current main branch of the template:

1. Template structure: how content scripts, background, popup, and options are wired (the separate `vite.config.content.mts`/`vite.config.background.mts` builds, `src/contentScript/`, `src/background/`, `src/manifest.ts`), and how a content script is declared to run in the **MAIN world** (needed for the existing keep-alive and for reaching page video elements).
2. How the template mounts a **Vue app into the page** from a content script (the injected-UI pattern, how styles are isolated, any `shadow DOM` approach) — this is the mount point for the manual "PiP button overlaid on hover".
3. Storage: what the template gives for typed storage (VueUse `useStorage`/`storage` layer) and whether `storage.sync` is reachable for the popup toggle + options rule editor.
4. User-activation realities: when a content script (isolated or MAIN world) calls `requestPictureInPicture()` inside a `click` handler, does the browser honor the transient user gesture?
5. Context menus (`browser.contextMenus` via webextension-polyfill) — declarable from the background entry, and do they message back to content scripts portably?

Resolve by loading the "research" skill. Attach the answer here as `## Answer` with sources. Unblocks the "Manual trigger surface" (05) and "Config storage & UX" (06) grilling tickets.

## Answer

Verified against `main` of antfu-collective/vitesse-webext (Vite-powered, not WXT).

1. **Structure/wiring**: `vite.config.mts` builds popup/options/sidepanel HTML (rollupOptions.input). `vite.config.content.mts` bundles `src/contentScripts/index.ts` as an **IIFE** (`extension/dist/contentScripts/index.global.js`); `vite.config.background.mts` bundles `src/background/main.ts`. `src/manifest.ts` (typed `Manifest.WebExtensionManifest`) declares `content_scripts` (`matches <all_urls>`, `js: ['dist/contentScripts/index.global.js']`), service_worker/background, `web_accessible_resources`. `scripts/prepare.ts` + `scripts/manifest.ts` write `extension/manifest.json`. **`world: "MAIN"` is supported per content_scripts entry** in the manifest type (`world?: 'MAIN' | 'ISOLATED'`, default ISOLATED).
2. **Vue-in-page mount**: `src/contentScripts/index.ts` creates `div#__NAME__`, `attachShadow({ mode: __DEV__ ? 'open' : 'closed' })`, injects `<link rel="stylesheet" href=browser.runtime.getURL('dist/contentScripts/style.css')>` into the shadow root, then `createApp(App)` + mount. Style isolation via shadow DOM + separate bundle (`cssCodeSplit:false`; `views/App.vue` imports uno.css), exposed through `web_accessible_resources`. UI survives only until page reload; the old HMR content-script re-injector is disabled (FIXME in template). Functionally: injecting an element into a page DOM (MAIN world) vs shadow-mounting an overlay — both available; the page element itself (video) must be reached from MAIN world or proxied.
3. **Storage**: `src/composables/useWebExtensionStorage.ts` is a typed async composable but **hard-codes `browser.storage.local`**. `storage.sync` is reachable everywhere (`browser` auto-imported; `storage` permission in manifest) but you must pass a custom `StorageLikeAsync` or call `browser.storage.sync` directly — the shipped composable won't give sync without a tweak.
4. **Bridge/activation**: `webext-bridge@^6.0.1` (`onMessage`/`sendMessage` from `webext-bridge/background` and `/content-script`) handles cross-context messages. No template-level guidance on user activation crossing worlds; activate via the concrete trusted `click` handler in whichever world owns the button, call `requestPictureInPicture()` synchronously in that handler.
5. **Versions/conventions**: `packageManager: pnpm@9.7.1` (`.npmrc shamefully-hoist=true`); Vue ^3.4.38, Vite ^5.4.2, TS ^5.5.4, Vitest ^2.0.5, `@antfu/eslint-config` ^2.27.0 (`antfu()` default). Style: Composition API `<script setup>`, **single quotes, no semicolons**. Scripts: `lint` (eslint --cache .), `typecheck` (tsc --noEmit), simple-git-hooks + lint-staged. `browser.contextMenus` is available in the background entry once `contextMenus` is added to `permissions`. (github.com/antfu-collective/vitesse-webext, main)