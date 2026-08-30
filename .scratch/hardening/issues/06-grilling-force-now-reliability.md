# Force-now reliability

Type: grilling
Status: resolved
Assigned: agent (claimed + resolved 2026-08-29)
Blocked by:

## Question

Decide force-now behavior on three fronts (audit G6 + G7, plus a user-charted input).

- **User-felt default (charted)**: the force-now selector field "should have a default value of `video` as a element query selector for the tag name." Confirm the exact default (`video`), whether pip-ready/eligibility filtering applies to the default target, and how it interacts with "save as rule" (saving the default pin as a pinned `targetSelector: 'video'` is legal — a site-wide pin).
- **G6 — non-http fallback silently targets a foreign tab**: on `chrome://`/non-http tabs, `ForceNowField.vue:52–76` falls back to the background active-tab tracker, then the last http(s) tab in the window — the user clicks "Force now" and PiP opens on a tab they can't see, with no UI signal (spec §16d documents it; §10 never promised it). Decide: block + visible hint (button disabled/inline warning) vs warn-and-proceed, and whether the options-page variant differs from the popup.
- **G7 — race + stale verification**: `onMounted` async leaves "No active tab" as the initial state on a fast click (`:132–134` vs `:91–93`), and after one successful force the selector stays armed (`:160`) so editing it lets you save a now-unverified selector as a pinned auto-rule that then silently never fires (pinned-miss = no-op). Decide the gating: disable save until the current selector is verified / re-verify on edit / clear `lastOk` on change.

Good-neighbor: force-now consumes a real user gesture, so it may act even on fully qualified non-playing targets — but never on a different tab than the user can see.

Work with the user (load "grilling" and "domain-modeling"). Resolution: `## Answer`.

## Answer

Resolved 2026-08-29 in one grilling round, all points taken as recommended. Handoff-spec content verbatim (planning — nothing executed here).

- **`video` default**: the selector field defaults to `video` (tag-name query selector) in **both popup and options**; the default target is **pip-ready-filtered** at execution (same chain as the overlay: no `disablePictureInPicture`, `readyState ≥ HAVE_METADATA`, has a video track) so an empty/bufferless page can't waste a request; saving it as a rule produces a legal **pinned `targetSelector: 'video'`** (site-wide pin).
- **Non-http behavior (G6)**: **block + inline hint** on the field (\"force-now needs a video tab — switch tabs\") when the active tab is `chrome://`/non-http; **identical in popup and options**; the cross-tab silent fallback to the last http(s) tab is removed. No warn-and-proceed.
- **Verification gating (G7)**: **Force-now and Save-as-rule are disabled while the current selector is unverified**; every edit **invalidates the verified state** and requires a fresh successful resolution (stale `lastOk` cleared on change); the onMounted \"No active tab\" race is closed by the same gating (action is only armed after a verified resolution).

## Answer