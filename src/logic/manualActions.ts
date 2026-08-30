// scripting.executeScript injections (spec §9 C2/C3). These functions are
// serialized into the target page and run in its world, so they MUST be
// self-contained: no imports, no module closures, no extension APIs — only
// what the page itself offers. They are referenced by name from the
// background (C2) and popup/options (C3) bundles; never import this module
// into a page-world script.

// C3 — force-now: resolve a selector to a media element (the element itself,
// or its first descending <video>/<audio>), then request PiP. Videos
// try-then-wrap on Chrome's "no video track" rejection (InvalidStateError);
// <audio> sources wrap directly. The cover wrapper comes from the MAIN bundle's
// engine via the page-global window.__pipKeepAlive seam. Called synchronously
// inside executeScript so the extension gesture curries in (spec §9 C4); the
// await only collects the outcome for the calling UI.
export async function requestPipForSelector(selector: string) {
  const element = document.querySelector(selector)
  const media = (element instanceof HTMLMediaElement
    ? element
    : element?.querySelector?.('video, audio')) as HTMLMediaElement | null
  if (!media)
    return { ok: false, error: 'SELECTOR_NO_MATCH' }
  const wrap = window.__pipKeepAlive?.wrap
  // Audio sources (and the engine's own wrappers, defensively) have no native
  // PiP path — wrap them via the engine's cover wrapper.
  if (media instanceof HTMLAudioElement || media.hasAttribute('data-pip-keep-alive-wrapper')) {
    if (!wrap)
      return { ok: false, error: 'WRAP_UNAVAILABLE' }
    const wrapped = await wrap(media)
    if (!wrapped.ok)
      return { ok: false, error: wrapped.error ?? 'WRAP_UNAVAILABLE' }
    try {
      if (wrapped.wrapper.paused)
        await wrapped.wrapper.play().catch(() => {})
      await wrapped.wrapper.requestPictureInPicture()
      return { ok: true }
    }
    catch (reason) {
      return { ok: false, error: (reason as Error).name }
    }
  }
  const video = media as HTMLVideoElement
  if (!document.pictureInPictureEnabled
    || video === document.pictureInPictureElement
    || video.disablePictureInPicture
    || video.readyState < HTMLMediaElement.HAVE_METADATA) {
    return { ok: false, error: 'The video is not pip-ready' }
  }
  try {
    await video.requestPictureInPicture()
    return { ok: true }
  }
  catch (reason) {
    console.error(reason)
    if (reason instanceof DOMException
      && reason.name === 'InvalidStateError'
      && video.readyState >= HTMLMediaElement.HAVE_METADATA
      && wrap) {
      // No video track — try-then-wrap (handoff-spec §3): give the source a
      // cover wrapper and promote that instead.
      const wrapped = await wrap(video)
      if (!wrapped.ok)
        return { ok: false, error: wrapped.error ?? 'WRAP_UNAVAILABLE' }
      try {
        if (wrapped.wrapper.paused)
          await wrapped.wrapper.play().catch(() => {})
        await wrapped.wrapper.requestPictureInPicture()
        return { ok: true }
      }
      catch (err) {
        return { ok: false, error: (err as Error).name }
      }
    }
    return { ok: false, error: (reason as Error).name }
  }
}

// C2 — context menu: match the clicked video by its media URL. Strict match
// first (spec §9 C2); when the URL can't identify an element — MSE/stream
// players expose a blob src, so info.srcUrl (the original playback URL) never
// equals it — fall back to the most-recently-played video and try-then-wrap,
// matching the overlay/picker behavior.
export function requestPipBySrc(srcUrl: string | null) {
  const videos = Array.from(document.querySelectorAll('video'))
  let target = srcUrl
    ? videos.find(video => video.currentSrc === srcUrl || video.src === srcUrl)
    : undefined
  // Strict match missed (blob/MSE src). Prefer the currently-playing video; a
  // tie or none falls back to the first in DOM order.
  if (!target) {
    target = videos.find(video => !video.paused && video.currentTime > 0)
      ?? videos[0]
  }
  if (!target)
    return
  const request = (el: HTMLVideoElement) => el.requestPictureInPicture()
    .catch((reason: unknown) => {
      // Track presence delegated to the platform: a "no video track" rejection
      // on a video with metadata means try-then-wrap (handoff-spec §3).
      if (reason instanceof DOMException
        && reason.name === 'InvalidStateError'
        && el.readyState >= HTMLMediaElement.HAVE_METADATA) {
        const wrap = window.__pipKeepAlive?.wrap
        if (!wrap)
          return
        void wrap(el).then((ok) => {
          if (ok.ok)
            return ok.wrapper.requestPictureInPicture().catch(() => {})
        }).catch(() => {})
      }
    })
  void request(target)
}
