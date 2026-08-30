import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestPipBySrc } from '../manualActions'

// C2 — context menu promo by source URL. requestPipBySrc is page-world
// self-contained: pure DOM reads + HTMLVideoElement.requestPictureInPicture
// and the __pipKeepAlive.wrap seam. Strict match first, then — for MSE/stream
// players whose blob src never equals info.srcUrl — fall back to the
// currently-playing video and finally DOM order.

function makeVideo(src?: string): HTMLVideoElement {
  const video = document.createElement('video')
  if (src)
    video.src = src
  return video
}

// jsdom lacks HTMLVideoElement.requestPictureInPicture entirely; plant it on
// the prototype so the page-world code can call it and spyOn can watch it.
function ensureRequestMethod() {
  const proto = HTMLVideoElement.prototype as unknown as {
    requestPictureInPicture?: () => Promise<PictureInPictureWindow>
  }
  if (typeof proto.requestPictureInPicture !== 'function') {
    proto.requestPictureInPicture = vi.fn(() => Promise.resolve({} as PictureInPictureWindow))
  }
}

function stubRequest(behavior: 'accept' | 'reject-notrack' | 'reject-invalid') {
  ensureRequestMethod()
  if (behavior === 'accept') {
    return vi.spyOn(HTMLVideoElement.prototype, 'requestPictureInPicture')
      .mockResolvedValue({} as PictureInPictureWindow)
  }
  // Reject lazily via mockImplementation so the rejection is created only when
  // requestPictureInPicture() is actually called — letting the page code's
  // .catch attach in the same synchronous turn. Pre-rejecting the promise at
  // stub time leaks an unhandled rejection that vitest flags.
  const name = behavior === 'reject-invalid' ? 'InvalidStateError' : 'NotSupportedError'
  const error = Object.assign(new DOMException('boom', name))
  return vi.spyOn(HTMLVideoElement.prototype, 'requestPictureInPicture')
    .mockImplementation(() => Promise.reject(error))
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  // Drop the planted method so each test starts with a fresh prototype and a
  // zeroed call count (restoreAllMocks alone leaves the ensureRequestMethod
  // vi.fn in place, whose history accumulates across tests).
  delete (HTMLVideoElement.prototype as unknown as {
    requestPictureInPicture?: () => Promise<PictureInPictureWindow>
  }).requestPictureInPicture
})

describe('requestPipBySrc', () => {
  it('promotes the video whose currentSrc or src strictly matches the url', () => {
    document.body.innerHTML = ''
    const [other, matched] = [makeVideo('https://a/v.mp4'), makeVideo('https://b/v.mp4')]
    other.muted = true
    matched.muted = true
    document.body.append(other, matched)
    const req = stubRequest('accept')

    requestPipBySrc('https://b/v.mp4')

    expect(req).toHaveBeenCalledTimes(1)
    expect(req).toHaveBeenCalledWith()
    expect(req.mock.instances[0]).toBe(matched)
  })

  it('falls back to the playing video when the blob src never equals info.srcUrl', () => {
    document.body.innerHTML = ''
    // MSE-style: every video exposes a blob src that won't match the url.
    const [idle, playing] = [makeVideo('blob:https://x/1'), makeVideo('blob:https://x/2')]
    idle.muted = true
    playing.muted = true
    // jsdom can't truly play; simulate a playing video via getters.
    Object.defineProperty(playing, 'paused', { value: false })
    Object.defineProperty(playing, 'currentTime', { value: 10 })
    document.body.append(idle, playing)
    const req = stubRequest('accept')

    requestPipBySrc('https://x/videoplayback?actual')

    expect(req).toHaveBeenCalledTimes(1)
    expect(req.mock.instances[0]).toBe(playing)
  })

  it('falls back to the first video in DOM order when none is playing', () => {
    document.body.innerHTML = ''
    const [a, b] = [makeVideo('blob:https://x/1'), makeVideo('blob:https://x/2')]
    a.muted = true
    b.muted = true
    document.body.append(a, b)
    const req = stubRequest('accept')

    requestPipBySrc('https://x/videoplayback?actual')

    expect(req).toHaveBeenCalledTimes(1)
    expect(req.mock.instances[0]).toBe(a)
  })

  it('is a no-op when there are no videos at all', () => {
    document.body.innerHTML = ''
    const req = stubRequest('accept')
    expect(() => requestPipBySrc('https://x/v.mp4')).not.toThrow()
    expect(req).not.toHaveBeenCalled()
  })

  it('try-then-wraps on the "no video track" rejection', async () => {
    document.body.innerHTML = ''
    const video = makeVideo('blob:https://x/1')
    video.muted = true
    document.body.appendChild(video)
    // A trackless video: requestPictureInPicture rejects InvalidStateError on
    // the prototype (affects the source); give the wrapper an instance-level
    // override that resolves so promotion can proceed and be observed.
    stubRequest('reject-invalid')
    Object.defineProperty(video, 'readyState', { value: HTMLMediaElement.HAVE_METADATA })
    const wrapper = makeVideo('blob:https://wrapper/1')
    const wrapperReq = vi.fn().mockResolvedValue({} as unknown as PictureInPictureWindow)
    wrapper.requestPictureInPicture = wrapperReq
    const wrap = vi.fn().mockResolvedValue({ ok: true, wrapper })
    vi.stubGlobal('__pipKeepAlive', { wrap })

    requestPipBySrc('https://x/videoplayback?actual')
    await vi.waitFor(() => expect(wrap).toHaveBeenCalledWith(video))
    await vi.waitFor(() => expect(wrapperReq).toHaveBeenCalled())
  })

  it('does not wrap on a non-track rejection (NotSupportedError)', async () => {
    document.body.innerHTML = ''
    const video = makeVideo('blob:https://x/1')
    video.muted = true
    document.body.appendChild(video)
    stubRequest('reject-notrack')
    Object.defineProperty(video, 'readyState', { value: HTMLMediaElement.HAVE_METADATA })
    const wrap = vi.fn()
    vi.stubGlobal('__pipKeepAlive', { wrap })

    requestPipBySrc('https://x/videoplayback?actual')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(wrap).not.toHaveBeenCalled()
  })
})
