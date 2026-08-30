# Feature Hardening — Handoff Spec

Status: LOCKED (2026-08-29) · Wayfinding effort `.scratch/hardening/` complete.

**Contract**: the shipped rebuild per `.scratch/pip-trigger/handoff-spec.md` is the authoritative baseline. This spec is the **hardening delta** — everything below is additional/amended behavior. Where conflict arises, this spec wins for the amended surfaces. The four good-neighbor guards (never fight `disablePictureInPicture`, empty ruleset inert, auto path never consumes a gesture, exact-host opt-in) and the overlay surface design (hover reveal, top-right, pointer-events-isolated layer) are untouched.

**Scope**: decisions 01, 02, 03, 04, 05, 06, 07 (all resolved). Out of scope: G9 (perpetual rAF/full-viewport layer), G10 (keyboard reachability), G11 (shadow-root videos), G12 (popup video-probe race), G16 (silent-throttle feedback); Fix 4 surfaced-rejection UX (future note only); Firefox/Safari + §15 future items.

---

## 1. Overlay regression fixes (07) — relay, bootstrap, mount

Root cause (01): (a) the single-shot relay has no timeout/retry — if the MAIN world boots before the ISOLATED host at `document_start`, the boot `getUrl`/`get` are dropped and the overlay never mounts, silently; (b) `observe(document.documentElement)` is a latent top-level throw that kills the whole MAIN bundle before mount; (c) a 150 ms CSS mount flash (also the intermittent e2e red).

### 1.1 Relay resilience — `src/logic/relay.ts:70-76` (+ consumers)
- Add a **per-request timeout** (default **2 s**) to `sendRequest`: the returned promise rejects on timeout instead of hanging. Backward-compatible message shape (adds a request-side settle path; no wire-format change).
- Add a **bounded boot handshake** for the two boot requests (`getUrl` in `index.ts`, `get` in `promotion.ts`): re-dispatch until the ISOLATED host acks, with a short delay between attempts; **bounded** (not an unbounded loop), zero residual cost after the first ack. Reject after the bound.
- Consumers must handle rejection: `index.ts` and `promotion.ts` take the reject path (see 1.3), so a dropped-boot failure degrades to "no auto-promotion this document," not a hang and not a bundle death.

### 1.2 Bundle-death guard — `src/contentScripts/promotion.ts:79-86`, `src/contentScripts/pipReadyOverlay.ts:84-91`
- Replace the eager `new MutationObserver(...).observe(document.documentElement, …)` with a **guarded bootstrap**: register once `document.documentElement` exists (fallback: `DOMContentLoaded` / `document-element-inserted` listener or a microtask retry). The same guard **seeds and then observes** (see §2). One mechanism, shared by promotion and overlay.
- Wrap the boot path so a single throw **logs-and-continues** — never kills keep-alive + overlay + promotion together.

### 1.3 Fire-and-forget `.catch` gaps (folded in)
- `index.ts:29/31` `void mountOverlay()` → attach `.catch(err => console.error('[pip-keepalive]', err))` (settle-fail path, no unhandled rejection).
- `promotion.ts:137` `void dataReady.then(updateHandler)` → same `.catch` discipline.

### 1.4 Mount flash — CSS only
- `.pip-keepalive-btn` gets a resting **`opacity:0; visibility:hidden`** base (`src/contentScripts/App.vue` / emitted `style.css`) so first-mount with `.pip-keepalive-btn-hidden` is a no-op transition. Kills the 150 ms visible→hidden flash and the intermittent e2e red at `e2e/manual.spec.ts:94`. Zero JS.

Deferred (future note, **do not** implement): Fix 4 surfaced-rejection UX in `pipReadyOverlay.ts:162-169`.

---

## 2. Promotion seeding (04)

- In the guarded bootstrap (1.2): **seed first, then observe** — `collect(document.documentElement)` mirrors the overlay's startup collection (`pipReadyOverlay.ts:93`), idempotent (re-seed safe, no duplicate candidates). Closes: auto-promotion silently dead on already-open tabs after install/update/reload.
- **Startup-only seeding.** The MutationObserver covers post-seed DOM (incl. SPA soft-navs); `storage.onChanged` already re-registers the handler on rule edits. No re-seed hooks.

