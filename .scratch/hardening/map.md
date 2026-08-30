# Feature Hardening — Wayfinding Map

Status: **LOCKED** (2026-08-29) — all 7 tickets resolved; decision set complete; hardening handoff spec at `.scratch/hardening/handoff-spec.md`.

## Destination

A locked set of decisions that close the gaps in the shipped feature set's basic functionality — the audit's High+Med gaps (G1–G7), the post-dependency-update overlay regression, and the force-now `video` default — followed by a handoff spec for the hardening pass an implementer holds. When the map resolves, nothing is left to decide before hardening begins. **REACHED.**

## Notes

- Domain: web extension, Manifest V3, Picture-in-Picture. **Planning effort** (wayfinder default, user-confirmed): tickets resolve decisions, not fixes; execution happens in the downstream hardening pass against the handoff spec.
- Baseline: shipped rebuild per `.scratch/pip-trigger/handoff-spec.md` (authoritative contract). A read-only audit (`m0068`) produced gaps G1–G16 with file:line evidence; **High + Med (G1–G7) are in scope**, Lows are out of scope (see below).
- **User-felt inputs this map must carry (charted, from the grilling rounds)**:
  - Overlay regression: manual hover button "was visible at one point but now I don't see it and oftentimes it does not work"; started after the dependency updates; tab reload is NOT a reliable fix; failure modes are mixed (button never appears / button appears but click does nothing / PiP opens but the player misbehaves).
  - Force-now: the selector field "should have a default value of `video` as a element query selector for the tag name."
- Rule-model refinement (G3/G4) is in scope (user-confirmed): matching semantics are the product's spine.
- Standing preferences: **good-neighbor** (never fight `disablePictureInPicture`; empty ruleset inert; auto path never consumes a gesture), **Chrome-first** (current shipped build is Chrome-only; Firefox/Safari is a separate future effort), **keep it basic**.
- Skills every session should consult: "grilling" + "domain-modeling" for each HITL ticket; ticket 01 is agent-driven and should steer its investigation with "diagnosing-bugs"/"investigate-first". No external-docs research tickets were needed (the audit consumed the match-pattern facts; decisions are HITL).
- Tracker: local markdown (`pip-trigger` precedent). Map at `.scratch/hardening/map.md`, tickets at `.scratch/hardening/issues/`; children = folder membership; blocking via `## Blocked by` body sections (works when the id resolves); resolutions as `## Answer`.

## Decisions so far

All closed. Full decision set (synthesized in `.scratch/hardening/handoff-spec.md`):

