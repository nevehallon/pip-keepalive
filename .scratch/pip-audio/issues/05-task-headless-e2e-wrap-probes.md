# Headless e2e probes for the wrap path

Type: task
Status:
Blocked by: 02

## Question

Design the e2e assertions that prove the wrap path without a real PiP window (headless
Chrome rejects `requestPictureInPicture` with 'not supported'). Decide and plan:

1. Assert an `<audio>` wrap produced a real cover wrapper element with a `srcObject`
   carrying the canvas video track + captured audio track.
2. Assert a genuine `<video>` (HLS/MSE-style, `videoTracks.length` 0 but Chrome-accepted)
   is NOT prematurely wrapped — real-request first, wrap only on `InvalidStateError`.
3. Assert a trackless real `<video>` triggering `InvalidStateError` wraps, while
   `NotSupportedError`-class rejections surface instead.
4. Assert the sync relay fires bidirectionally (drive play/pause; assert partner state).
5. Fixture inventory: an audio-only player fixture page, canvas content, media-session
   metadata, and where the probes live in `e2e/`.

Deliverable: a probe spec/plan (the assertions and fixtures), not the implementation.