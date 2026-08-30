# Audio sources in auto-promotion (registry, eligibility, steer-with-wrap)

Type: grilling
Status: resolved
Blocked by: 02

## Question

Extend feature B (automatic promotion at tab-switch) to audio-only sources under the same
good-neighbor rules.

1. **Registry**: does the candidate registry track `<audio>` elements alongside `<video>`s,
   and how is eligibility stated for one ("playing and promotable, no
   `disablePictureInPicture` analogue")?
2. **Rule matching**: pinned targets and fallback for an `<audio>` selector; how the
   `enterpictureinpicture` steer chain reaches a cover wrapper once the audio source is
   chosen.
3. **Gesture accounting**: wrapping inside the steer handler — does the wrapped
   `requestPictureInPicture()` need the same treat-as-gesture path, and does that still
   honour "the auto path never consumes a user gesture"?
4. **Keep-alive**: does the existing `visibilitychange` guard already keep an audio player's
   tab playing while PiP is active, or does the wrapped path need its own suppression?
5. **Opt-in station**: confirm nothing auto-promotes without a matching, enabled rule —
   audio sources ride the SAME ruleset key, no extension of scope.

Deliverable: the registry/eligibility/steer design plus any keep-alive change.

## Answer

All five questions settled "all as recommended" in the round of 2026-08-29.

1. **Registry & eligibility — media-wide.** The candidate registry widens from `<video>`
   to `video, audio`: `collectVideos` → `querySelectorAll('video, audio')`, values typed
   `HTMLMediaElement[]`; the per-element `play` listener (playRank, heuristic precedence)
   and the `tracked` WeakSet carry over unchanged (all DOM-generic). Eligibility branches by
   type: `<video>` keeps `!paused && !== pictureInPictureElement &&
   !disablePictureInPicture`; `<audio>` is only `!audio.paused` (an `<audio>` never equals
   `document.pictureInPictureElement` and has no `disablePictureInPicture` property). The
   popup's `video-count` probe stays video-only (out of scope).
2. **Pinned resolution & steer chain.** `resolvePinned` (`promotion.ts:104`) resolves
   `HTMLAudioElement` → the audio, `HTMLVideoElement` → the video, container → first
   `video, audio` descendant (mirrors 02's force-now resolution). `steering.ts` types widen
   to `HTMLMediaElement` for candidates / isEligible / playRank / pinned (the precedence
   algorithm itself is type-agnostic). Routing: audio → `cover.wrap()` +
   `wrapper.requestPictureInPicture()`; video → try-then-wrap. Accepted consequence:
   under a host-only rule the mixed registry compares videos and audios by precedence —
   most-recently-started playing **media** wins across types; a pinned selector always opts
   out of that.
3. **Gesture accounting — no good-neighbor change.** The `enterpictureinpicture` handler's
   browser-granted activation (which already powers the video auto path, `promotion.ts:130`)
   is the only activation in play; no user gesture exists or is consumed in the auto path for
   either type. The wrapped attempt is shaped **synchronous back-to-back inside one handler
   tick**: `wrap()` + `wrapper.requestPictureInPicture()` called with no await between the
   initial video attempt and the wrap, so the grant still covers it. Whether an awaited
   `InvalidStateError` rejection burns the activation window is an empirical question for 05
   (headless media-session tab-switch); fallback if it does: re-request the wrapper inside
   the handler after wrapping.
4. **Keep-alive — no change.** `keepAlive.ts` already suppresses `visibilitychange`
   whenever `document.pictureInPictureElement` is truthy (generic, `keepAlive.ts:5`); the
   wrapper is in the source's own document, so an auto-promoted audio source stays
   un-throttled exactly like a video. Auto-promotion fires at tab-switch, so the guard and
   promotion race in the same tick as today.
5. **Opt-in station — confirm-as-is.** Promotions still ride `findWinningRule` + the
   `setActionHandler('enterpictureinpicture')` lifecycle keyed to a matching enabled rule;
   ruleset key, host matching, specificity precedence and live re-evaluation are unchanged.
   Audio enters promotion only through a pinned audio `targetSelector` or cross-type
   precedence under a host-only rule (Q2). **The only new registry code is the `audio`
   seeding** — exactly what lets an unpinned, playing audio player ever be picked.

Design consequence recorded: the whole promotion surface now treats "media sources"
(videos and audio sources) uniformly, which is why the registry lines in CONTEXT.md
(candidate registry, eligibility, heuristic precedence) are being updated to say media.