# PiP Trigger — Wayfinding Map

## Destination

A locked design decision plus a handoff spec for how the PiP-KeepAlive extension gets videos **into** Picture-in-Picture: the user-facing trigger surface (per-domain auto-rules + manual click/selector paths), the rule/config model underneath, and the extension rebuilt on the antfu-collective/vitesse-webext stack (Vue 3 LTS, `<script setup>` + TypeScript). When the map resolves, nothing is left to decide before implementation; the route hands off to an implementer holding the spec.

## Notes

- Domain: web extension, Manifest V3, Web API Picture-in-Picture. **Target engine: Chrome only (v1)** — the auto-rules spine relies on Chrome's browser-initiated auto-PiP (media-session `enterpictureinpicture`), which Firefox and Safari lack; they get no auto path. Firefox desktop 153+ and Safari have the manual API, so both are a future manual-only port, not part of v1.
- Stack (user-fixed): https://github.com/antfu-collective/vitesse-webext — Vite-powered MV3 template (NOT WXT): `src/contentScript`, `src/background`, `src/manifest.ts`, `vite.config.content.mts`/`vite.config.background.mts`, webext-bridge, VueUse storage, UnoCSS, pnpm, `@antfu/eslint-config`.
- Standing preferences (charted, not ticket steps):
  - **Good neighbor**: auto-PiP is opt-in per site; never fight `disablePictureInPicture`.
  - **Keep it basic**: implementation should stay simple.
  - **Trigger surface**: auto-rules are the spine; manual (click + selector string) rides with it.
  - **Auto timing**: per-rule choice (charting Q4). Default tab-switch intent stands, but the mechanism is now known to be Chrome's browser-initiated auto-PiP, **not** the never-shipped `autopictureinpicture` — final timing set in ticket 04.
  - **Target precedence**: rule selector > currently-playing video > first `<video>` in DOM.
  - **Config surface**: popup fast per-site toggle + options page full rule editor; host match, optional URL pattern, default exact-host.
- Skills every session should consult: "grilling" + "domain-modeling" for each HITL ticket; manual-UX ticket may raise fidelity with "prototype"; research tickets resolve via subagents that load the "research" skill.
- Tracker: local markdown. Research findings attach to tickets as `## Answer` (this repo has no git branches).

## Decisions so far

- [PiP API constraints & the auto mechanism](issues/01-research-pip-api.md): `requestPictureInPicture()` needs a transient user gesture in Chrome & Safari — no playing-video carve-out. `autopictureinpicture` **never shipped** (removed from spec); the real zero-activation auto path is Chrome's browser-initiated auto-PiP (media-session `enterpictureinpicture`, Chrome 120/134/142), needing Media-Engagement threshold + per-site approval, unmuted+playing. `disablePictureInPicture` blocks and rejects `InvalidStateError`. Firefox desktop now has the API (FF 153+).
- [vitesse-webext & the rebuild surface](issues/02-research-vitesse-webext.md): template is Vite (not WXT); `world: "MAIN"` supported per content_scripts entry in `src/manifest.ts`; Vue-in-page via shadow-DOM-mount; storage composable hard-codes `browser.storage.local` (sync needs a tweak); webext-bridge for messaging; `contextMenus` addable in background; pnpm@9.7.1, Vue ^3.4.38, TS ^5.5.4, `<script setup>`, single-quotes/no-semi.
- [Existing PiP extension UX patterns](issues/03-research-extension-ux.md): Google's official ext = toolbar+Alt+P on largest playing video, no overlay. Durable hover-button pattern is a body-appended fixed button synced to the video rect via rAF (never injected into the player), keyboard-visible, MutationObserver teardown for SPAs; auto-PiP needs per-site approval and is opt-in everywhere.
- [Manual trigger surface](issues/05-grilling-manual-trigger-surface.md): hover-overlay enter-only button on `pip-ready` videos (new term: paused videos included; hover/focus reveal, top-right rAF-synced fixed button in a pointer-events-isolated layer, ≥64×36px, hides while PiP active), per-video context-menu item via executeScript+curried gesture, force-now selector field in popup+options with "save as rule" → exact-host pinned auto-rule; overlay always shows on pip-ready (no per-site suppression in v1). Activation wiring: in-page trusted click calls directly; extension-gesture paths route through `scripting.executeScript` (curried frame-level activation) — never `sendMessage`.
- [Auto-rule model](issues/04-grilling-auto-rule-model.md): rules carry **no timing dimension** — each `{ id, host, urlPattern?, enabled, targetSelector? }` is a per-site on/off for tab-switch auto-PiP via Chrome's browser-initiated promotion (media-session `enterpictureinpicture`); no condition set in v1. A matching enabled rule registers the handler and **steers** an eligible candidate at fire time (eligibility = playing, not already PiP, no `disablePictureInPicture`, has track; precedence targetSelector > most-recent-play > first `<video>`; pinned miss = no-op). Candidate registry kept live (MutationObserver + storage.onChanged); steering is topmost-frame-only; most-specific-wins conflict precedence; four good-neighbor hard guards. Graduated the auto-timing-mechanism and dynamic/SPA fog items.

- [Config storage & UX](issues/06-grilling-config-storage-ux.md): single `storage.sync` key `rules` (typed composable adapted to sync; empty default = inert); numeric auto-increment rule ids (keeps 04's lowest-id tie-break ordered); popup toggle manages the exact-host rule for the current host only, never video-gated (hint instead), options link for the rest; options = inline row-editing table (host exact-lowercase, urlPattern Chrome-match-pattern, optional pinned selector, enabled, delete), no dialogs, per-field validation; no "test against current tab" and no global master switch in v1; keep-alive folds in as a mechanical layout-behavior-preserving port under one update path replacing the v1.1 entry. Added glossary term `ruleset`.

## Handoff spec delivered

2026-08-28 — [handoff-spec.md](handoff-spec.md) written from this map + tickets; it is the implementer's plan artifact (map + tickets remain the source of truth). Frontier empty, no further decisions required.

## Not yet specified

None — every decision on the route to the handoff spec is resolved. (Charting-completion rulings: **Chrome-only v1** with Firefox/Safari deferred as a manual-only port; **one handoff spec** covering keep-alive + trigger. Both recorded in Notes above.)

## Out of scope

- Any backend / cloud sync beyond browser `storage.sync`.
- Re-architecting the existing keep-alive `visibilitychange` logic (rebuilt onto the new stack as-is / mechanically ported).
- Firefox & Safari for v1 (their auto path is impossible; Chrome-only target, future manual-only port — see Notes).