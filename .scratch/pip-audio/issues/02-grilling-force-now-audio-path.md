# Force-now audio path & the shared cover-wrap module

Type: grilling
Status: resolved
Blocked by: 01

## Question

How does force-now (and later the overlay / auto steer) acquire the wrap capability?

1. **Module shape**: a self-contained `wrap(element)` in the `manualActions` family
   (serialized into target pages via executeScript, no imports/closure/extension APIs) vs
   an import in the MAIN-world content bundle. The wrap sub-system likely lives in the
   page: wrapper DOM, listeners, stream plumbing.
2. **Selector resolution**: `<audio>` elements become legal force-now targets — exact
   selector strings like `audio`, `audio#player`, `audio.lg`; default tag resolution stays
   `video`. How does the selector resolver distinguish an `<audio>` match from a `<video>`
   match without guessing?
3. **Wrapper lifecycle owner**: who holds the wrapper reference per audio source, so a
   second wrap of the same source reuses or tears it down; and how a wrap dies when the
   source leaves the DOM.
4. **Error surfacing**: wrap failures (no `captureStream`, no audio track, PiP rejection)
   mapped to ForceNowField's message vocabulary.
5. **Overlay hook**: whether the CH1 hover-overlay may call the same wrap for audio-only
   `<video>`s (video-only today).

Deliverable: the module contract and ownership decision the implementer will build to.

## Answer

All five questions settled "all as recommended" in the round of 2026-08-29. The contract:

1. **Module shape — engine single-homes in the MAIN bundle.** The wrap engine lives in
   `src/contentScripts/cover.ts` (MAIN world, document_start, `<all_urls>` — confirmed in
   manifest.json), exposed to injected code through one page-global seam
   `window.__pipKeepAlive.wrap(element)`. Force-now (`requestPipForSelector`) stays a thin
   self-contained orchestrator — it now resolves the media element, then calls the seam for
   audio sources (or a video that rejects with InvalidStateError-no-track) and requests PiP
   on the returned wrapper inside the same executeScript gesture. Overlay and future
   auto-steer import `cover.ts` directly. Rationale: the sizeable engine (wrapper DOM,
   canvas stream, observers, teardown, later the sync relay from 03) must not be triplicated
   into three serialized strings, and state needs one owner. A page-global is acceptable:
   `executeScript` already runs `world: 'MAIN'` (ForceNowField.vue:109), sharing the page
   global with `index.global.js`, so the seam is reachable; absence (impossible on valid
   http(s) targets) maps to `WRAP_UNAVAILABLE`, never a hard failure.
2. **Selector resolution — generic media, branch on type.** Resolve `media = element
   instanceof HTMLMediaElement ? element : element?.querySelector?.('video, audio')`,
   DOM-order-first for mixed containers. `HTMLAudioElement` → wrap directly
   (request not callable on `<audio>`); `HTMLVideoElement` → try-then-wrap. Default selector
   stays exactly `video` — no surprise audio grabs; audio players are reached by an explicit
   `audio`-containing selector. Never measure `videoTracks` up front.
3. **Lifecycle — engine-owned WeakMap.** `WeakMap<HTMLElement, HTMLWrapper>` keyed by source
   element, each entry holding wrapper video + cover canvas + redraw timer + observers +
   cleanup. Re-wrap of a live source is idempotent: reuse the existing wrapper and re-request
   PiP, never a second wrapper. Death: the engine's subtree MutationObserver sees the source
   leave the DOM → teardown (closing PiP if live); `leavepictureinpicture` on the wrapper →
   teardown. The source element is **cached** from wrap moment to PiP exit so removal cannot
   freeze the window (research 01 §4).
4. **Errors — additive vocabulary, same contract.** New: `WRAP_UNAVAILABLE` → 'The audio
   wrapper is unavailable on this page'; `NO_CAPTURE_SUPPORT` → 'This audio source cannot be
   captured' (`source.captureStream` absent); `NO_AUDIO_TRACK` → 'This source is not
   producing audio yet' (source not playing). Wrapper `requestPictureInPicture()` rejections
   reuse the existing names via `describeError` (`NotAllowedError`, `NotSupportedError`,
   `InvalidStateError`). The injected orchestrator keeps returning `{ ok, error }` — neither
   UI reworks.
5. **Overlay hook — yes, try-then-wrap via the engine.** CH1 hover click (a real gesture)
   on an audio-only `<video>` may try `requestPictureInPicture()` then, on
   InvalidStateError-no-track, `wrap(video)` and PiP the wrapper. Bare `<audio>` players
   stay out (no hover box — charted out of scope).

Settlement note: this resolution unblocks 04 (auto-promotion) and 05 (e2e probes), which
list 02 as a blocker; the next open frontier ticket by number is 03.

Unresolved for 03: wrapper play/pause sync relay, paused-source wrap behavior, tab-throttle
audio ownership, mid-PiP source destruction ordering, buffering legs.