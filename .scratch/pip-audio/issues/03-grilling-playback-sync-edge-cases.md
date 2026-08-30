# Playback sync edge cases & teardown for the wrapper

Type: grilling
Status: resolved
Blocked by:

## Question

Pin the sync contract precisely. Already decided: bidirectional play/pause relay between
audio source and cover wrapper, guard-switched (deliver a state check: when both `paused`
states already match, skip the call — the infinite-loop guard); teardown destroys the
wrapper and unlinks listeners when the source leaves the DOM or PiP exits.

Open edges:

1. **Initial state**: wrapping a PAUSED audio source — wrap-and-stay-paused, or resume?
   A PiP window showing a paused cover frame vs one that autostarts.
2. **Source scrubs/seeks**: wrapper does nothing (capture is live) — confirm, including
   seek-during-PiP disorientation (cover frame vs audio position).
3. **Tab throttling**: the hidden source tab is throttled/budgeted — does the source keep
   playing, or must the wrapper carry audio? Where does the keep-alive guard sit?
4. **Source destroyed mid-PiP**: close PiP immediately or keep the wrapper until PiP exits;
   who observes `leavepictureinpicture` and unlinks listeners.
5. **Buffering / media stalls**: does a wrapper `waiting` re-fire on capture interruption,
   and does sync need a "resume after source buffered" leg.

Deliverable: the exact sync state machine and teardown ordering the implementer builds to.

## Answer

All five edges + the relay machine settled "all as recommended" in the round of 2026-08-29.

1. **Initial (paused) state — wrap-and-stay-paused.** Mirror the source's play state at wrap
   time exactly: no forced `source.play()`, a paused source yields a paused wrapper (stream
   built, cover frame ready, window shows a static cover with its play button). The PiP play
   button relays `source.play()` + `wrapper.play()`; pause relays likewise. Open question
   flagged for 05: whether an unmuted `wrapper.play()` invoked later via the PiP button
   clears autoplay policy in the hidden tab; fallback if Chrome blocks it is a one-time
   `wrapper.play()` blessing inside the wrap gesture, then immediate pause.
2. **Scrubs/seeks — no wrapper handling.** Capture is live, so position is meaningless; a PiP
   window over a MediaStream hides the seek bar (timeline-less), so the window cannot desync
   the user. Only the page's own scrubber seeks, which the wrapper ignores.
3. **Tab throttling — confirm-as-is.** `keepAlive.ts` suppresses `visibilitychange`
   whenever `document.pictureInPictureElement` is truthy, generically (`keepAlive.ts:5`);
   the wrapper is created in the source's own document, so the existing guard covers the
   audio session unchanged — while the wrapper is in PiP the source tab is not throttled,
   the source keeps playing, and captured audio flows. No keepAlive change; 05 adds a hook
   asserting a wrapped tab stays un-throttled during wrapper PiP. (All-frames note: wrap is
   always co-located with the source, so the guard is always in the right document.)
4. **Source destroyed mid-PiP — keep PiP open.** Never close the user's window on removal.
   A WeakMap alone cannot own the session (its key dies with the source, collecting the
   wrapper and risking the freeze/crash of research 01 §4), so the engine keeps a strong
   **session registry** (a `Set` of sources whose wrapper is in PiP), released only on PiP
   exit. On DOM removal while PiP is live: unlink tracking observers only; keep the element
   and stream alive. The engine is the single observer of `leavepictureinpicture` (checks
   `event.target === wrapper`) and tears down in this order: stop the orphaned source → stop
   the cover-frame redraw timer → revoke streams → drop the session-registry ref → detach
   the wrapper.
5. **Buffering/stalls — no buffering leg.** MediaStream playback on the wrapper cannot fire
   `waiting` (streams have no readyState), so there is nothing to re-fire; audio silence
   during a source stall returns automatically (live capture); the source's `paused` stays
   `false` mid-stall so the equality guard relays nothing and cannot fight the player. If
   the wrapper enters PiP before its first frame, the window shows black until the first
   canvas frame — the cover engine's timer redraw already guarantees frames, so it
   self-heals.

### Relay state machine (the contract)

- **Events**: `play`/`pause` on the source and on the wrapper (PiP button or page-side).
- **Apply**: mirror to the other element only when both (1) `source.paused !== wrapper.paused`
  (kills echo loops — applying makes the flags equal) and (2) an `applying` flag is clear
  (drowns same-call event storms). Set `applying` for the duration of each remote apply.
- **Teardown ordering (on PiP exit)**: unlink both listeners before destroying the wrapper
  (listeners off first, then streams, then element) — Q4's order above is the generalized
  form.
- Ownership: engine (`cover.ts`, 02) remains the single owner of wrap/sync/teardown.