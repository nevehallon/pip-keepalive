# urlPattern validation

Type: grilling
Status: resolved
Assigned: agent (claimed + resolved 2026-08-29)
Blocked by: 02

## Question

Decide urlPattern validation and stored-rule migration for pathless patterns (audit G2). Today `src/logic/matching.ts:47` maps a pathless pattern to `/` and the validator (`:59–73`) accepts it green — but under Chrome match-pattern semantics a no-path pattern is invalid (or matches only the exact root), so a rule typed exactly as a user naturally would (`https://youtube.com`) **silently never fires on subpages**.

Decide:
- **Validator behavior**: require a path in `urlPattern`? Auto-normalize? What exact message + placeholder does the Options field show so the day-one trap is defused (this must agree with 02's host↔pattern interplay — e.g. if 02 says host-only rules cover their subdomains, host-only *input* may still be legal via the host field, and urlPattern becomes strictly optional-with-path)?
- **Stored-rule migration**: existing rules whose `urlPattern` lacks a path currently match only `/` and likely surprise nobody (they never fired). When this ships, do we rewrite/ignore/flag them, and is that a one-time storage normalization, a read-time tolerance, or validator-only going forward?
- **Cross-check**: any validation change must keep the good-neighbor invariant that a rule a user successfully saved is never silently broader or narrower than they were told.

Work with the user (load "grilling" and "domain-modeling"). Resolution: `## Answer`; blocked by 02 so it resolves afterward.

## Answer

Resolved 2026-08-29 in one grilling round, all points taken as recommended. Handoff-spec content verbatim (planning — nothing executed here).

- **Validator rejects pathless patterns (G2)**: a `urlPattern` without a path is a **per-field save error** citing the canonical form — e.g. "path required — e.g. `https://youtube.com/*`". No auto-guessing at save. `https://youtube.com` is now invalid; `https://youtube.com/*` is the whole-site form. `<all_urls>` stays accepted.
- **One-time silent migration**: on first boot after this ships, stored pathless patterns are canonicalized to `/*` (`scheme://host` → `scheme://host/*`) with a single write-back; idempotent, silent, no UI. Heals the previously-silent root-only trap and honors the user's whole-site intent.
- **02's family-consistency check ships here (Q3)**: enforced on Options row **save** alongside the per-field checks — the pattern host must be a suffix-or-equal of `rule.host` (expanded from `*.` and bare `*`/`<all_urls>`; `<all_urls>` always consistent). `EditableRow.vue:57` placeholder shows the canonical whole-site form; unit tests updated to encode 02's semantics + these validator/migration rules.
- **Good-neighbor invariant kept**: nothing a user successfully saved becomes silently broader or narrower — old pathless rules are healed to their obvious intent (`/*`), new saves are explicit.

⚠️ Note: map "Not yet specified" has since been folded — this ticket is the last open item; after it the decision set is complete and the handoff spec is written.