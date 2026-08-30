# PiP for Audio Sources — Locked Handoff Spec

Status: locked (2026-08-29). Authoritative for the `pip-audio` implementation session.
Provenance: `.scratch/pip-audio/map.md` + tickets 01–05; every grilling question settled by the
user ("all as recommended"). This spec supersedes the tickets for build-time detail; the tickets
keep the reasoning.

## §0 Purpose

Make PiP-KeepAlive put **audio-only players** into Picture-in-Picture by giving the media a
mocked video track: a canvas (**cover frame**) capture-streamed and merged with the player's real
audio, played by a hidden **cover wrapper** `<video>` whose PiP play/pause stays in sync with the
original **audio source**. Ships manual-first (force-now), then per-site auto-promotion under the
same good-neighbor rules. Domain vocabulary lives in `CONTEXT.md` (already updated: eligibility,
candidate registry, heuristic precedence now read "video and audio source" / "media").

Good-neighbor stands throughout: auto-behavior opt-in per site, never fight
`disablePictureInPicture`, the auto path never consumes a user gesture.

## §1 Codebase constraints (already verifiable in repo)

- World layout (manifest.json): `dist/contentScripts/index.global.js` runs **MAIN** at
  `document_start`, `<all_urls>`, `all_frames`. `relay.global.js` runs **ISOLATED** —
  the only place extension APIs reach the page; the ruleset is relayed ISOLATED→MAIN
  (`useRelayRules` / `relayClient`, established pattern — reuse, don't reinvent).
- `src/logic/manualActions.ts` functions are **serialized into target pages** via
  `scripting.executeScript` with `world: 'MAIN'` (ForceNowField.vue:109) and MUST stay
  self-contained: no imports, no module closures, no extension APIs. They share the page global
  object with the MAIN content bundle — that is the seam the engine uses.
- Gates (must stay green): `pnpm lint`, `pnpm typecheck`, `pnpm test` (40 unit),
  `pnpm build`, `pnpm exec playwright test` (7 e2e) — webServer rebuilds `extension/`.
- Existing surface inventory the implementer touches:
  - `src/contentScripts/keepAlive.ts` — suppress `visibilitychange` while
    `document.pictureInPictureElement` truthy. **Unchanged** (§§ 03-04). 
  - `src/contentScripts/pipReadyOverlay.ts` — C1 hover overlay, video-only today.
  - `src/contentScripts/promotion.ts` — feature B auto-steer (registry, eligibility, steering).
  - `src/contentScripts/views/App.vue`, `index.ts` — overlay mount.
  - `src/logic/steering.ts` — precedence (pinned → most-recently-played → first in DOM).
  - `src/logic/matching.ts` — ruleset (unchanged; audio changes nothing here).
  - `src/components/ForceNowField.vue` — C3 force-now field (popup + options).
  - `e2e/manual.spec.ts` (`:66` hover, `:136` force-now), `e2e/basic.spec.ts` (promotion).

## §2 The cover engine — `src/contentScripts/cover.ts` (new, MAIN bundle)

Single owner of wrap / sync / teardown. New module in the content bundle; imported directly by
`pipReadyOverlay.ts` and `promotion.ts`; reachable from serialized code via one page-global.

- **Page-global seam**: module installs `window.__pipKeepAlive.wrap` (idempotent — a symbol-keyed
  init guard) at load for the injected force-now orchestrator. Namespace
  `window.__pipKeepAlive`; absent on a page ⇒ the orchestrator returns `WRAP_UNAVAILABLE`
  (impossible on valid http(s) targets: the bundle injects `<all_urls>` from `document_start`).
- **Construction** (`wrap(source: HTMLMediaElement)`):
  1. Reuse: `WeakMap<HTMLMediaElement, CoverSession>` keyed by source; a live entry is returned
     as-is and the PiP request re-fired on the existing wrapper (idempotent re-wrap).
  2. Wrapper: a **detached** `<video>` (canonical Chrome MediaStream-PiP pattern), `width=320,
     height=180` (16:9), `playsinline`, NOT `display:none` / 0×0 — Chrome enforces a
     minimum-visible-size gate. If headless probes show the gate rejecting a detached element,
     fall back to attaching it `position:fixed; left:-9999px; opacity:0; pointer-events:none`
     and `aria-hidden`. Pick whichever the probe (§7) proves; the acceptance bar is "enters PiP".
  3. Cover frame: a 320×180 `<canvas>` drawing an **animated placeholder** (a simple moving
     fill/gradient is enough v1), redrawn by a **`setInterval` timer ~150–200ms** (real-time
     capture needs fresh frames; `requestAnimationFrame` pauses in hidden tabs). Drive
     `canvas.captureStream()` video track.
  4. Merge: `new MediaStream([...canvasTrack, ...source.captureStream().getAudioTracks()])`.
     Get the audio track **only after the source is playing**. Set `wrapper.srcObject`.
  5. **Both wrapper and source stay unmuted** — Chromium stops producing captured audio when the
     output element is muted (bugs 40717757/40724189). Do not mute either.
  6. Play state: **mirror at wrap time** (03 Q1). If the source is paused, the wrapper stays
     paused (static cover); no forced `source.play()`. If playing, `wrapper.play()` inside the
     calling gesture/activation.
- **Sync relay** (03 contract): listen `play`/`pause` on source and wrapper. Apply opposite to
  the mirror only when (1) `source.paused !== wrapper.paused` (kills echo loops) AND (2) an
  `applying` flag is clear (drowns same-call storms); set `applying`, apply, clear on a
  0-timeout. Teardown unlinks both listeners first.
- **Session accounting** (03 Q4): a strong **session registry**
  `new Set<HTMLMediaElement>()` holds sources whose wrapper is in PiP (a WeakMap alone cannot
  pin the source once nothing else references it — removal mid-PiP would GC it and freeze/crash
  the window). The registry ref is dropped only in teardown.
- **Teardown** (single path, run on `leavepictureinpicture` where `event.target === wrapper`, or
  when a source leaves the DOM while NOT in PiP), in order: unlink relay listeners → if the
  source is no longer connected to the DOM, pause it → stop the redraw timer → revoke tracks →
  drop the session-registry ref → detach/collect the wrapper. DOM removal while PiP is live
  unlinks observers only and leaves the session running until the user closes PiP.
- **Error returns**: `{ wrapper }` on success, or `{ error: 'NO_CAPTURE_SUPPORT' }`
  (`source.captureStream` missing), `{ error: 'NO_AUDIO_TRACK' }` (no audio track — source not
  playing). `WRAP_UNAVAILABLE` is an orchestrator-level error, not a wrap-level one.

## §3 try-then-wrap discrimination (research 01 §5, applied everywhere)

Rejection → action:
- `InvalidStateError` with `readyState < HAVE_METADATA` → defer / surface "not pip-ready" (no wrap).
- `InvalidStateError` with `readyState >= HAVE_METADATA` (no video track) → **wrap**.
- `<audio>` element → wrap directly (`requestPictureInPicture` not callable on it).
- `NotAllowedError` → "needs a user gesture" (single-shot; no retry loop).
- `NotSupportedError` / `SecurityError` → unsupported, surface, never wrap.
Never probe `videoTracks` to decide.

## §4 Surface integrations

### C3 force-now (`src/logic/manualActions.ts` + `ForceNowField.vue`)
`requestPipForSelector` resolves **media** (`element instanceof HTMLMediaElement ? element :
element?.querySelector?.('video, audio')`, DOM-order-first), then:
- `<video>`: existing guards, then `requestPictureInPicture()`; on
  InvalidStateError-with-metadata → `window.__pipKeepAlive?.wrap(video)` + wrapper PiP (same
  injected call, back-to-back — the curried executeScript gesture covers both).
- `<audio>`: `window.__pipKeepAlive?.wrap(audio)` + wrapper PiP.
- Missing seam ⇒ `{ ok:false, error:'WRAP_UNAVAILABLE' }`.
`describeError` gains: `WRAP_UNAVAILABLE` → 'The audio wrapper is unavailable on this page',
`NO_CAPTURE_SUPPORT` → 'This audio source cannot be captured',
`NO_AUDIO_TRACK` → 'This source is not producing audio yet'. Existing names unchanged. Selector
default stays `video`; audio reached only by explicit selector.

### C1 hover overlay (`src/contentScripts/pipReadyOverlay.ts`)
`enterPip(video)` (a real click gesture, MAIN world): keep `requestPictureInPicture()` first; on
InvalidStateError-with-metadata → import `cover.wrap(video)` and request wrapper PiP in the same
handler. Bare `<audio>` stays out (no hover box — out of scope).

### Feature B auto-steer (`src/contentScripts/promotion.ts` + `src/logic/steering.ts`)
- Registry: `collectVideos` → `collectMedia` collecting `'video, audio'`; registry + `tracked` +
  `playRank` widened to `HTMLMediaElement` (DOM-generic logic unchanged).
- Eligibility per type: video keeps `!paused && !== pictureInPictureElement &&
  !disablePictureInPicture`; audio = `!paused`.
- `resolvePinned`: `HTMLAudioElement` → audio; `HTMLVideoElement` → video; container → first
  `video, audio` descendant. `SteeringInput`/`pickSteerTarget` type params widen to
  `HTMLMediaElement`.
- `steer()`: chosen audio → import `cover.wrap()` + `wrapper.requestPictureInPicture()`
  **synchronously back-to-back inside the handler** (04 Q3); chosen video → existing request
  with InvalidStateError-with-metadata → wrap. No new activation path: the handler's
  browser-granted activation (which already powers the video path) covers the wrapped request;
  no user gesture exists or is consumed. If a headless probe (§7) shows an awaited `InvalidStateError`
  burning the window, fallback: re-request the wrapper immediately after wrapping.
- Ruleset, matching, `updateHandler`, opt-in lifecycle: **unchanged**. Audio enters promotion
  only via a pinned audio `targetSelector` or cross-type precedence under a host-only rule.

### keep-alive, relay, popup count
No changes. `keepAlive.ts` already covers wrapper PiP generically.

## §5 Out of scope (do not build)

Real album-art extraction (placeholders only); context-menu entry for audio; seek/scrub handling
(PiP-over-live hides the seek bar anyway); hover overlay on bare `<audio>` players; a cap on
concurrent wrapped sessions; cross-page invitations; any FF/Safari behavior (Chrome-first).

## §6 Build order suggestion

1. `cover.ts` engine + page-global seam; unit-test pure parts (error mapping, media resolution).
2. C3 force-now path + `describeError` cases.
3. C1 overlay try-then-wrap.
4. Feature B media registry/steering + steer routing.
5. e2e probes (§7); close out every probe, then full gates.

## §7 E2E acceptance probes (from ticket 05 — blocked until now, resolves it)

Add `e2e/audio.spec.ts` (fixture pattern from `e2e/manual.spec.ts`; headless Chrome; canvas
`captureStream` + `<audio>` srcObject fixtures — reuse `stubPipReadyVideo`-style helpers, build
an `<audio>` twin feeding a real captured track):

1. **Wrap construction**: force-now (`audio#player`) produces a wrapper whose `srcObject` holds
   a canvas video track + the source's audio track; wrapper is off-DOM/off-viewport, real
   16:9 size, unmuted.
2. **Rejection discrimination**: a genuinely-trackless `<video>` wraps on InvalidStateError,
   while a `NotSupportedError`-class rejection is surfaced **without** wrapping (force-now text
   shows the unsupported message, no wrapper element in DOM).
3. **No premature wrap**: a `<video>` with a real (canvas) track that `requestPictureInPicture`
   accepts is NOT wrapped — PiP targets the element itself.
4. **Sync relay bidirectional**: drive `wrapper.play()`/`wrapper.pause()` from page evaluate and
   assert the source follows, and vice-versa, with no runaway loop (bounded event counts).
5. **Paused-source stays paused**: wrap a paused source; wrapper `paused === true`; the PiP
   window state is paused; play mirror resumes both.
6. **Auto-promotion with wrap (the activation window)**: media-session `enterpictureinpicture`
   fired at tab-switch on a page with a playing `<audio>` + enabled host rule promotes into a
   wrapper — proving Chrome's handler grant covers the wrapped request headless. If this fails
   with NotAllowedError, apply the §4 fallback and re-run.
7. **Teardown**: `leavepictureinpicture` (via `document.exitPictureInPicture()`) drops the
   session-registry ref, stops the redraw timer, and unlinks listeners; removing the source from
   the DOM mid-PiP does not tear down the session.
8. **Keep-alive inheritance**: while a wrapper is in PiP the source tab's throttling is
   suppressed exactly as for videos (visibility/timer behavior unchanged).

Acceptance = all probes green. Then the full gate suite must stay green.

## §8 Acceptance checklist (implementation done when…)

- [ ] `cover.ts` engine + seam exist, self-contained consumers work (no extension APIs).
- [ ] No `display:none`/0×0 wrapper ever (research §1 gate); size/off-DOM variant chosen by probe.
- [ ] No `videoTracks` measuring anywhere (eligibility/pip-ready/wrap paths).
- [ ] Wrapper and source never muted during capture.
- [ ] Redraw loop is timer-driven (~150–200ms), not rAF.
- [ ] C3/C1/B all wrap-or-surface per §4; errors use the §4 vocabulary.
- [ ] Good-neighbor untouched: ruleset same key; opt-in lifecycle unchanged; auto path consumes nothing.
- [ ] All 8 probes correct in set (`--grep` group) and the full suites green.