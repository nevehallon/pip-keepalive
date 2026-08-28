# Research: getting `requestPictureInPicture()` to work from a MV3 extension action/popup

Research date: 2026-08-28. Grounded in primary sources (Chromium source, developer.chrome.com, WICG/w3c issues, official Google extension source). Reviewed current Chrome (2024–2026, MV3). No code written.

Terminology note: `requestPictureInPicture()` is specified as gated on *transient user activation* of the page's relevant global/frame — spec: https://www.w3.org/TR/picture-in-picture/#dom-htmlvideoelement-requestpictureinpicture and step 7.1/7.2 consume-user-activation. Error text is "Must be handling a user gesture if there isn't already an element in Picture-in-Picture." (https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestPictureInPicture)

---

## Q1. Extension action/popup click → page activation

**Short answer: YES, but only through `chrome.scripting.executeScript` (or `tabs.executeScript` legacy), called *synchronously within a live extension user gesture* (the action onclick / keyboard-command handler). NO for arbitrary content-script messaging from the popup; NO for a popup button whose gesture is not curried to the page.**

Mechanism — "currying" of user gestures into injected scripts:

- Chrome curries a user gesture **directionally from the extension into the script it executes** via `scripting.executeScript()`. Authored/maintained statement (Chrome extensions team, @oliverdunk):
  > "We curry a user gesture in `executeScript` directionally from the extension -> executed script. So, if the extension calls `scripting.executeScript()` in response to a toolbar action click, the injected script will have a synthesized user gesture in the renderer."
  https://github.com/w3c/webextensions/issues/919

- Implemented in `chrome/browser/extensions/api/scripting/scripting_api.cc`:
  ```cpp
  user_gesture() ? blink::mojom::UserActivationOption::kActivate
                 : blink::mojom::UserActivationOption::kDoNotActivate
  ```
  https://chromium.googlesource.com/chromium/src/+/refs/tags/139.0.7258.131/extensions/browser/scripting_utils.cc
  The `user_gesture()` flag is set because the API call itself originated from an extension function executed during a user action (the `_execute_action` command / action click). The `kActivate` option is what makes the injected script run with user activation applied to the frame. (`extensions/browser/script_executor.cc` + the kActivate/NotifyUserActivation path in frame.mojom.)

- Because the synthesized activation is applied at the **frame/document level** (not merely a V8-world-local flag) the API that reads transient activation (PiP) succeeds **regardless of execution world** — ISOLATED (default) or MAIN. This is exactly why the official extension's `script.js`, run in the *default isolated world* via `executeScript({files:[...]})` (no `world` specified), still passes the check.

- This behavior is longstanding and is the documented, working pattern for "action click → do something activation-gated in the page." It is the same currying that has existed for MV2 `tabs.executeScript`.

What does NOT work:

- A button *inside the popup/options page* that calls `chrome.tabs.sendMessage`/`runtime.sendMessage` → content script → `requestPictureInPicture()`: **the popup's click is an extension-context gesture; messaging does not re-apply it as page-frame activation.** The content-script message handler runs with a synthesized gesture in the *isolated world messaging bindings*, not as page-frame transient activation. Widely reported failure:
  - "Chrome Extension: How to trigger PiP on tab switch ... background.js sends message to content.js ... content.js calls requestPictureInPicture()" → `Must be handling a user gesture` — https://groups.google.com/a/chromium.org/g/chromium-extensions/c/GMmuezjr2J4
  - Real-world recipe documenting exactly this failure and the workaround (inject direct DOM UI so the click is a *real page* gesture): https://github.com/Shakya47/pip-it-up/blob/5cc1e2e3935e80cffff0b0e0023e7ebeed66aafc/docs/recipes/chrome-extension.md
- A popup button that calls `executeScript` *asynchronously* after the gesture window closes also fails; the gesture must be live at the call.

State as of 2026: no general API that transfers a *popup* click's activation into page-frame activation exists. The only extension→page activation path is the executeScript currying (plus the `activeTab`/`_execute_action` host-permission grant). A WICG/w3c proposal to add an explicit synthetic-gesture API (`executeScript({userGesture:true})`) is being discussed but not shipped in Chrome: https://github.com/w3c/webextensions/issues/898 (2026 London F2F triage: "not ... tied to the scripting API, but we're on board with the idea of synthesizing a user gesture, in general").