Closed (resolution pointers):
- [Overlay regression](issues/01-task-overlay-regression.md): diagnosis — the one *reproduced* symptom is a 150 ms CSS mount-flash in the overlay button (intermittent e2e red at `manual.spec.ts:94`, 11/12 under `--repeat-each`); the silent "button never appears" mode is proven achievable by the single-shot relay boot-inversion (no timeout/retry; built MAIN bundle with no isolated host = no button, no error, forever) and, secondarily, a latent `documentElement`-null throw that kills the whole bundle before the overlay mounts. Fix options triaged into Overlay regression fixes (07).
- [Overlay regression fixes](issues/07-grilling-overlay-regression-fixes.md): the hardening spec carries Fix 1 relay resilience (2 s per-request timeout + bounded boot handshake retry until ISOLATED acks), Fix 2 bundle-death guard (lazy/guarded observer bootstrap + boot-path catch that logs-and-continues), Fix 3 mount-flash base CSS (`opacity:0;visibility:hidden` resting state; also cures the e2e flake), folded-in `.catch` gaps on `void mountOverlay()` / `void dataReady.then(...)`; Fix 4 surfaced-rejection UX deferred. Good-neighbor maintained (no surface redesign, zero-gesture auto path).
- [Promotion seeding](issues/04-grilling-promotion-seeding.md): seed-first-then-observe, mirroring the overlay's collect-at-startup, idempotent — closes the \"auto-promotion dead after install/update into an open tab\" hole; seeding shares ONE lazy bootstrap guard with Fix 2 (07) (runs once `document.documentElement` exists; one throw can't kill the bundle); startup-only seeding (observer covers post-seed DOM, storage.onChanged already re-registers handlers, no SPA re-seed hooks).
- [Popup toggle vs pinned rules](issues/05-grilling-popup-toggle-vs-pinned-rules.md): popup switch is enable/disable only — never deletes (preserves rule + pin); read-only hint line in the popup when the current host's rule is pinned; delete lives only in the Options row; corrected §9 C3 ↔ §10 contract (toggle owns `enabled`, Options owns rule existence/host/pin) recorded for the handoff spec.
- [Force-now reliability](issues/06-grilling-force-now-reliability.md): selector field defaults to `video` (tag query selector; popup + options), pip-ready-filtered at execution, savable as pinned site-wide `targetSelector: 'video'`; non-http (chrome:// etc.) force-now = block + inline hint in both surfaces, cross-tab silent fallback removed; verification gating — Force-now/Save-as-rule disabled until the current selector verifies once, every edit invalidates and re-verifies (stale `lastOk` cleared; onMounted race closed by same gating).
  - **Execution refinement applied during hardening** (2026-08-29, gate-driven): tracked-fallback legality enforced in the background — returned only when the sender is the **options page itself** (`sender.url` under `getURL('dist/options/')`) AND that tab is the active tab; Chrome reports **url-null** for extension pages to `tabs.query`, so prefix-matching the active tab URL in the component is unreliable and was replaced. The background **self-heals its active-tab cache on request** (worker idle-restart cold start) via `tabs.query` pick preferring an active http(s) tab; `tabs.onRemoved` drops the cache. Overlay mount-flash fixed by awaiting the stylesheet load before mount + `visibility` dropped from the CSS transition. Both fixed tests (`manual.spec.ts:66`, `:136`) green; gates fully green.
- [Matching semantics](issues/02-grilling-matching-semantics.md): a rule's `urlPattern` may **broaden within the domain family** anchored by `rule.host` (pattern host decides host matching; `{host:'example.com', urlPattern:'https://*.example.com/*'}` covers subdomains — canonical §5/§10 example made true); cross-field validation rejects patterns whose host is outside the family (suffix-or-equal, `*.`/`*`/`<all_urls>` expanded); precedence is component-wise — exact-host pattern > wildcard-host pattern, then longer > shorter (within-class), then pattern > host-only, tie → lowest id; `*://` scheme-only hosts rank below `*.`-hosts. §5 reworded "most specific by component."
- [urlPattern validation](issues/03-grilling-urlpattern-validation.md): pathless `urlPattern` is a per-field save error citing the canonical form (`https://youtube.com/*`); one-time silent migration canonicalizes stored pathless patterns to `/*` (single write-back, idempotent, no UI); 02's family-consistency check ships here (Options row save) with `<all_urls>` always consistent; unit tests encode 02 + 03.

Frontier: **empty — effort complete.** No decisions remain before hardening. Handoff: `.scratch/hardening/handoff-spec.md`.

## Not yet specified

*(None — the two prior items resolved within 02/03.)*

## Out of scope

- Lows ruled out by the High+Med bar (Q3): G8 relay single-shot/no-timeout, G9 perpetual rAF/full-viewport layer, G10 keyboard reachability, G11 shadow-root videos, G12 popup video-probe race, G13 bundle-death guard, G16 silent-throttle feedback. Exception honored: 01 implicated **G8** and **G13** as regression causes — their standalone hardening is pulled in and owned by **Overlay regression fixes (07)**; the other lows stay out of scope.
- Firefox/Safari manual-only port and the §15 future items beyond those above (global master switch, rule timing/conditions, overlay per-site suppression/exit affordance, "test against current tab") — separate future efforts, not basic-functionality gaps in the Chrome build. (Safari explicitly ruled out by the user, 2026-08-29: not needed "at this point"; this applies to this effort and is recorded as the user's standing scoping call for the Chrome build.)