---

## 3. Popup toggle vs pinned rules (05) — `src/popup/Popup.vue`

- The per-site switch becomes **enable/disable only — never deletes**. Toggling OFF flips `enabled` off on the current host's exact-host rule(s); ON creates an exact-host rule if none exists, else flips `enabled` on. The **pin (targetSelector) and the rule survive every toggle**.
- When the current host's rule is pinned, show a **lightweight read-only hint line** (e.g. "Pinned to `<selector>`") so the user sees the pin persists.
- Deletion lives **only in Options** (row delete). Recorded contract: *the toggle owns `enabled`; Options owns rule existence, host, and pin.* This reconciles the §9 C3 ↔ §10 contradiction (G5/G14).

---

## 4. Force-now reliability (06) — `src/components/ForceNowField.vue` (popup + options)

- **Default selector `video`** (tag-name query selector) in the field, both surfaces. Execution keeps the existing resolution chain (`querySelector`; non-`<video>` match → first descendant `<video>`) and applies the **pip-ready** filter (no `disablePictureInPicture`, `readyState ≥ HAVE_METADATA`, has a video track) before `requestPictureInPicture()`; failure surfaces the existing error.
- **Save-as-rule with the default = pinned `targetSelector: 'video'`** (a legal site-wide pin).
- **Non-http active tab (G6): block + inline hint** ("force-now needs a video tab — switch tabs") on the field; **identical in popup and options**. No warn-and-proceed.
  - Shipped resolution chain: an **http(s) active tab resolves directly** (toolbar popup over a web tab, options over a web tab). A **non-http (or url-null) active tab** asks the background's `pip-keepalive-active-tab` responder.
  - **Legality is enforced in the background**, not the component: the tracked fallback is only returned when (a) the sender is the **options page itself** (`sender.url` under `getURL('dist/options/')`) and (b) that options tab **is the active tab**. A toolbar popup hanging over a non-web tab (chrome://newtab…) therefore **never** receives an unrelated tracked tab — it gets the block hint.
  - The background **self-heals its active-tab cache on request**: if the cache is cold (worker idle-restarted late, web tab active before the worker ran) it falls back to `tabs.query` and picks an http(s) tab — preferring one currently `active`, else the most recent by sort — and refreshes the cache. `tabs.onRemoved` drops the cached tab.
  - Chrome hides **url-null on extension pages** from `tabs.query`, so prefix-matching the active tab's URL against the extension in the component is unreliable — the sender-based check above replaces it.
- **Verification gating (G7)**: Force-now and Save-as-rule are **disabled while the current selector is unverified**; every edit **clears the verified state** (stale `lastOk` never used); an action arms only after a successful runtime resolution. Also closes the onMounted "No active tab" race.

---

## 5. Matching semantics (02) — `src/logic/matching.ts`

### 5.1 Host ↔ pattern interplay (`matchesRule`, `matchesUrlPattern`)
- A rule's `urlPattern` may **broaden within the domain family anchored by `rule.host`**: when a pattern is present, the pattern's host (with `*.` wildcards, bare `*`, `<all_urls>`) decides host matching; `rule.host` anchors the family. `{ host:'example.com', urlPattern:'https://*.example.com/*' }` matches both `example.com` and its subdomains — the spec's canonical §5/§10 example now holds. Exact sub-patterns narrow within the family (allowed).
- Consistency is guaranteed at save time (§6); the matcher may rely on it.

### 5.2 Precedence (`isMoreSpecific` / `findWinningRule`) — component-wise
1. **exact-host pattern beats wildcard-host pattern** (`https://www.example.com/v*` > `https://*.example.com/*`; bare-exact = no `*.` counts as exact-host);
2. then **longer pattern beats shorter** (within-host-class proxy);
3. then **pattern rule beats host-only**;
4. a **tie breaks to lowest `id`** (deterministic).
`*://` scheme-only hosts rank **below** `*.`-hosts (coarsest host wildcard last). §5 wording: "most specific by component," not "longer."

---

## 6. urlPattern validation & migration (03, G2) — `src/logic/matching.ts` validators + Options editor

- **Reject pathless patterns** in `validateUrlPattern` with a per-field error citing the canonical form — "path required — e.g. `https://youtube.com/*`". `https://youtube.com` is invalid; `https://youtube.com/*` is the whole-site form. `<all_urls>` stays accepted.
- **One-time silent migration** on first boot: stored pathless patterns canonicalized `scheme://host` → `scheme://host/*`, single write-back, idempotent, no UI. Heals the previously-silent root-only trap; honors the user's whole-site intent. (Good-neighbor invariant: nothing a user saved becomes silently broader than told — healed to its obvious intent.)
- **Cross-field family-consistency check** on Options row **save** alongside per-field checks: the pattern host must be a suffix-or-equal of `rule.host` (expanded from `*.` and bare `*`/`<all_urls>`; `<all_urls>` always consistent). Error surfaced per-row in `src/components/EditableRow.vue` (path-form hint + family error); placeholder (`EditableRow.vue:57`) shows the canonical whole-site form.

---

## 7. Tests

- `src/logic/__tests__/matching.test.ts`: update for 02 + 03 — remove the `validateUrlPattern('https://example.com')` green expectation (`:50`); add family-consistency cases; re-encode precedence (exact-host beats wildcard-host; `*://` last); migration canonicalization unit.
- New unit: relay `sendRequest` timeout rejects, boot handshake settles after host ack.
- Re-verify `e2e/manual.spec.ts:94` under `--repeat-each` (should be stable after 1.4).
- Surviving gates: `pnpm lint`, `pnpm typecheck`, `pnpm test` (existing 24 + new), `pnpm build`, full e2e.

---

## 8. Acceptance checklist

- [x] Relay: boot requests settle or reject within ~2 s; no overlay/bundle hang ever; dropping the ISOLATED host degrades to logged no-promotion, not silence (`relay.spec.ts` green).
- [x] Main bundle survives any boot-path throw; keep-alive + overlay + promotion independent.
- [x] Overlay mount shows no visible→hidden flash; `manual.spec.ts` stable under `--repeat-each`.
- [x] Overlay mount: stylesheet load awaited before mount + `visibility` removed from the CSS transition — no transient visible paint; `manual.spec.ts:66` green.
- [x] Force-now tracked fallback: background verifies the sender is the active options page; worker cold-start self-heals the active-tab cache; `manual.spec.ts:136` green.
- [ ] Auto-promotion works on a video present before the content script starts (seeded), and after DOM mutations (observed).
- [ ] Popup toggle ON/OFF never deletes a pinned rule; hint shows when pinned; delete only in Options.
- [ ] Force-now defaults to `video` (both surfaces); non-http tab blocks with hint; unverified selector disables the actions; save-as-rule stores a pinned site-wide rule.
- [ ] `{host:'example.com', urlPattern:'https://*.example.com/*'}` matches subdomains; precedence picks the exact-host rule over a wildcard-host rule of any length.
- [x] `https://youtube.com` rejected with the canonical hint; stored pathless rules migrated to `/*` once, silently.
- [x] All gates green: lint, typecheck, test, build, e2e (7/7).

## 9. Risks / needs a human with real Chrome

- The relay boot inversion was proven deterministically (built MAIN bundle with no isolated host) but **not observed to flip** in the sandbox (120 probe + 6 youtube cold navs). After 1.1, watch real Chrome across sessions/reloads on a couple of sites for any residual absent-button case.
- Player-misbehaves mode (c) is not reproduced headless; the keep-alive `visibilitychange` suppression is by design. Needs a real gesture + audio session; parked as a future investigation.
- The Vite 8 `configLoader: 'native'` future-default warning remains non-blocking and untouched.