Version thresholds: gesture currying into `executeScript` predates MV3 (it existed in `tabs.executeScript`). No new MV3-only threshold required; `executeScript` carries it in current releases.

---

## Q2. How Google's official extension does it

Source: https://github.com/GoogleChromeLabs/picture-in-picture-chrome-extension — two distinct paths.

### Manual path (toolbar click / Alt+P command)

`src/background.js`:
```js
chrome.action.onClicked.addListener((tab) => {
  chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
    files: ["script.js"],
  });
});
```
https://raw.githubusercontent.com/GoogleChromeLabs/picture-in-picture-chrome-extension/master/src/background.js

`src/manifest.json` registers the keyboard shortcut as `_execute_action` (`commands`: `_execute_action` → "Alt+P"), so the command and the toolbar click both route through `chrome.action.onClicked`. https://raw.githubusercontent.com/GoogleChromeLabs/picture-in-picture-chrome-extension/master/src/manifest.json

`src/script.js` — the actual `requestPictureInPicture()` call, wrapped in a top-level IIFE that runs **synchronously immediately upon injection**:
```js
(async () => {
  const video = findLargestPlayingVideo();
  if (!video) { return; }
  if (video.hasAttribute('__pip__')) {
    document.exitPictureInPicture();
    return;
  }
  await requestPictureInPicture(video);   // -> video.requestPictureInPicture()
})();
```
https://raw.githubusercontent.com/GoogleChromeLabs/picture-in-picture-chrome-extension/master/src/script.js

