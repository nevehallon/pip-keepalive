# Auto-rule model

Type: grilling
Status: resolved
Blocked by: 01

## Question

Decide the exact rule data model and semantics the handoff spec will carry (charting Q4/Q5/Q8 gave the direction; this locks the detail):

- **Rule shape**: host matcher (+ optional URL pattern) · timing (tab-switch auto-PiP default; play/load as ticket 01 research allows) · condition set (playing, muted, video-count — closed but extensible) · optional target selector, else heuristic precedence (selector > currently-playing > first `<video>` in DOM).
- **Degraded behavior**: a rule that matches zero videos — no-op, or retry as videos appear (see dynamic/SPA fog)? Multiple rules matching one page — conflict precedence?
- **Good-neighbor boundaries**: what auto-rules must never do (fire when a video is already in PiP; fight `disablePictureInPicture`; fire on pages where the user never opted the site in — opt-in is the default).

Work with the user (load "grilling" and "domain-modeling" skills). Resolution: `## Answer`, then the handoff spec can carry this section verbatim.

## Answer

Decided in two grilling rounds; all points taken as recommended.

- **Timing semantics**: the rule model carries **no timing dimension** (research 01: `requestPictureInPicture()` needs a transient user gesture — no playing-video carve-out, `autopictureinpicture` never shipped). A rule is a plain per-site on/off for **tab-switch auto-PiP**, realized as Chrome's browser-initiated auto-PiP (media-session `enterpictureinpicture`; Chrome 134+ with Media-Engagement threshold + per-site approval given in Chrome; unmuted+playing). `play`/`load` are dropped. Manual triggering (gesture-territory) is ticket 05's surface, never a rule timing.
- **Rule shape** (lean, extensible schema — unknown keys tolerated): `{ id, host, urlPattern?, enabled, targetSelector? }`. **No condition set in v1**: `muted`/`playing` are redundant or a silent-never-fire trap (Chrome already enforces unmuted+playing+MEI); `video-count` is engine complexity for an edge case. Doors closed but openable.
- **Steering model**: a matching enabled rule — with **or without** a selector — registers the `enterpictureinpicture` media-session handler and steers promotion to an eligible candidate at fire time. Registering clobbers the site's own handler; accepted, and it's opt-in-only. Selector-less rules steer by heuristic precedence; a `targetSelector` rule pins the target (the precise variant of the same steer).
- **Eligibility + precedence**: eligible = playing (`!paused`), **not already in PiP**, no `disablePictureInPicture`, has a video track. Chain applies over eligible candidates only: `targetSelector` → most-recent-`play()`-started → first `<video>` in DOM. **Pinned-target miss = no-op** (never silently falls back to a video the user didn't pin).
- **Degraded + dynamic pages**: zero eligible candidates at fire time → silent no-op (never fight Chrome's non-promotion). A **candidate registry** per document stays live via MutationObserver on `<video>` add/remove + `storage.onChanged` (rule edits apply without reload). Graduates the "Dynamic/SPA videos" fog item.
- **Frame scope**: steering operates in the **topmost frame's document only**; iframe videos on an auto-PiP site are out of auto-rule scope (the manual surface covers them).
- **Lifecycle**: register the handler when the page matches an enabled rule; unregister when it matches none; idempotent.
- **Conflict precedence**: **most specific wins** — `urlPattern` rule beats host-only; longer pattern beats shorter; a tie breaks to lowest rule `id` (deterministic).
- **Good-neighbor guards** (encode verbatim in the spec): (1) never promote when `document.pictureInPictureElement` is already set; (2) never attempt an element carrying `disablePictureInPicture` (skip it — attempting yields `InvalidStateError`); (3) no auto behavior on any site with no matching enabled rule (empty ruleset = fully inert); (4) the auto path never consumes a user gesture.

Domain terms locked in `CONTEXT.md` (root): auto-rule, eligibility, steering, promotion, candidate registry, heuristic precedence, pinned target, good-neighbor.