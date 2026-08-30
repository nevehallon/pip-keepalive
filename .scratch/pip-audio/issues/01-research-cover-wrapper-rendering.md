# Cover-wrapper rendering requirements for Chrome PiP

Type: research
Status: resolved
Blocked by:

## Answer

Resolved by subagent research (2026-08-29). Key findings:

1. **Rendering** — the spec algorithm (`requestPictureInPicture()`) gates ONLY on HAVE_METADATA, video-track presence, `disablePictureInPicture`, and transient activation; there is no spec step requiring DOM attachment or visibility (developer.chrome.com confirms detached `<video>` + MediaStream is the canonical pattern). But Chrome enforces a **minimum visible size** gate (`HTMLVideoElement::MeetsRequestEnterPictureInPictureSizeConstraint`, logs `PictureInPictureSizeConstraintResult`), so `display:none` or 0×0 fails. → Build the wrapper detached at a real size (320×180), hidden off-viewport (`position:fixed; left:-9999px; opacity:0; pointer-events:none`); **empirically confirm** the off-viewport/opacity state passes the size gate (checks visual size in DIPs).
2. **Throttle** — a never-redrawn canvas freezes captureStream (frozen PiP); `frameRate:0` captures only on `requestFrame()`; ~~rAF~~ **rAF pauses in hidden tabs**, so the cover-frame live loop must be a **timer (`setInterval`, ~5–15 fps, >100 ms interval)** — the keep-alive premise holds.
3. **Audio** — wrapper `play()` emits the captured audio track (mediacapture-fromelement: mute/volume of the source is copied-independent). ⚠️ **Correction: DO NOT `muted=true` the wrapper** — Chromium stops producing captured audio when the output element is muted (bugs 40717757/40724189); keep wrapper unmuted, don't mute the source (mute breaks capture), source must be **playing before** `captureStream().getAudioTracks()`, and wrapper `play()` must sit inside the user gesture for autoplay + transient activation.
4. **Known bugs to design around** — canvas.captureStream stops updating when tab hidden (issues 40231455); capturing blank stream is dimension-dependent (40236154); removing the source element mid-PiP can freeze/crash the window (GoogleChromeLabs/pip-chrome-extension#47) → **cache the source for the session**; black-on-white canvas can render as a black box (joshuatz practical notes).
5. **Rejection discrimination** — reason strings order: `NotSupportedError` (PiP unsupported), `SecurityError`/permissions-policy, `InvalidStateError` (three triggers: readyState==HAVE_NOTHING, no video track, disablePictureInPicture), `NotAllowedError` (no transient activation while PiP empty), `NotFoundError` is the **exit** path's, never the request's; `AbortError` not spec'd for requests. Recipe: `InvalidStateError` + track absence ⇒ wrap; `NotAllowedError` ⇒ surface gesture-needed; `NotSupportedError`/`SecurityError` ⇒ unsupported; `InvalidStateError`-readyState-0 ⇒ defer for metadata.

**Received recipe** (build + validate): detached wrapper, real 320×180 16:9 size, timer-driven cover-frame redraw, wrapper unmuted, merged stream built after source is playing, `play()` + `requestPictureInPicture()` synchronously in the gesture, source cached until `leavepictureinpicture`.

Chrome's `requestPictureInPicture()` provably works on a playing `<video>`. Does the
element's rendering state matter for a **cover wrapper** (a `<video>` feeding a
`canvas.captureStream()` + captured-audio `MediaStream`)? Resolve, with authoritative
sources (MDN, Chromium bugs, developer threads):

1. Which wrapper render states reliably allow PiP to enter: `display:none`, 0/1px
   dimensions, off-viewport `position:fixed; left:-1000px`, `opacity:0`, or a normal
   in-flow element at default 300×150? Record the state that actually works.
2. Does the PiP window render the canvas track during capture, and does a static canvas get
   throttled/frozen (the known captureStream freeze)? What is the recommended anti-throttle
   loop (rAF redraw cadence)?
3. Is `muted` required/inert on the wrapper; does the captured audio track carry actual
   audio through the wrapper's play()?
4. Any known Chrome bugs around captureStream + PiP (ghost frames, blank PiP, audio
   dropout) worth designing around.
5. Whether `requestPictureInPicture` throws for `NotSupportedError`/`NotAllowedError`
   reasons distinct from the tracklessness `InvalidStateError` (feeds try-then-wrap's
   error discrimination).

Deliverable: a findings summary with the recommended placement/redraw recipe and sources,
posted as an **Answer** comment on this issue.