# PiP-KeepAlive

A Manifest V3 extension that keeps videos playing in Picture-in-Picture (PiP) when a tab is hidden, and — through the planned trigger effort (`pip-trigger`) — gets eligible videos *into* PiP automatically per-site and manually on demand.

## Language

### Video & engine

**PiP**:
The browser's always-on-top floating video window. Used as-is (public term).
_Avoid_: PIP, pop-out, mini player

**promotion**:
The browser entering PiP for a video at tab-switch time. "Fire" is the verb for a single promotion attempt.
_Avoid_: auto-PiP (ambiguous — the browser feature vs our steering)

**eligibility**:
Whether a video or audio source qualifies for promotion at a given moment: playing, not already in PiP, and — for videos — no `disablePictureInPicture`. Track presence is never measured up front — `videoTracks.length` reads 0 on HLS/MSE streams Chrome still accepts into PiP — so Chrome's own `requestPictureInPicture()` rejection is the authority.
_Avoid_: playable, valid, promotable

**candidate registry**:
The live set of eligible videos and audio sources a content script maintains per document (MutationObserver + `storage.onChanged`); promotion picks from it at fire time.
_Avoid_: video list, cache

**pip-ready**:
Whether a video can enter PiP given a user gesture right now: `pictureInPictureEnabled` true, not already in PiP, no `disablePictureInPicture`, readyState ≥ HAVE_METADATA. Track presence is delegated to the platform (Chrome's `requestPictureInPicture()` rejection) — `videoTracks.length` is unreliable on HLS/MSE streams. Unlike eligibility, a paused video can be pip-ready. The manual hover button appears on pip-ready videos.
_Avoid_: eligible, promotable (both over-broad — they imply playing)

**heuristic precedence**:
The fallback target-selection order when a rule has no pinned target: most-recently-started playing video or audio source, else first media element (`<video>` or `<audio>`) in DOM.
_Avoid_: default target, auto-detect

**pinned target**:
A rule's optional `targetSelector` that fixes which element a rule promotes.
_Avoid_: selector rule, specific video

**steering**:
The extension choosing which eligible video gets promoted, via the `enterpictureinpicture` media-session handler.
_Avoid_: picking, targeting (overloaded)

### Configuration & stance

**auto-rule**:
The per-site configuration unit (a line in the rule table) that opts a site into automatic promotion. Shape: `id`, `host`, optional `urlPattern`, `enabled`, optional `targetSelector`.
_Avoid_: config, site entry, automation

**ruleset**:
The stored collection of auto-rules (single `storage.sync` key, empty by default). An empty ruleset is inert — nothing auto-promotes until a site is opted in.
_Avoid_: config, rules table

**good-neighbor**:
The standing stance: auto-behavior is opt-in per site (empty ruleset is inert), the extension never fights `disablePictureInPicture`, and the auto path never consumes a user gesture.
_Avoid_: (none)

**keep-alive**:
The existing content script guard that suppresses `visibilitychange` while PiP is active, so background tabs keep playing.
_Avoid_: background playback fix, the fixer

### Audio & cover wrapping

**audio source**:
An element whose playback has no visual track for PiP at engagement time: an `<audio>` element, or a `<video>` that Chrome rejects with `InvalidStateError` ("no video track"). Presence is never measured up front — Chrome's `requestPictureInPicture()` rejection stays the authority.
_Avoid_: audio player, trackless video

**try-then-wrap**:
The engagement rule for audio sources: attempt the real `requestPictureInPicture()` first; the `InvalidStateError` rejection (or an `<audio>` element, which can't be requested at all) triggers the wrap. Never probe `videoTracks` up front.
_Avoid_: detect-then-wrap, measure-then-wrap

**cover wrapper**:
The hidden `<video>` the extension constructs for an audio source: a `canvas.captureStream()` video track merged with the source's captured audio, so its PiP window shows the cover frame. Its play/pause is kept in sync with the source.
_Avoid_: mock video, fake video, dummy video

**cover frame**:
The canvas supplying the cover wrapper's video track; an animated placeholder by default, kept "alive" by an anti-throttle redraw loop so `captureStream` doesn't freeze.
_Avoid_: album-art canvas (conflates with asset extraction)

**wrap**:
The act of giving an audio source a cover wrapper.
_Avoid_: mock, patch, re-route
