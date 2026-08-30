# Promotion seeding

Type: grilling
Status: resolved
Assigned: agent (claimed + resolved 2026-08-29)
Blocked by:

## Question

Decide how the promotion candidate registry seeds pre-existing videos (audit G1). `src/contentScripts/promotion.ts:31–86` starts the MutationObserver but never does `collect(document.documentElement)`, so the registry fills **only from future mutations** — any video already in the DOM when the script starts is invisible to auto-promotion. Consequence: after install/update/reload into an already-open tab (and pre-`document_start` DOM), auto-promotion silently no-ops until the DOM mutates or the page reloads — meanwhile the manual overlay works (it does seed, `pipReadyOverlay.ts:93`), masking the bug.

Decide:
- **Seeding semantics**: mirror the overlay's collect-at-startup? If yes, the ordering (seed then observe, or observe then seed; idempotent so re-seeds don't double-register candidates).
- **Startup edges**: seeding must not throw when `documentElement` is null at very-early `document_start` (tie into audit G13 — a top-level throw in the shared MAIN bundle kills the overlay mount too). Where is `collect` anchored safely, and is the whole promotion/overlay init wrapped so one failure can't take down the bundle?
- **Liveness**: does seeding need a re-run on `storage.onChanged`/SPA navigation transitions (existing videos appearing after a soft nav), or does the observer cover those?

Work with the user (load "grilling" and "domain-modeling"). Resolution: `## Answer`.

## Answer

Resolved 2026-08-29 in one grilling round, all points taken as recommended. Handoff-spec content verbatim (planning — nothing executed here).

- **Seeding semantics**: mirror the overlay's collect-at-startup — **seed first, then observe**, idempotent (re-seed safe, no double-registered candidates). Closes the hole where auto-promotion is silently dead after install/update/reload into an already-open tab (videos present at script start were invisible to the registry).
- **Startup edge**: seeding shares **one lazy bootstrap** with Fix 2 of the Overlay regression fixes ticket (07) — the same guard, same window, single mechanism. Seed (and observer registration) runs once `document.documentElement` exists (fallback or `document-element-inserted`); one throw can no longer take down keep-alive + overlay + promotion together. The 07 fix set references this ticket's guard as the defined behavior.
- **Liveness**: **startup-only seeding** — the MutationObserver covers post-seed DOM additions (incl. SPA soft-navs, which mutate the DOM); `storage.onChanged` already re-registers the handler on rule edits; no re-seed hooks. Keep it basic: a re-seed is redundant work with no user-visible win.

## Answer