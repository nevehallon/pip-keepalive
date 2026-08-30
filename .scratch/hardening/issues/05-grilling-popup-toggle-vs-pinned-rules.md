# Popup toggle vs pinned rules

Type: grilling
Status: resolved
Assigned: agent (claimed + resolved 2026-08-29)
Blocked by:

## Question

Decide the popup toggle semantics for exact-host rules (audit G5; contract contradiction G14). `src/popup/Popup.vue` defines `hostRules` as all exact-host, non-pattern rules (`:12–14`) and the switch is ON iff any *enabled* exact-host rule exists (`:15`). But save-as-rule (`ForceNowField.vue:122–130`, spec §9 C3) creates an enabled exact-host rule that is **pinned** — so it flips the popup switch ON, and toggling it OFF **permanently deletes the pinned rule** (it does not merely disable it); toggling back ON recreates an *unpinned* selector-less rule. Spec §10 (toggle) and §9 C3 (save-as-rule) contradict each other; today it destroys user data.

Decide:
- **Toggle = enable/disable, never delete**. The popup switch should flip `enabled`, preserving the rule (pin included) — confirm, and specify what the popup shows for a pinned vs unpinned exact-host rule (pinning a video is meaningful; the toggle is just site on/off).
- **Deletion affordance**: where does real delete live (Options row delete), and does the popup need any "…and remove rule" path or is disable sufficient in v1 hardening?
- **Reconcile for the handoff spec**: state the corrected §9 C3 ↔ §10 contract wording so a future implementer can't reintroduce the contradiction.

Work with the user (load "grilling" and "domain-modeling"). Resolution: `## Answer`.

## Answer

Resolved 2026-08-29 in one grilling round, all points taken as recommended. Handoff-spec content verbatim (planning — nothing executed here).

- **Toggle semantics**: the popup switch is **enable/disable only — never deletes**. It flips `enabled` on the current host's exact-host rule and preserves the rule and its pin. No destructive path in the popup.
- **Popup display**: a **lightweight read-only hint line** is shown when the current host's exact-host rule is pinned, so the user sees that what's enabled is the pinned rule (the pin survives the toggle; the hint prevents the assumption it doesn't). No force-now/save-as-rule surface added to the popup (stays fast — that UI lives in Options).
- **Deletion affordance**: real delete lives **only in the Options rule-editor row delete**. The popup offers no remove path this hardening.
- **Recorded contract correction (§9 C3 ↔ §10)**: save-as-rule (exact-host, optionally pinned rule) and the popup per-site toggle are reconciled — the toggle manages `enabled` on any exact-host rule regardless of pin; a rule's existence, host, and pin are owned by the rule (Options), its per-site on/off by the popup. The handoff spec must state this wording to prevent reintroducing the contradiction.

## Answer