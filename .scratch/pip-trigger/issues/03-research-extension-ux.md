# Existing PiP extension UX patterns

Type: research
Status: resolved
Blocked by:

## Question

How do existing extensions surface the manual PiP trigger, and what is observable about their usability? We chose "hover-overlay PiP button as the discoverable default + context-menu fallback" (charting Q6) — confirm or refine that against what's already shipped:

1. Google's official **Picture-in-Picture Extension** (Chrome Web Store): hover-overlay button behavior — when it appears, positioning, how it avoids clobbering site controls, handling of multiple videos and iframes.
2. Extensions that offer **per-site automation / config for PiP**: what rule/config shapes do they use (allow/deny lists, match patterns, toggles)?
3. **Context-menu** approaches to PiP, and any **pick-a-video** selection modes.
4. Known pitfalls from reviews/issues: button not appearing on custom players, sites blocking the extension (`disablePictureInPicture`), keyboard/focus accessibility, buttons surviving SPA navigation.

Resolve by loading the "research" skill. Attach the answer here as `## Answer` with sources. Unblocks the "Manual trigger surface" grilling ticket (05).

## Answer

1. **Google's official extension is NOT hover-overlay** — toolbar icon + `Alt+P`: injects into all frames, picks the **largest playing video** (filters `readyState==0` and `disablePictureInPicture==true`, sorts by rendered area), calls `requestPictureInPicture()` (toggles off if already PiP). `ResizeObserver` re-targets when the largest video changes. v1.14 ships **opt-in Chrome 134+ auto-PiP via a `MediaSession enterpictureinpicture` content script**. No overlay at all → never clobbers site UI. (chromewebstore…/hkgfoiooedgoejojocmhlaklaeopbecg; github.com/GoogleChromeLabs/picture-in-picture-chrome-extension)
2. **Per-site automation models**: domain match lists with `*.` subdomain wildcards (chrome-auto-pip's disabled-sites page; universal-pip-player blocklist), allow/deny black/white lists (Pip-Helper), per-site popup toggles keyed by hostname (PIP Anywhere), persisted via `chrome.storage.sync/local`. **Auto-PiP itself** (tab-switch or MediaSession promotion) requires Chrome 134+, per-site browser approval, unmuted+playing video, and it's constrained by an activation budget; conservation defaults = opt-in with conferencing domains pre-blocked. (github.com/apotenza92/chrome-auto-pip, github.com/Prasann62/universal-pip-player, github.com/gmh5225/Pip-Helper)
3. **Context-menu & selection modes**: page-level "Picture in Picture" context items auto-detecting a "most relevant" video exist (Sephyi/picture-in-picture); PiPer surgically injects a native-styled PiP button **inside** per-site player control bars. Selection favors a **picker over click-on-video**: multiple-pip shows a popup checklist of detected videos (thumbnails + metadata) for batch PiP; Pip-Helper adds `←/→` cycling; toolbar-driven extensions default to "largest playing video" with per-video hover buttons (Video PiP Shortcut) as the manual override. (github.com/Sephyi/picture-in-picture, github.com/n0bcode/multiple-picture-in-picture-chrome-extension, github.com/amarcu5/piper)
4. **Pitfalls**: custom players/Shadow DOM/DRM silently break selector- or button-based targeting (PiPifier vs Twitch no-op) — robust impls swallow Shadow DOM by patching `attachShadow` and use a **body-appended fixed button synced to the video rect via rAF** rather than injecting into the player. `disablePictureInPicture` (Netflix/Spotify) kills the native path — Google's ext just skips those videos. **Overlay collisions**: overlay buttons eat clicks meant for site UI (YouTube "Skip Ad" under the PiP toggle, FF bug 1777367) and hide under high player z-index. **Gesture/timing**: `requestPictureInPicture()` must run synchronously in a trusted event — async dispatch throws `NotAllowedError`; paused videos can't enter PiP so silent no-op buttons confuse. **A11y/SPA**: hover-only overlays are pointer-only (FF a11y bug 1546954) — add `:focus-visible`/`focus-within` + labels; SPA navigation breaks overlays unless a MutationObserver/URL-change watcher removes/re-attaches on route change. (github.com/argoappenzeller/PiPifier#24; bugzilla.mozilla.org/1777367/1546954; github.com/muxinc/media-chrome#1163; github.com/vidstack/player#1723)

**Implication for ticket 05**: hover-overlay + context-menu is viable, but must be a body-appended, rAF-rect-synced fixed button (not injected into the player), with click-capture vs ad-overlays, `disablePictureInPicture` respected or deliberately skipped, synchronous gesture-safe `requestPictureInPicture()`, keyboard-visible states, and MutationObserver/URL-change teardown for SPAs.