# PiP for Audio Sources — Wayfinding Map

Status: complete (2026-08-29) — handoff spec ([handoff-spec.md](handoff-spec.md)) implemented,
probed, and gated. ticket 05's acceptance (§7 probes) proven green headless; full gate suite
(lint / typecheck / 40 unit / build / 15 + 1-skip playwright) green. Map closes.

## Destination

PiP-KeepAlive puts audio-only players into Picture-in-Picture by giving the media a mocked
video track: a canvas (**cover frame**) capture-streamed and merged with the player's real
audio, played by a hidden **cover wrapper** `<video>` whose PiP play/pause stays in sync
with the original **audio source**. Ships manual-first (force-now), then per-site
auto-promotion; good-neighbor stands throughout. Reached when every ticket below is
resolved, a locked handoff spec exists for the implementation, and the implementation is
implemented, probed, and gated green.

## Notes

- Domain: same repo as pip-trigger/hardening — Chrome MV3 extension, local-markdown tracker
  (this dir). Main/isolated worlds; `src/logic/manualActions.ts` functions are executed into
  target pages and MUST be self-contained (no imports, closures, or extension APIs). Keep it
  basic. Chrome-first.
- **The implementation must follow [handoff-spec.md](handoff-spec.md)** (locked) — built order,
  module contract, error vocabulary, §7 acceptance probes, §8 checklist. It supersedes the
  tickets for build-time detail; tickets keep the reasoning.
- Founding decisions (confirmed before any ticket): detection = **try-then-wrap** (real
  `requestPictureInPicture()` first; its `InvalidStateError` "no video track" triggers wrap;
  `<audio>` elements wrap directly — never measure `videoTracks` up front, Chrome stays the
  authority). Surfaces ordered force-now → auto-promotion. Artwork = animated placeholder v1.
  Never wrap a `<video>` carrying `disablePictureInPicture`. Sync = bidirectional play/pause
  with a pause-matched guard, teardown on source-DOM-removal or PiP exit.
- Skills every session should consult: grilling + domain-modeling for HITL tickets; the
  research skill behind research tickets.

## Decisions so far

- [01 Cover-wrapper rendering requirements for Chrome PiP](issues/01-research-cover-wrapper-rendering.md): detached wrapper at real 320×180, off-viewport hidden (not display:none — Chrome's minimum-visible-size gate); cover-frame redraw via timer (~5–15fps, rAF pauses in hidden tabs); ⚠️ wrapper must stay **unmuted** and source un-muted (Chromium stops captured audio when output is muted); cache source until leavepictureinpicture; rejection discrimination recipe for try-then-wrap.
- [02 Force-now audio path & the shared cover-wrap module](issues/02-grilling-force-now-audio-path.md): wrap engine single-homes in `src/contentScripts/cover.ts` (MAIN bundle), exposed via one page-global seam `window.__pipKeepAlive.wrap`; force-now orchestrator stays a thin self-contained string; generic media selector resolution (`HTMLMediaElement` else first `video, audio` descendant), default stays `video`, branch on type (audio→wrap, video→try-then-wrap); engine-owned WeakMap lifecycle with idempotent re-wrap and teardown on source-DOM-removal or wrapper-PiP-exit (source cached for the session); additive error vocabulary (`WRAP_UNAVAILABLE`, `NO_CAPTURE_SUPPORT`, `NO_AUDIO_TRACK`) on the unchanged `{ ok, error }` contract; CH1 hover click may try-then-wrap audio-only `<video>`s.
- [03 Playback sync edge cases & teardown for the wrapper](issues/03-grilling-playback-sync-edge-cases.md): wrap-and-stay-paused (mirror source at wrap; no forced start; PiP play resumes both via relay; autoplay blessing fallback flagged for 05); no seek handling (PiP-on-live hides the seek bar); keepAlive guard is already generic (`document.pictureInPictureElement`) and covers wrapper PiP unchanged; keep-PiP-open on source destruction with a strong session registry (WeakMap alone can't pin the source) and engine-observed `leavepictureinpicture` teardown order (stop source → stop redraw timer → revoke streams → drop registry ref → detach wrapper); no buffering leg (wrapper is a stream, `waiting` can't fire, silence returns on resume, first-frame black self-heals via timer redraw). Relay contract: mirror on `play`/`pause` only when paused-states differ AND `applying` flag clear; unlink listeners before teardown.
- [04 Audio sources in auto-promotion](issues/04-grilling-audio-sources-in-auto-promotion.md): candidate registry widens to media — collect `'video, audio'` into `HTMLMediaElement[]`, per-type eligibility (audio = `!paused` only); `resolvePinned` + `steering.ts` types widen to `HTMLMediaElement` (audio → wrap, video → try-then-wrap); accepted cross-type precedence consequence under host-only rules (most-recently-started playing media wins); wrapped auto attempt is synchronous back-to-back inside one handler tick, riding the same browser-granted handler activation — no user gesture, no good-neighbor change (activation-window burned-by-rejection is 05's empirical question, fallback = re-request after wrapping); keep-alive unchanged (generic guard); opt-in unchanged (same ruleset + winning-rule lifecycle, audio only via pinned selector or cross-type precedence).

## Not yet specified

- Real album-art extraction (page `<meta>`, platform APIs) — only "earns" its way in after
  placeholders ship.
- Multiple wrapped players on one page (one wrapper per source, an active-wrapper cap?) —
  too early; the sync and auto tickets (03, 04) will shape it.
- Auto-path gesture accounting for a wrapped request inside `enterpictureinpicture` — the
  auto ticket (04) resolves it.

## Out of scope

- Hover overlay on bare `<audio>` players — the overlay is video-only today and audio players
  have no video box to hover; overlay work applies to audio-only `<video>`s only if cheap.
- Context-menu entry for audio sources — `contextMenus` fires on `video` elements only.
- Scrubbing and seek via the PiP window; track-list morphing; cross-page invitations.