Key points:
- `requestPictureInPicture()` is invoked **in the page** but the injected script runs in the **default isolated world** (`executeScript` `files` with no `world` → ISOLATED; https://developer.chrome.com/docs/extensions/reference/api/scripting).
- It succeeds *because the executeScript injection was made from the action's `onClicked` handler*, so Chrome curries the action user gesture into the injected script (`kActivate`). This is NOT deprecated MV2 behavior, and it is NOT relying on the page "already" having activation; it is the live action-click gesture being synthesized on the frame at injection time.
- The IIFE calls `requestPictureInPicture()` synchronously (well, `await`ed immediately) in the same tick as injection, so the frame is still freshly activated. No `setTimeout`, no message round-trip, no re-dispatch.
- `allFrames: true` runs it in every frame; `findLargestPlayingVideo()` picks a target.

### Auto path (tab-switch)

`src/autoPip.js` is dynamically registered as a content script (background.js `chrome.scripting.registerContentScripts`, `runAt: document_start`) and uses the **media-session `enterpictureinpicture` action**, which is the *platform-sanctioned* way to PiP on tab-switch without a page gesture:
```js
navigator.mediaSession.setActionHandler("enterpictureinpicture", () => {
  const video = findLargestPlayingVideo();
  if (video) {
    video.requestPictureInPicture();
  }
});
```
https://raw.githubusercontent.com/GoogleChromeLabs/picture-in-picture-chrome-extension/master/src/autoPip.js
https://raw.githubusercontent.com/GoogleChromeLabs/picture-in-picture-chrome-extension/master/src/background.js

This is the modern, officially-supported mechanism (see Q3 / Chrome 134 note): the browser fires the `enterpictureinpicture` media-session action when the page becomes eligible (e.g. tab switched away), and inside that handler activation is granted:
- https://developer.chrome.com/blog/automatic-picture-in-picture-media-playback (Chrome 134+ desktop, MEDI-threshold / user setting gated)
- https://developer.chrome.com/blog/automatic-picture-in-picture
- https://github.com/WICG/document-picture-in-picture/issues/96 (Chrome 120 Canary flag `media-session-enter-picture-in-picture`; shipped broadly later)

So Google's manual toolbar path works via **gesture currying into `executeScript`**, and their automatic path works via the **`enterpictureinpicture` media-session action** (no extension gesture needed).

---

## Q3. Alternatives / gotchas for third parties

1. **Content-script messaging loses the extension gesture for the page.**
   `tabs.sendMessage`/`runtime.sendMessage` from the popup/background does curry gestures, but *into the receiving extension context (e.g. background `onMessage`, or an isolated-world handler)*, not into the **page frame's** transient activation. So a late `requestPictureInPicture()` in the content script still fails. (Chrome team comment on directionality: https://github.com/w3c/webextensions/issues/919; failing reproductions: the chromium-extensions thread https://groups.google.com/a/chromium.org/g/chromium-extensions/c/GMmuezjr2J4 and pip-it-up recipe.)

2. **The activation-gated call must complete synchronously within the gesture.**
   `requestPictureInPicture()` must be invoked while the frame still holds transient activation (about a second / consumed by other calls). `await`, `setTimeout`, an intermediate event dispatch, or any async round-trip before the call defeats it. Canonical report: https://github.com/muxinc/media-chrome/issues/1163 ("any asynchronous operations ... cause the browser to reject"); also confirmed by the "500ms works / 6000ms fails" experiment and the spec's `consume user activation` step.

3. **To get a *page-real* gesture (not a synthesized one), inject UI directly into the page DOM** and run `requestPictureInPicture()` synchronously inside its trusted `click` handler. This is the robust no-Curry-dependent alternative used by third parties and sidesteps both the messaging and world issues. (pip-it-up does exactly this.)

4. **`chrome.scripting.executeScript` with an injected `func` + `args` uses the same currying** as `files:[...]`; the same synchronous-within-gesture rule applies. The injected function is serialized and run as an IIFE, so anything needing page activation must be inside it and run in the same tick. https://developer.chrome.com/blog/crx-scripting-api

5. **`world` (ISOLATED vs MAIN) does not change whether activation is granted.** Both work for PiP because `kActivate` applies frame-level user activation; choose MAIN only when you need the page's own JS environment (which also subjects the injected code to the page CSP — https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts). Prefer ISOLATED for safety.

6. **`window.focus()` / focus hacks do not grant page transient activation.** User activation v2 ties activation to user interactions with the frame; programmatic focus does not synthesize it. (https://developer.chrome.com/blog/user-activation). Not a viable path.

7. **If there is already a `pictureInPictureElement`, no activation is required** (spec step: only when doc's PiP element is null do the transient-activation + consume steps run) — this is why a *second* PiP request on the same element can succeed without a gesture, and why the auto path's "switch back and forth" can appear to "work the first time."

8. **The popup/options click almost never legitimately satisfies page activation in modern Chrome.** A click that happens entirely inside an extension popup is an extension-context gesture. It can only reach the page through the executeScript currying (if the popup calls executeScript synchronously within that click) — but note `activeTab` is NOT granted by a popup button click (activeTab only fires for the action button / context menu / commands / omnibox): https://github.com/googlechrome/modern-web-guidance/blob/main/skills/chrome-extensions/SKILL.md. With `<all_urls>` host permissions you don't need activeTab, and executeScript still curries the gesture even from a popup click as long as it's the same gesture tick. However, a popup click's activation is *not* spread into page messaging recipients.

9. **Auto-PiP on hide:** the only no-gesture path is the `enterpictureinpicture` **media-session action** (Chrome 120+ flag; fully enabled for desktop media playback in Chrome 134+ with an MEDI threshold / user "Allow" setting). It lets the page fire `requestPictureInPicture()` (or Document PiP) when the tab is occluded/switched away. This is the supported way to do "auto PiP when leaving the tab" (the project's `pip-trigger` goal), not the `visibilitychange` hack. Sources: https://developer.chrome.com/blog/automatic-picture-in-picture-media-playback, https://developer.chrome.com/blog/automatic-picture-in-picture, https://github.com/WICG/document-picture-in-picture/issues/96, and it is precisely what Google's `autoPip.js` does.

10. **Firefox/Safari caveat (not Chrome):** Document PiP / PiP from extension contexts works inconsistently in Firefox (blocked in isolated worlds, fixed later; "Firefox simply crashes"); Chrome behaves correctly including from offscreen/background contexts per https://github.com/w3c/webextensions/issues/848. Relevant to cross-browser but not to the Chrome decision.

---

## Explicitly unverified

- **Exact Chromium milestone** that shipped/formalized `executeScript` gesture currying (it predates MV3 and predates my capacity to pin a single release number; I could confirm the *current* source + current behavior, and the maintainer's canonical explanation, but not a first-shipped-version number). If a hard version floor is needed, assume "all MV3-capable Chrome (88+)" and verify with a live build — plausible but not verified here.
- Precise lifetime/window of the synthesized activation for `requestPictureInPicture` beyond "within the same injection tick / ~1s transient activation" (spec-correct but not empirically re-measured today).
