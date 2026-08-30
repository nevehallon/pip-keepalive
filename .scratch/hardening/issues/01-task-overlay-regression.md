# Overlay regression

Type: task
Status: resolved
Assigned: agent (claimed + resolved 2026-08-29)
Blocked by:

## Question

Reproduce and root-cause the intermittent manual-overlay regression. User-felt (charted at map creation): the hover button "was visible at one point but now I don't see it and oftentimes it does not work"; it started after the dependency updates; tab reload is NOT a reliable fix; failure modes are mixed — (a) button never appears, (b) button appears but clicking does nothing, (c) PiP opens but the player misbehaves.

Deliver: a confirmed reproduction (headed Playwright probe on real video sites + the spec's overlay e2e), the root cause chain with evidence, and the candidate fix(es) a follow-on decision picks from. This is investigation work before a fix *decision* — do not ship a fix in this ticket; the answer records facts and options.

Hypotheses to rule in or out, with the mechanisms the audit already flagged:
- **Relay single-shot ordering** (G8): `relay.ts:70–76` — `sendRequest` posts a `pip-keepalive:relay` CustomEvent and resolves only on reply; if the MAIN-world script boots before the ISOLATED relay host registers `serve`, the event is dropped and the promise never settles → `index.ts:19` `getUrl` hang (no overlay) or `promotion.ts:137` `dataReady` hang (no handler). Intermittency fits boot-timing drift in the rebuilt bundles.
- **Single top-level throw kills the MAIN bundle** (G13): `promotion.ts:86` — `MutationObserver(...).observe(document.documentElement)` at document_start throws if `documentElement` is null; it is one IIFE bundle, so a throw aborts the overlay mount entirely (`index.ts:12–26`) while keep-alive survives → "install did nothing."
- **Built content-script CSS linkage**: the shadow root links `dist/contentScripts/style.css` (`src/contentScripts/index.ts:19`); a Vite 8 rename to `pip-keepalive.css` previously 404'd the stylesheet (fixed via `cssFileName: 'style'` in `vite.config.content.mts`) — verify the prod build truly emits and serves it, and that a missing sheet hides the button (it relies on `.pip-keepalive-btn-hidden` etc. living in that CSS).
- **Vue 3.5 mount / timing drift** after the recent upgrades.

Good-neighbor constraint: do not redesign the surface; the deliverable is diagnostic certainty plus minimal fix options, each with a blast-radius estimate.

Skills: load "investigate-first" / "diagnosing-bugs" for the loop; production artifact via `pnpm build` + `scripts/ready-server.mjs`, e2e via `pnpm exec playwright test` (retries 2 configured).

## Answer

Resolved 2026-08-29 (read-only investigation, production build). Fix options triaged into **Overlay regression fixes (07)**; this ticket's work is the diagnosis.

**Verdicts:**
- **H3 CSS linkage — RULED OUT.** Prod emits exactly `style.css`; 0 refs to `pip-keepalive.css`; `web_accessible_resources` exposes it correctly; `.pip-keepalive-btn-hidden` present.
- **H4 Vue mount/timing — CONFIRMED as a reproduced symptom (mount flash).** `.pip-keepalive-btn` has `transition:opacity .15s,visibility .15s` with *default* base state (visible); first mount with the hidden class fades visible→hidden over 150 ms. Probe: `t=145 opacity=.29 visible` → `t=252 hidden`. This is the intermittent e2e red (`e2e/manual.spec.ts:94`, ~1/6 single, **11/12 under `--repeat-each`**). A user sees a button flash on every overlay mount. Additionally: `index.ts:29/31` `void mountOverlay()` has no `.catch` and `promotion.ts:137` `void dataReady.then(...)` has no `.catch` — fire-and-forget with unhandled-rejection/hang risk.
- **H1 relay boot-order (G8) — mechanism CONFIRMED, Chrome-level race INDETERMINATE.** `relay.ts:70-76` `sendRequest` is single-shot with **zero** timeout/retry/replay (grep: 0 hits). Compiled manifest runs relay (ISOLATED, document_start, all_frames) before index (MAIN, document_start, all_frames), but ISOLATED-vs-MAIN order at the same `document_start` is implementation-timing, not contractual. Deterministic proof: loading the *built* `index.global.js` with no relay host (the inversion) → `#pip-keepalive mounted:false`, zero pageerrors, promises pending forever — exactly the silent-absence signature. Not inverted in sandbox (120 probe navs + 6 youtube navs + reloads all mounted), consistent with intermittent drift, not a flip.
- **H2 single top-level throw (G13) — mechanisms CONFIRMED, latent.** `promotion.ts:86` `observe(document.documentElement)` is the only top-level statement in the MAIN bundle that can throw at document_start (root element can be null — `document-element-inserted` semantics); it runs **before** the overlay mount (ESM order: keepAlive → promotion → index body), so a throw aborts the IIFE → keep-alive survives, overlay+promotion dead. Confirmed in the built bundle (observer at byte ~66262 precedes mount tail ~67704). Latent; not reproduced on this machine.

**Root-cause per failure mode:** (a) button never appears → G8 relay inversion (primary; silent absence, no reload fix) then G13 bundle-death (persistent case); (b) click no-op → `pipReadyOverlay.ts:162-169` swallows every `requestPictureInPicture()` rejection axiomatically, so no signal distinguishes unsupported/busy/already-PiP/blocked from broken; (c) player misbehaves → keep-alive `visibilitychange` suppression in all frames + auto-path interplay; not reproduced headless, needs a real gesture+audio session.

**Recommended fix package (triaged in 07):** Fix 1 relay resilience (timeout + boot handshake/retry, backward-compatible) — primary; Fix 2 lazy/guarded observer bootstrap in `promotion.ts:79-86` + `pipReadyOverlay.ts:84-91` — cheap insurance on the same boot window; Fix 3 give `.pip-keepalive-btn` a resting `opacity:0; visibility:hidden` base (pure CSS, kills the flash and the e2e flake); Fix 4 surfaced-rejection UX — **deferred** (beyond regression scope). G8 and G13 are now **implicated**, pulling their standalone hardening in from the map's Out of scope.

**Needs a human with real Chrome:** watch an intermittent (a) case — `#pip-keepalive` absent with zero pageerrors ⇒ G8; whole surface dead with an `observe`/null pageerror ⇒ G13. A temporary `console.error` in `getUrl`/`sendRequest` would capture a dropped request.