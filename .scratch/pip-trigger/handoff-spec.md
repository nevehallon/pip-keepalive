# Handoff Spec — PiP-KeepAlive Rebuild (`pip-trigger`)

Date: 2026-08-28
Status: **locked** — every decision on the wayfinding route is resolved; nothing is left to decide before implementation.

Role: the single plan artifact an implementer holds to build the rebuild. It consolidates the wayfinding map and its six tickets into an implementable document.

Authority: this spec is authoritative on **what** to build. For **why**, consult [map.md](map.md) and the tickets under `issues/` (ticket `## Answer` sections are the canonical decision record; ticket 05's and 04/06's key paragraphs were explicitly marked to carry into this spec verbatim — they do, below). Research depth lives in `issues/*` and `research/05-user-activation.md`; do not re-derive it. Glossary terms from the repo `CONTEXT.md` are authoritative and used unqualified below; any new term is defined inline where it appears.

## 1. Deliverable

One Manifest V3 Chrome extension rebuilt on [antfu-collective/vitesse-webext](https://github.com/antfu-collective/vitesse-webext), replacing the current v1.1 "PiP Background Playback Fixer" (`content.js` + `manifest.json`) under a single extension update path. It ships four capabilities:

- **keep-alive** — mechanical port of the existing content script, behavior unchanged.
- **promotion** (auto) — per-site auto-rules that steer Chrome's browser-initiated PiP promotion at tab-switch.
- **manual trigger surface** — hover-overlay button, per-video context menu, force-now selector.
- **config surface** — popup per-site toggle + options rule editor.

## 2. Scope & non-goals (v1)

- **Chrome-only.** The auto path depends on Chrome's browser-initiated promotion (media-session `enterpictureinpicture` action handler), which Chrome 134+ fires on tab occlusion subject to a Media-Engagement threshold and a per-site user approval the browser itself manages; it is a zero-gesture path — `autopictureinpicture` never shipped and is not used. Firefox desktop 153+ and Safari have only the manual API, so they are a future manual-only port, not v1. Target: desktop Chrome.
- No backend or cloud sync beyond browser `storage.sync`.
- keep-alive is ported as-is, not re-architected; its behavior is part of the deliverable contract.
- No global master switch (the empty ruleset **is** the off switch) — flagged future (§15).
- No "test against current tab" in Options (needs `activeTab`, which Options opened outside an action click lacks); the force-now field validates selectors live — flagged future (§15).
- No per-site suppression of the hover overlay; no exit affordance on the overlay (exit is the PiP window's own controls).

## 3. Stack & conventions (user-fixed)

From [ticket 02](issues/02-research-vitesse-webext.md), verified against `main` of the template:

- Vite-powered MV3 template, **not** WXT. `packageManager: pnpm@9.7.1` (`.npmrc shamefully-hoist=true`). Vue ^3.4.38, Vite ^5.4.2, TS ^5.5.4, Vitest ^2.0.5, `@antfu/eslint-config` ^2.27.0.
- Source layout: `src/contentScripts/index.ts` bundled by `vite.config.content.mts` as an IIFE → `extension/dist/contentScripts/index.global.js`; `src/background/main.ts` bundled by `vite.config.background.mts`; `src/manifest.ts` is the typed manifest; popup/options HTML come from `rollupOptions.input` in `vite.config.mts`; `scripts/prepare.ts` + `scripts/manifest.ts` write `extension/manifest.json`.
- In-page Vue mount (template pattern): the content script creates a `div#__NAME__`, `attachShadow({ mode: __DEV__ ? 'open' : 'closed' })`, injects `<link rel="stylesheet" href=browser.runtime.getURL('dist/contentScripts/style.css')>` into the shadow root, then `createApp(App) + mount`. Style isolation via shadow DOM + separate bundle (`cssCodeSplit: false`), exposed through `web_accessible_resources`.
- `world: "MAIN"` is supported per content_scripts entry in the manifest type (default ISOLATED).
- Conventions: Composition API `<script setup>` + TypeScript, single quotes, no semicolons. Scripts: `lint` (`eslint --cache .`), `typecheck` (`tsc --noEmit`). `browser` is auto-imported (webextension-polyfill).
- Note: the old content-script HMR re-injector is disabled upstream (template FIXME) — do not restore it.

## 4. Data model — the ruleset

- One `storage.sync` key `rules`: an array of **auto-rules**. Default is `[]`; an empty ruleset is inert (guard 3, §6).
- Rule shape — lean and extensible (unknown keys tolerated, so the schema can grow):
  ```
  { id: number, host: string, urlPattern?: string, enabled: boolean, targetSelector?: string }
  ```
  - `id` — numeric, auto-increment (max existing + 1 at creation, single writer at a time, last-write-wins). Keeps §5's tie-break deterministic and ordered.
  - `host` — exact hostname, lowercased, no scheme/port/wildcard.
  - `urlPattern` — optional Chrome match pattern (e.g. `https://*.example.com/*`).
  - `targetSelector` — optional pinned target (§8).
  - **No timing dimension and no condition set in v1.** A rule is a per-site on/off for tab-switch promotion; `play`/`load` timing and `muted`/`playing`/`video-count` conditions are dropped (`requestPictureInPicture()` needs a transient gesture, so rule-side timing is impossible; Chrome already enforces unmuted+playing+engagement; conditions would be a silent-never-fire trap or edge-case engine complexity). Doors closed but openable.
- The template's storage composable hard-codes `browser.storage.local` — adapt it to `browser.storage.sync` (pass a custom `StorageLikeAsync`, or call `browser.storage.sync` directly). Rules are tiny; sync's per-item quota is irrelevant.

## 5. Matching & conflict precedence

- A rule matches a page by exact `host` (the page URL hostname, lowercased); if `urlPattern` is present it must additionally match the page URL under Chrome match-pattern semantics.
- Multiple rules matching one URL: **most specific wins** — a `urlPattern` rule beats a host-only rule; a longer pattern beats a shorter one; a tie breaks to lowest rule `id` (deterministic, ordered by §4's numeric ids).

## 6. Good-neighbor guards — hard rules, implement verbatim

1. Never promote when `document.pictureInPictureElement` is already set.
2. Never attempt an element carrying `disablePictureInPicture` — skip it (attempting yields `InvalidStateError`).
3. No auto behavior on any site with no matching enabled rule (empty ruleset = fully inert).
4. The auto path never consumes a user gesture.

## 7. Feature A — keep-alive (mechanical port)

- Port `content.js` onto the new stack, behavior unchanged (semantics: capture-phase `visibilitychange` → `stopImmediatePropagation()` while PiP is active, so background tabs keep playing):
  ```js
  document.addEventListener('visibilitychange', (event) => {
    if (document.pictureInPictureElement) {
      event.stopImmediatePropagation()
    }
  }, { capture: true })
  ```
- Declared `<all_urls>`, `run_at: document_start`, `all_frames: true`, `world: MAIN`. Keep it as its own minimal module, separated from the trigger engine.

## 8. Feature B — promotion (auto path)

Auto behavior is opt-in per site. Mechanism: when enabled, the topmost frame registers the media-session `enterpictureinpicture` action handler; Chrome fires it at tab-switch without a page gesture; inside the handler activation is granted and the extension **steers** the promotion.

- **Handler lifecycle**: topmost-frame document matches ≥ 1 enabled rule → register the `navigator.mediaSession` `enterpictureinpicture` handler; matches none → unregister. Idempotent. Re-evaluate on `storage.onChanged` so rule edits apply without a reload. Registering clobbers the site's own handler — accepted, and opt-in-only (guard 3).
- **Candidate registry**: per document, the live set of eligible videos — MutationObserver on `<video>` add/remove + `storage.onChanged`. Separate from the manual surface's pip-ready tracking (§9).
- **Eligibility**: playing (`!paused`), not already in PiP, no `disablePictureInPicture`, has a video track.
- **Steering at fire time**: pick an eligible candidate by precedence — `targetSelector` (**pinned target**) → most-recently-`play()`-started → first `<video>` in DOM (**heuristic precedence**). Pinned-target miss = **no-op** (never silently fall back to a video the user didn't pin). Zero eligible candidates at fire time → silent no-op (never fight Chrome's non-promotion). Re-check guards 1–4 at the moment of the call.
- **Frame scope**: auto steering operates in the **topmost frame's document only**; iframe videos on an auto-PiP site are out of auto-rule scope (the manual surface covers them).

## 9. Feature C — manual trigger surface

**pip-ready** (manual applicability, glossary term): `pictureInPictureEnabled` true, not already in PiP, no `disablePictureInPicture`, readyState ≥ HAVE_METADATA, has a video track. **Paused videos are pip-ready** (the click is the gesture; PiP shows the paused frame). Distinct from auto eligibility, which requires playing.

### C1. Hover-overlay button (default path)

- Reveal on hover over the video **or** keyboard focus (video or button), ~150ms fade. A real tabbable `<button>` placed in the a11y tree on reveal (`:hover` + `:focus-visible`/`focus-within`), ARIA label "Enter Picture-in-Picture".
- **Mount**: one Vue app per document (template in-page pattern, §3) owns the overlay layer. Each button is body-appended, `position: fixed`, rAF-synced to its video's client rect, positioned **top-right of the video with a small inset**, never injected into the player DOM. The layer is `pointer-events: none`; only the button captures clicks — the extension never eats site clicks. (The shadow-root host is appended to `body`; shadow DOM does not affect `position: fixed`.)
- Videos below 64×36 CSS px get no button (thumbnail clutter).
- Click handler calls `requestPictureInPicture()` **synchronously in the trusted click**; rejections swallowed.
- While `document.pictureInPictureElement` is set the button hides; **no exit affordance in v1** (exit is the PiP window's own controls).
- **Tracking**: its own pip-ready set via MutationObserver + rAF rect-sync, re-attached on SPA route changes (URL-change watcher). Separate from §8's candidate registry.
- Good neighbor: the overlay always shows on every pip-ready video in every frame — whether the site offers its own PiP is undetectable, so collisions are handled by **design** (pointer-events isolation, corner placement, compact size), not detection. No per-site suppression switch in v1.

### C2. Context-menu fallback

- Background registers a `contexts: ['video']` item titled "Picture in Picture".
- `onClicked` → `chrome.scripting.executeScript` into `info.tabId` + `info.frameId` (curried gesture, frame-level, works in ISOLATED or MAIN world) injecting a function that matches the clicked video by `srcUrl`/`currentSrc` and calls `requestPictureInPicture()` synchronously.
- Chrome cannot filter the menu item by readyState → a non-pip-ready click rejects and is swallowed; **no fallback to another video**.

### C3. Force-now selector field (popup and options)

- "Force PiP this selector now": the button runs `chrome.scripting.executeScript({ args: [selector] })` (curried gesture); the injected function does `querySelector`, and if the matched element isn't a `<video>`, takes the **first descendant** `<video>`; then synchronous `requestPictureInPicture()`.
- No match, or element not pip-ready → a short error surfaced in the popup/options UI.
- A **"save as rule"** affordance beside the field creates an *enabled exact-host auto-rule pinned to that selector* (feeds §4's model and §10's editor).

### C4. Activation wiring — hard rule, applies to all of C

- In-page trusted click = genuine page gesture → direct call, no currying.
- Extension-gesture paths (context menu; popup/options buttons) **must** route through `chrome.scripting.executeScript` called **synchronously inside the live extension gesture**. **Never** `tabs.sendMessage`/`sendMessage` → content script → `requestPictureInPicture()` (fails `NotAllowedError`; messaging does not carry a popup click's activation to the page frame).
- Verify at implementation time that a popup-button click curries into `executeScript` on the active tab (currying is documented for action/command/context-menu; the popup is opened by an action click; with `<all_urls>` host permissions no `activeTab` is needed). Fallbacks if popup currying under-delivers: keep force-now in the options page, or bind it to a command/shortcut (§14).

## 10. Feature D — config UX

### Popup (per-site fast toggle)

- A switch managing the **exact-host rule for the current host only**: ON iff an enabled exact-host rule exists for it; toggling ON creates one; toggling OFF removes exact-host rules for that host. `urlPattern` rules for the same host are left alone. A link to Options covers everything else.
- **Never gated on page content** — an informational hint ("no video on this page") shows under the toggle when none is detected. The popup stays a pure config surface, always operable; on `chrome://` pages host lookup simply fails → toggle hidden, hint shown.
- Also hosts the force-now field (§C3) with its save-as-rule affordance.

### Options (rule editor)

- Inline row-editing table: one row per rule (host, urlPattern, optional pinned selector, enabled, delete). In-place cell edits with per-row save/cancel; add + delete rows; no dialogs.
- Per-field validation on save: `host` = plain exact hostname (lowercased, no scheme/port/wildcard); `urlPattern` = Chrome match-pattern syntax (e.g. `https://*.example.com/*`); malformed input blocks save with a per-field error.
- Also hosts the force-now field (§C3).

## 11. Manifest surface (declared in `src/manifest.ts`)

- `permissions`: `storage`, `scripting`, `contextMenus`.
- `host_permissions`: `<all_urls>` (required for `scripting.executeScript` into arbitrary tabs; supersedes any `activeTab` need for the programmatic paths).
- Content script: one entry carrying keep-alive + trigger engine — `matches: <all_urls>`, `run_at: document_start`, `all_frames: true`, `world: MAIN`, `js: ['dist/contentScripts/index.global.js']`.
- `web_accessible_resources`: the content-script stylesheet (`dist/contentScripts/style.css`) for the in-page mount.
- Action (popup) + options page.

## 12. Rebuild sequencing (milestones)

Each milestone builds and is manually verified on desktop Chrome before the next:

1. **Scaffold** the template; wire the manifest surface (§11); empty popup/options shells. Verify: unpacked build loads, `pnpm lint` + `pnpm typecheck` clean.
2. **keep-alive port** (§7). Verify v1.1 parity: PiP video keeps playing when its tab is hidden. (This milestone alone supersedes v1.1.)
3. **Ruleset plumbing**: sync storage composable (§4) + options editor (§10) + popup toggle skeleton. Verify: create/edit/delete rules persist across reloads; empty default is inert.
4. **Promotion** (§8): candidate registry + steering + media-session handler lifecycle honoring guards. Verify §13 auto rows.
5. **Manual surface** (§9): overlay (C1), context menu (C2), force-now + save-as-rule (C3). Fire the §14 popup-currying verification. Verify §13 manual rows.
6. **Polish**: a11y, SPA re-attach, error surfacing; full §13 pass; `lint` + `typecheck` clean.

## 13. Verification checklist (manual, Chrome desktop)

Auto rows (site opted into the ruleset first):
- [ ] Enabled exact-host rule → tab-switch away promotes the playing video; switching back does not exit.
- [ ] `targetSelector` pins the pinned video when several play; pinned-target miss (selector matches nothing) → nothing promoted.
- [ ] `disablePictureInPicture` video present → skipped, no error; other eligible videos still promotable.
- [ ] Video already in PiP → no second promotion attempt (guard 1).
- [ ] Empty ruleset → nothing ever auto-promotes (guard 3).
- [ ] Rule edited while a tab is loaded → handler set reflects it without a reload (`storage.onChanged`).
- [ ] iframe-only video → not auto-promoted; hover overlay still works on it.

Manual rows:
- [ ] Overlay appears on pip-ready videos (incl. paused), keyboard-visible, ≥64×36 only, top-right, does not block site controls, hidden while PiP active.
- [ ] Overlay click enters PiP synchronously; rejection swallowed.
- [ ] Context menu on a video → PiP; on a non-pip-ready video → no-op.
- [ ] Force-now with a `<video>` selector and with a non-video container (first descendant) → PiP; invalid/no-match → short error in UI.
- [ ] Save-as-rule → enabled exact-host pinned rule appears in Options.

Config rows:
- [ ] Popup ON creates exact-host rule; OFF removes only exact-host rules for that host, leaves `urlPattern` rules; hint shown when no video on the page; on `chrome://` toggle hidden + hint shown.
- [ ] Options: inline editing, add/delete, validation blocks malformed host/urlPattern with per-field errors.

keep-alive & activation:
- [ ] PiP video keeps playing while the tab is hidden (v1.1 parity).
- [ ] No path calls `requestPictureInPicture()` off a `sendMessage` from popup/options (grep the codebase).

## 14. Known risks / resolve-at-implementation

- **Popup-to-`executeScript` currying**: currying is documented for action/command/context-menu; a popup-button click is the same gesture tick (with `<all_urls>` host permissions) and is expected to curry into `executeScript`, but it must be verified live in milestone 5. Locked fallbacks: keep force-now in Options only, or bind a command/shortcut.
- **Handler clobbering**: registering the media-session handler replaces the site's own — accepted, opt-in-only; no workaround.
- **Engine thresholds**: browser-initiated promotion is gated by Chrome-managed Media-Engagement + per-site "Allow" approval; the extension cannot detect or override either, so an undershooting site simply never auto-promotes (silent no-op by design).

## 15. Flagged future additions (explicitly not v1)

Global master switch; "test against current tab" in Options; Firefox/Safari manual-only port (FF 153+, Safari have the manual API); overlay per-site suppression; overlay exit affordance; `play`/`load` rule timing; condition sets (`muted`, `playing`, `video-count`).

## 16. Implementation addendum (post-milestone-4)

Empirically verified on Chrome 151 while rebuilding; supersedes ambiguity in §1/§11 where they conflict.

### 16a. MAIN-world content scripts have no extension APIs

A `world: MAIN` content script runs in the page realm: `chrome.runtime`/`browser` are `undefined`, and `webextension-polyfill` **throws at module load** ("This script should only be loaded in a browser extension."), killing the entire MAIN bundle before any listener registers. This silently broke even keep-alive (v1.1 parity) in the first rebuild. Fix, now in place:

- **ISOLATED relay world**: a second content-script entry (`src/contentScripts/relayHost.ts`, bundle `relay.global.js`, world ISOLATED) owns all extension-API access. Simple request/reply over a JSON-string `CustomEvent` on the shared `document` (`src/logic/relay.ts`, `createRelay(side)`, event `pip-keepalive:relay`), document-scoped so each frame talks only to its own host. Served kinds: `get` (storage.sync), `set`, `getUrl`, `runtimeMessage` (promoted from `browser.runtime.onMessage`, preserving the async popup `video-count` round-trip), `storageChanged` (broadcast of `browser.storage.onChanged`). MAIN side: singleton `relayClient` (`src/contentScripts/relayClient.ts`) + `useRelayRules` for read-only rules + `storageChanged` live updates (`src/contentScripts/useRelayRules.ts`).
- Rules for new content code: MAIN bundles must never import the polyfill or touch `chrome.*`; anything extension-facing belongs in a served kind and is reached via `relayClient.sendRequest`.
- Verified directions: page→relay `getUrl` resolves `chrome-extension://<id>/dist/contentScripts/style.css`; popup→content full product path works — `tabs.query` + `tabs.sendMessage(tab.id, {type:'video-count'})` returns `{count:1}` (relay round-trips through `runtimeMessage`); keep-alive pass-through intact.

### 16b. Dev-mode CSP kills the MV3 service worker. e2e runs against the prod build

The template's dev-mode CSP (`script-src 'self' http://localhost:3303`) silently prevents the background service worker from starting (content scripts / popup / options still work). Empirically isolated: stripping the localhost source revives the SW in ~2s; prod manifest starts it in ~6s. Consequence: everything that needs the SW (context menus later, `tabs.sendMessage` should still flow via content script note) is unreliable under `npm run dev` + `pnpm start:chromium`. Playwright e2e therefore targets the **production** artifact: `webServer: pnpm build && node scripts/ready-server.mjs` (localhost:3303 ready http). The dev-CSP/SW wart remains for live `start:chromium` sessions; flagged as future fix (strip localhost when HMR not needed).

### 16c. Verification status (end of milestones 1–5)

`pnpm lint` / `typecheck` (tsc --noEmit; note `.vue` SFCs are NOT typechecked by it — proven via lint+build+e2e) / `test` (24 vitest: matching, steering) / `build` (content ~63kB, relay 11kB, background ~10kB) all green; `pnpm exec playwright test` → 5 passed (popup, options, relay round-trip + keep-alive, hover overlay, options force-now) against the built extension in headless Chromium. Extension pages live at `chrome-extension://<id>/dist/{popup,options}/index.html`; prod shadow root is OPEN so the e2e (same world) can read the overlay.

### 16d. Milestone-5 notes (manual trigger surface)

- **C2 context menu**: background registers `contexts:['video']` ("Picture in Picture") on install; onClicked → synchronous `scripting.executeScript` (curried gesture) with `func: requestPipBySrc` matching by `srcUrl`/`currentSrc`, strict no-fallback. Registration verified in the SW (extension loads clean); the real right-click→PiP flow is a manual check (§13).
- **C3 force-now**: `requestPipForSelector` (selector → element or first descendant `<video>` → `requestPictureInPicture()`; returns `{ok,error}` surfaced in the UI, incl. "save as rule"). Lives in **both** popup and options via `ForceNowField.vue`. Currying **verified live** in e2e: the options-page click injects into the probe tab and PiP is refused with NotSupportedError (headless), never NotAllowedError → the gesture carries. Verified behavior: an extension page whose own active tab is not http(s) must NOT target itself — `resolveTarget()` accepts only http(s) tabs, then the background active-tab tracker (`tabs.onActivated`/`onUpdated`, http(s)-only), then the last http(s) tab in the window.
- **C1 hover overlay**: `usePipReadyOverlay()` in the MAIN world — MutationObserver registry + rAF rect-sync + pointermove/focus reveal, pip-ready = `pictureInPictureEnabled && readyState ≥ HAVE_METADATA && !disablePictureInPicture && not in PiP && has video track`. e2e proves reveal/hide geometry + a trusted `mouse.click` at the button is swallowed (no page error). Note: `video.videoTracks` is `undefined` for MediaStream-sourced video in headless — the e2e stubs it after `srcObject`; a real site video exposes it. Keyboard-focus reveal remains a manual check (§13).