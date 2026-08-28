# Manual trigger surface

Type: grilling
Status: resolved
Blocked by: 02, 03

## Question

Decide the concrete manual UX the handoff spec will carry (charting Q6/Q7 gave the direction; ticket 03's UX-pattern research informs it):

- **Hover-overlay PiP button** (default path): when it appears (hover delay; only when `pictureInPictureEnabled` and the video is not already in PiP), positioning vs native controls, how it's mounted (Vue app injected from the content script — see ticket 02), click-handler gesture flow, and keyboard/focus accessibility.
- **Context-menu fallback**: a "PiP this video" item on video-element contexts, wired through the background entry (ticket 02); scope = video elements with `pictureInPictureEnabled`.
- **The query-selector path**: a "force PiP this selector" field (popup/options) that fires a manual PiP on the matched element now, and can optionally **save the selector into an auto-rule** as a pinned target.
- **Good-neighbor nuance**: does the hover button still show when the site already offers its own PiP? (resolve with ticket 03's findings)

Work with the user (load "grilling" and "domain-modeling" skills; "prototype" if it raises fidelity). Resolution: `## Answer`, then the handoff spec can carry this section verbatim.

## Facts gathered while claiming this ticket

Activation research (see [research/05-user-activation.md](../research/05-user-activation.md), findings from w3c/webextensions#919 + chromium `scripting_utils.cc` + Google's official extension source):

- `requestPictureInPicture()` needs a **transient user gesture in the page's frame**. The only extension-side way to manufacture one is **`chrome.scripting.executeScript` called synchronously inside a live extension gesture** (toolbar action click, command, context menu) — Chrome curries the gesture into the injected script at frame level (works in ISOLATED and MAIN worlds). Google's official extension does exactly this: `action.onClicked` → `executeScript` → injected IIFE calls `requestPictureInPicture()`.
- Messaging **does not** carry activation: popup/options button → `tabs.sendMessage` → content script → `requestPictureInPicture()` fails with `NotAllowedError`. No API transfers a popup click to page activation.
- A call made in-page inside a **trusted DOM `click` handler** (the hover-overlay button) is a genuine page gesture — no currying needed.
- Consequences for this ticket: overlay = in-page synchronous call; context-menu and force-now-selector = `executeScript` with a curried gesture; never route either through `sendMessage` to the content script.

## Answer

The manual trigger surface, all decisions locked (grilled, user confirmed all recommendations):

1. **`pip-ready` (manual applicability)** — new glossary term: `pictureInPictureEnabled` true, not already in PiP, no `disablePictureInPicture`, readyState ≥ HAVE_METADATA, has a video track. **Paused videos are pip-ready** (the click is the gesture; PiP shows the paused frame). Distinct from auto eligibility, which requires playing. Glossary updated.
2. **Hover-overlay button** (default path):
   - Reveal on **hover over the video OR keyboard-focus** (video or button), ~150ms fade. The button is a real tabbable `<button>` placed in the a11y tree on reveal (`:hover` + `:focus-visible`/`focus-within`), ARIA label "Enter Picture-in-Picture".
   - One Vue app per document (template pattern, ticket 02) owns an overlay layer; each button is body-appended, fixed, synced to its video's client-rect via rAF, **top-right of the video with a small inset**, never injected into the player DOM. Layer is `pointer-events: none`; only the button itself captures clicks — the extension never eats site clicks.
   - Videos below 64×36 CSS px get no button (thumbnail clutter).
   - Click handler calls `requestPictureInPicture()` **synchronously in the trusted click**; rejections swallowed.
   - When `document.pictureInPictureElement` is set the button hides; **no exit affordance in v1** (exit is the PiP window's own controls).
   - Tracking is separate from the steering candidate registry: its own pip-ready set via MutationObserver + rAF rect-sync, re-attaching on SPA route changes.
3. **Context menu** (fallback): background registers a `contexts: ['video']` item "Picture in Picture". `onClicked` → `scripting.executeScript` into `info.tabId` + `info.frameId` (curried gesture, frame-level, works in either world) injecting a function that matches the clicked video by `srcUrl`/`currentSrc` and calls `requestPictureInPicture()` synchronously. Chrome can't filter menu items by readyState → a non-pip-ready click rejects and is swallowed; **no fallback to another video**.
4. **Force-now selector field** (popup **and** options): "force PiP this selector now". Button runs `scripting.executeScript({ args: [selector] })` (curried gesture); injected fn: `querySelector`, if the matched element isn't a `<video>`, take the first descendant `<video>`; synchronous `requestPictureInPicture()`. No match or non-pip-ready → short error surfaced in the popup. A **"save as rule"** affordance beside the field creates an *enabled exact-host auto-rule pinned to that selector* (feeds 04's rule model and 06's editor).
5. **Good neighbor — overlay always shows**: the hover button appears on every pip-ready video in every frame; whether the site offers its own PiP is undetectable, so collisions are handled by **design** (pointer-events isolation, corner placement, compact size), not detection. No per-site suppression switch in v1. (Resolves the "site-with-own-PiP" fog bullet.)
6. **Activation wiring (implementation notes for the spec)**: in-page trusted click = real gesture, direct call. Extension-gesture paths (context menu; popup/options buttons) **must** route through `chrome.scripting.executeScript` called synchronously inside the live gesture (Chrome curries frame-level activation). **Never `tabs.sendMessage` → content → `requestPictureInPicture()`** (fails `NotAllowedError`). Verify at implementation time that a popup-button click curries into executeScript on the active tab (documented for action/command/context-menu; activeTab is granted by the action click that opened the popup); fallbacks if popup currying under-delivers: keep force-now in the options page, or bind it to a command/shortcut.

This section carries verbatim into the handoff spec. Sources: research/05-user-activation.md.