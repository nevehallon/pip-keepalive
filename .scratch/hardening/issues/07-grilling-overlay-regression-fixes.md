# Overlay regression fixes

Type: grilling
Status: resolved
Assigned: agent (claimed + resolved 2026-08-29)
Blocked by: 01

## Question

Decide which regression fixes the hardening handoff spec carries, from the diagnosis recorded in 01 (Overlay regression). The only *reproduced* symptom is a 150 ms CSS mount-flash in the overlay button (e2e flake at `manual.spec.ts:94`); the *absence*/no-op modes are best explained by the single-shot relay (no timeout/retry) and, secondarily, a latent `documentElement`-null throw that can kill the whole MAIN bundle. Fix options from 01's answer:

- **Fix 1 — relay resilience** (`src/logic/relay.ts:70-76`): per-request timeout + a boot-ordering handshake (MAIN re-dispatches the boot `getUrl`/`get` until the ISOLATED host acks). Backward-compatible message shape; primary fix for "button never appears." Blast radius: the only cross-world channel, touches every MAIN↔ISOLATED call.
- **Fix 2 — bundle-death guard** (`promotion.ts:79-86` + `pipReadyOverlay.ts:84-91`): make the observer bootstrap lazy/guarded (`document.documentElement` fallback or `document-element-inserted`), plus wrap the boot path so one throw can't take down keep-alive + overlay together. Cheap insurance on the same boot window.
- **Fix 3 — mount flash** (pure CSS): base `.pip-keepalive-btn` at `opacity:0; visibility:hidden` so first-mount with the hidden class is a no-op transition. Kills the reproduced flash and the e2e flake; zero JS.
- **Fix 4 — surfaced-rejection UX** (`pipReadyOverlay.ts:162-169`): stop swallowing `requestPictureInPicture()` rejections silently; busy/already-PiP/unsupported state surfaced to the user. Recommendation: **defer** beyond this regression's scope — decide.

Also in scope: the fire-and-forget defects (`index.ts:29/31` `void mountOverlay()` and `promotion.ts:137` `void dataReady.then(...)`, both with no `.catch`) — fold a settle-fail path into Fix 1/2 or handle separately?

Good-neighbor constraint: fixes must not change the surface's design (hover reveal, corner placement) or the auto-path's zero-gesture stance.

Work with the user (load "grilling" and "domain-modeling"). Resolution: `## Answer`; the chosen fix set then feeds the hardening handoff spec verbatim.

## Answer

Resolved 2026-08-29 in one grilling round, all points taken as recommended. The fix set below is the hardening handoff-spec content verbatim (planning effort — nothing executed here).

- **Fix 1 — relay resilience** (`src/logic/relay.ts:70-76`): per-request **timeout of 2 s** that rejects instead of hanging; **bounded boot handshake** — the MAIN-world boot `getUrl`/`get` retries until the ISOLATED host acks (zero residual cost after the first ack; not an unbounded loop). Backward-compatible message shape. Primary fix for "button never appears."
- **Fix 2 — bundle-death guard** (`promotion.ts:79-86` + `pipReadyOverlay.ts:84-91`): lazy/guarded observer bootstrap (`document.documentElement` fallback or `document-element-inserted`), plus a boot-path wrap so one throw logs-and-continues rather than killing keep-alive + overlay together. Cheap insurance on the same boot window.
- **Fix 3 — mount flash** (pure CSS): base `.pip-keepalive-btn` at `opacity:0; visibility:hidden` so first-mount with the hidden class is a no-op transition. Kills the reproduced 150 ms flash and the e2e flake (`manual.spec.ts:94`). Zero JS.
- **Fold-in** (into Fix 1/2): the two fire-and-forget `.catch` gaps — `index.ts` `void mountOverlay()` and `promotion.ts` `void dataReady.then(...)`. The 2 s timeout makes those awaits reject instead of hang; the top-level catch protects the mount.
- **Fix 4 — surfaced-rejection UX** (`pipReadyOverlay.ts:162-169`): **deferred** to a later effort (spec future note only). The only candidate addressing felt mode (b), but a UX change beyond this regression's scope.
- **Good-neighbor upheld**: no change to the surface's design (hover reveal, corner placement), and the auto path stays zero-gesture.

Verified facts this fix set encodes: CSS linkage (H3) ruled clean; the reproduced symptom IS the mount flash; G8 and G13 are implicated and owned here (pulled from map Out of scope).