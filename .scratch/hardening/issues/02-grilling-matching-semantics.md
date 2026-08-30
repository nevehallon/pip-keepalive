# Matching semantics

Type: grilling
Status: resolved
Assigned: agent (claimed + resolved 2026-08-29)
Blocked by:

## Question

Decide the matching semantics that replace the shipped literal-string precedence and the exact-host gate (audit G3 + G4; in scope per Q4). Both own `src/logic/matching.ts` and ripple onto rule-shape, validation, and the Options editor.

- **G4 — precedence is string length, not specificity**: `https://*.example.com/*` (22 chars) beats `https://www.example.com/v*` (21) even though the latter is strictly narrower. Decide the real specificity semantics ("most specific wins," per spec §5 intent): e.g. host-exact beats host-wildcard, longer literal path segments beat shorter, tie breaks to lowest rule `id` (deterministic, from the numeric id model). Must be fully orderable and legible to the user (the rule table shows no score).
- **G3 — exact-host gate neutralizes subdomain wildcards**: `matching.ts:129` runs `target.hostname !== rule.host` before the pattern check, so `host: example.com` + `urlPattern: https://*.example.com/*` matches only bare `example.com`, never `www.example.com`. Decide the host↔pattern interplay: does `urlPattern` alone declare the host scope (so a pattern's wildcard is real even when `host` is a bare domain)? Can one rule cover a domain *and* its subdomains (and how is that expressed — pattern-only, or a host wildcard field)? Must agree with ticket 03's validator and the Options `EditableRow.vue:57` placeholder (which shows the spec's `https://*.example.com/*`).
- Keep good-neighbor and determinism intact; a rule set that reads sensibly is more important than exotic precedence power.

Work with the user (load "grilling" and "domain-modeling"). Resolution: `## Answer`, then 03 (urlPattern validation) unblocks.

## Answer

Resolved 2026-08-29 in one grilling round, all points taken as recommended. Handoff-spec content verbatim (planning — nothing executed here).

- **Semantics (G3, option A)**: a rule's `urlPattern` may **broaden within the domain family anchored by `rule.host`** — the pattern's host (with `*.` wildcards) decides host matching; `rule.host` anchors the family. `{host:'example.com', urlPattern:'https://*.example.com/*'}` matches bare and subdomains, making the spec's canonical §5/§10 example true. Exact sub-patterns narrow within the family and are allowed. **Cross-field validation**: a pattern whose host is outside the family (`{host:'example.com', urlPattern:'https://youtube.com/*'}`) is rejected per-row with a field error — the pattern host must be a suffix-or-equal of `rule.host`, expanded from `*.` and bare `*`/`<all_urls>`.
- **Precedence (G4)**: component-wise, replacing literal length. 1) **exact-host pattern beats wildcard-host pattern** (`https://www.example.com/v*` > `https://*.example.com/*`); bare-exact (no `*.`) counts as exact-host. 2) Then longer pattern beats shorter (within-class proxy). 3) Then a pattern rule beats a host-only rule (unchanged). 4) A tie breaks to lowest `id` (unchanged). `*://` scheme-only hosts rank **below** `*.`-hosts — the coarsest host wildcard comes last. §5 wording updated: "most specific by component," not "longer."
- **Feeds 03 (urlPattern validation, now unblocked)**: 02's family-consistency rule is the new cross-field check 03 builds on; the separate G2 issue (pathless patterns matching only `/`) stays wholly in 03.