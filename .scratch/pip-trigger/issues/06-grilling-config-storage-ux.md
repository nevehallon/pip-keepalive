# Config storage & UX

Type: grilling
Status: resolved
Blocked by: 02, 04

## Question

Decide the config surface the handoff spec will carry (charting Q8 gave the direction; ticket 02 grounds the storage mechanics, ticket 04 fixes the rule shape it edits):

- **Storage**: rules live in `storage.sync` (typed via the template's VueUse storage layer); default is an empty ruleset — nothing auto-triggers until a site is opted in.
- **Popup fast toggle**: a per-site "automatically PiP this site" switch for the current tab — creates/removes an exact-host rule; when the page has no video, the toggle is disabled with a hint.
- **Options page rule editor**: table of rules (host, URL pattern, pinned selector — per ticket 04 the rule has NO timing or condition columns), add/edit/delete; a "test against current tab" affordance if cheap.
- **Matching & conflict semantics**: host match by default, optional URL pattern; define what happens when multiple rules match one URL (pick a deterministic precedence — most specific URL pattern, else lowest rule id — and say it plainly).
- **Rebuild sequencing**: fold the existing 6-line keep-alive `visibilitychange` content script into the new stack (mechanical port); confirm it ships alongside the trigger feature (see migration/spec fog on the map).

Work with the user (load "grilling" and "domain-modeling" skills). Resolution: `## Answer`, then the handoff spec can carry this section verbatim.

## Answer

1. **Storage & rule shape at rest**: one `storage.sync` key `rules` holding an array of auto-rules with the ticket-04 shape `{ id, host, urlPattern?, enabled, targetSelector? }`, opened through the template's VueUse storage composable **adapted to `browser.storage.sync`** (not the shipped `.local` hard-code). Empty array default — nothing auto-triggers until a site is opted in. Rules are tiny; sync's per-item quota is irrelevant.
2. **Rule identity**: **numeric auto-increment** ids (max existing + 1 at creation, created in popup or options — single writer at a time, last-write-wins). This preserves ticket 04's conflict tie-break "lowest rule id" as deterministic and ordered (uuid would make it lexically arbitrary).
3. **Popup toggle semantics**: the per-site toggle manages the **exact-host rule for the current host only** — ON iff an enabled exact-host rule exists for it; toggling ON creates one, toggling OFF removes exact-host rules for that host. `urlPattern` rules for the same host are left alone; a link to Options covers everything else. The toggle is **never gated on page content**: instead an informational hint shows under it ("no video on this page") when none is detected. Popup stays a pure config surface, always operable (including on `chrome://` pages — host lookup simply fails → toggle hidden, hint shown).
4. **Options editor**: **inline table editing** — one row per rule (host, urlPattern, optional pinned selector, enabled, delete), in-place cell edits with per-row save/cancel, add + delete rows. No dialogs. Per-field validation on save: `host` = plain exact hostname (lowercased, no scheme/port/wildcard), `urlPattern` = Chrome match-pattern syntax (e.g. `https://*.example.com/*`); malformed input blocks save with a per-field error.
5. **No "test against current tab"** in v1 (needs `activeTab`, which Options opened outside an action click may lack) — the ticket-05 force-now field already validates a selector live. Spec flags it as a possible later add.
6. **No global master switch** in v1 — the empty-ruleset default *is* the off switch; a global state would muddy the popup toggle's exact-host semantics. Spec flags global-off as a possible later add.
7. **Keep-alive fold**: the existing 6-line `visibilitychange` keep-alive ports **mechanically into the rebuilt extension**, behavior unchanged, shipping alongside the trigger under one extension update path replacing the current v1.1 entry.
8. **Glossary**: added **ruleset** to CONTEXT.md — the stored collection of auto-rules; empty = inert (good-neighbor).