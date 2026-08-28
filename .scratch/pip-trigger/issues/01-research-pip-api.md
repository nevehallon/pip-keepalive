# PiP API constraints & the auto mechanism

Type: research
Status: resolved
Blocked by:

## Question

Pin down the facts the auto-rule timing decision waits on:

1. Does `requestPictureInPicture()` require a transient user gesture in Chrome? In Safari? Is there a carve-out when the video is **already playing** (the famous `play()`-promise / activation exception, or the "infinite play" case)?
2. What exactly does the `autopictureinpicture` attribute do: trigger conditions (tab hidden / tab switch, video playing, muted), gesture requirements, interaction with the site's own controls, and is it the only genuinely gesture-free auto path?
3. Do `document.pictureInPictureEnabled` and the `disablePictureInPicture` attribute gate auto invocation? As a good-neighbor extension that never fights `disablePictureInPicture`, what is the practical blast radius of that stance (auto-rules silently no-op)?
4. Firefox: confirm there is no published API (native always-on-top player instead), so the auto-timing options are Chrome/Safari-only.
5. What happens when `requestPictureInPicture()` rejects (NotSupportedError, user-denied permission, document not allowed) — what should fallback UX assume?

Resolve by loading the "research" skill. Attach the answer here as `## Answer` with sources. Unblocks the "Auto-rule model" grilling ticket (04).

## Answer

1. **Gesture**: `requestPictureInPicture()` requires a **transient user gesture** in both Chrome and Safari. There is **no carve-out** for playing/pending-play videos — the spec rejects `NotAllowedError` and consumes the activation when the window lacks transient activation. Only exception: if the video is *already* the PiP element, re-calling resolves with the existing window without activation. WebKit confirms `webkitSetPresentationMode()` is also gesture-gated. (w3c.github.io/picture-in-picture §4.1; MDN; WebKit#70525/#69524)
2. **`autopictureinpicture` NEVER SHIPPED** — the 2021 WD defined it (auto-enter on document-hidden, userActivationRequired=false, playingRequired, auto-exit on visible) but Chrome only ever had it behind a flag/PWA origin trial and **removed** it (chromium commit 7235257); it was deleted from the spec (WICG#216). WebKit keeps the IDL as a no-op. The zero-activation auto paths that *do* exist today are Chrome's browser-initiated auto-PiP via the `enterpictureinpicture` **media-session** action handler (Chrome 120 conferencing; 134 media playback needing Media Engagement threshold + per-site user approval; 142 browser-initiated on tab occlusion), which fires on tab switch without activation. (developer.chrome.com/blog/automatic-picture-in-picture-media-playback; MDN compat data PR#19408)
3. **Gatekeeping**: `document.pictureInPictureEnabled` is true only when PiP isn't disabled by pref/platform and the `picture-in-picture` Permissions-Policy is allowed. `disablePictureInPicture` requests the UA never suggest/auto-PiP the element; calling `requestPictureInPicture()` on such an element is legal but rejects `InvalidStateError`, and adding the attribute mid-PiP may auto-exit. Blast radius of good-neighbor: auto-rules silently no-op on sites that set it (Google's own extension just skips such videos).
4. **Firefox correction**: `requestPictureInPicture()` **now exists on Firefox desktop from FF 153** (API landed ~Apr 2026, reusing the native always-on-top player; bug 1463402 was resumed). Firefox currently ignores `disablePictureInPicture` by default. Firefox for Android still lacks it. vite-vitesse-webext supports `.xpi` builds too — so "Firefox out" is no longer forced by the API.
5. **Failures**: `NotSupportedError` (PiP disabled by pref/platform), `NotAllowedError` (no transient activation; policy denial surfaces as `SecurityError` in MDN), `InvalidStateError` (readyState HAVE_NOTHING, no video track, `disablePictureInPicture`, or window-association failure). **No `NoneError`.** Success resolves with `PictureInPictureWindow` (CSS-px width/height); exit fires `leavepictureinpicture`, nulls `pictureInPictureElement`, zeroes the window rect.