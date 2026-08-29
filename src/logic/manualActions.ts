// scripting.executeScript injections (spec §9 C2/C3). These functions are
// serialized into the target page and run in its world, so they MUST be
// self-contained: no imports, no module closures, no extension APIs — only
// what the page itself offers. They are referenced by name from the
// background (C2) and popup/options (C3) bundles; never import this module
// into a page-world script.

// C3 — force-now: resolve a selector to a <video> (the element itself, or its
// first descendant video), then request PiP. Called synchronously inside
// executeScript so the extension gesture curries in (spec §9 C4); the await
// only collects the outcome for the calling UI.
export async function requestPipForSelector(selector: string) {
  const element = document.querySelector(selector)
  const video = element instanceof HTMLVideoElement ? element : element?.querySelector?.('video') ?? null
  if (!video)
    return { ok: false, error: 'SELECTOR_NO_MATCH' }
  // Track presence is not measurable reliably — `videoTracks.length` is 0 on
  // many real HLS/MSE streams that Chrome still accepts into PiP — so it is
  // delegated to `requestPictureInPicture()` itself; its rejection (e.g.
  // InvalidStateError, NotSupportedError) surfaces the accurate message.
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
    return { ok: false, error: (reason as Error).name }
  }
}

// C2 — context menu: match the clicked video by its media URL. Strict match,
// no fallback to another video (spec §9 C2); a non-pip-ready video rejects
// and the rejection is swallowed.
export function requestPipBySrc(srcUrl: string | null) {
  const videos = Array.from(document.querySelectorAll('video'))
  const target = srcUrl
    ? videos.find(video => video.currentSrc === srcUrl || video.src === srcUrl)
    : undefined
  if (target)
    void target.requestPictureInPicture().catch(() => {})
}
