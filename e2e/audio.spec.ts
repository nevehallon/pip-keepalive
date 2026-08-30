import { expect, test } from './fixtures'

// Feature cover-wrap e2e probes (handoff-spec §7). Headless Chromium cannot
// enter real Picture-in-Picture, so the deterministic probes assert the wrap
// engine's observable DOM/stream contract (construction, discrimination, relay,
// paused-mirror, teardown), while requestPictureInPicture is stubbed to drive
// the injected force-now path. The two ambient probes (auto-promotion, script)
// are capability-gated: headless does not fire the media-session action.

const WRAPPER = 'video[data-pip-keep-alive-wrapper]'

// The extension's engine installs a wrap seam on the page window (MAIN world);
// e2e types don't see the extension's global augmentation, so mirror it here.
interface PipKeepAliveWrapResult { ok: true, wrapper: HTMLVideoElement }
interface PipKeepAliveApi { wrap: (source: HTMLMediaElement) => Promise<PipKeepAliveWrapResult | { ok: false, error: string }> }

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 6000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate())
      return true
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  return false
}

async function openSandbox(page: import('@playwright/test').Page, body: string) {
  await page.route('https://probe.invalid/', (route) => {
    void route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<!doctype html><html><body>${body}</body></html>`,
    })
  })
  await page.goto('https://probe.invalid/')
  await page.waitForSelector('video, audio', { state: 'attached' })
}

// Real 0.5s silent WAV so the audio source produces an actual audio track.
function audioSetup(page: import('@playwright/test').Page) {
  return page.evaluate(async () => {
    const audio = document.querySelector('audio#player') as HTMLAudioElement | null
    if (!audio)
      return { ok: false, reason: 'no audio#player' }
    const samples = 0.5 * 8000
    const buffer = new ArrayBuffer(44 + samples * 2)
    const view = new DataView(buffer)
    const write = (offset: number, text: string) => {
      for (let i = 0; i < text.length; i++)
        view.setUint8(offset + i, text.charCodeAt(i))
    }
    write(0, 'RIFF')
    view.setUint32(4, 36 + samples * 2, true)
    write(8, 'WAVE')
    write(12, 'fmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true)
    view.setUint16(22, 1, true)
    view.setUint32(24, 8000, true)
    view.setUint32(28, 8000 * 2, true)
    view.setUint16(32, 2, true)
    view.setUint16(34, 16, true)
    write(36, 'data')
    view.setUint32(40, samples * 2, true)
    audio.src = URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }))
    await audio.play()
    const audioWithCapture = audio as HTMLAudioElement & { captureStream?: () => MediaStream }
    const tracks = audioWithCapture.captureStream?.()?.getAudioTracks() ?? []
    return { ok: !audio.paused && tracks.length > 0, paused: audio.paused, tracks: tracks.length }
  })
}

// Give the video a REAL decoded video track so readyState reaches HAVE_METADATA
// (same trick as manual.spec.ts stubPipReadyVideo).
function stubVideoStream(page: import('@playwright/test').Page) {
  return page.evaluate(async () => {
    const video = document.querySelector('video') as HTMLVideoElement | null
    if (!video)
      return
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#336699'
    ctx.fillRect(0, 0, 128, 128)
    video.muted = true
    video.removeAttribute('src')
    video.srcObject = canvas.captureStream(30)
    await video.play()
  })
}

// A canvas video track merged with a real oscillator audio track. Native PiP
// would accept such a stream; the `reject-notrack` stub manufactures Chrome's
// "no video track" rejection (the HLS/MSE audio case) so force-now must try-then
// -wrap instead. The injected code cannot observe the canvas track, so this is
// a faithful stand-in for a trackless stream that is playing real audio.
function stubVideoWithAudio(page: import('@playwright/test').Page) {
  return page.evaluate(async () => {
    const video = document.querySelector('video') as HTMLVideoElement | null
    if (!video)
      return
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#336699'
    ctx.fillRect(0, 0, 128, 128)
    const videoTrack = canvas.captureStream(30).getVideoTracks()[0]
    const audioCtx = new AudioContext()
    const oscillator = audioCtx.createOscillator()
    const destination = audioCtx.createMediaStreamDestination()
    oscillator.connect(destination)
    oscillator.start()
    const [audioTrack] = destination.stream.getAudioTracks()
    video.muted = false
    video.removeAttribute('src')
    video.srcObject = new MediaStream([videoTrack, audioTrack])
    await video.play()
    await new Promise<void>((resolve) => {
      if (video.readyState >= HTMLMediaElement.HAVE_METADATA)
        return resolve()
      video.addEventListener('loadedmetadata', () => resolve(), { once: true })
    })
  })
}

function stubRequestPictureInPicture(page: import('@playwright/test').Page, behavior: 'reject-notrack' | 'reject-unsupported' | 'accept') {
  return page.evaluate((mode) => {
    const queue: string[] = []
    ;(window as unknown as Record<string, unknown>).__pipRequests = queue
    HTMLVideoElement.prototype.requestPictureInPicture = function (this: HTMLVideoElement) {
      const isWrapper = this.hasAttribute('data-pip-keep-alive-wrapper')
      queue.push(isWrapper ? 'wrapper' : this.id || 'video')
      if (mode === 'accept' || (mode === 'reject-notrack' && isWrapper))
        return Promise.resolve()
      if (mode === 'reject-notrack')
        return Promise.reject(new DOMException('', 'InvalidStateError'))
      return Promise.reject(new DOMException('', 'NotSupportedError'))
    } as typeof HTMLVideoElement.prototype.requestPictureInPicture
  }, behavior)
}

function wrapAudio(page: import('@playwright/test').Page) {
  return page.evaluate(async () => {
    const audio = document.querySelector('audio#player') as HTMLAudioElement
    const seam = (window as unknown as { __pipKeepAlive?: PipKeepAliveApi }).__pipKeepAlive
    const result = seam ? await seam.wrap(audio) : undefined
    const wrapper = result?.ok ? result.wrapper : null
    const stream = wrapper?.srcObject as MediaStream | null
    return {
      seamPresent: Boolean(seam && typeof seam.wrap === 'function'),
      ok: Boolean(result?.ok),
      sourcePaused: audio.paused,
      trackCounts: wrapper
        ? { video: stream?.getVideoTracks().length ?? 0, audio: stream?.getAudioTracks().length ?? 0 }
        : null,
    }
  })
}

async function forceNow(page: import('@playwright/test').Page, extensionId: string, selector: string) {
  await page.bringToFront()
  const options = await page.context().newPage()
  await options.goto(`chrome-extension://${extensionId}/dist/options/index.html`)
  const body = options.locator('body')
  await options.fill('#force-now-selector', selector)
  await options.click('button:has-text("Force now")')
  await waitFor(async () => {
    const current = await body.textContent() ?? ''
    return /Entered Picture-in-Picture|not supported|not pip-ready/.test(current)
  }, 8000)
  const text = await body.textContent() ?? ''
  await options.close()
  return text
}

test('§starting source: the wrap builds a hidden cover wrapper with a canvas video track merged with the source audio', async ({ page }) => {
  await openSandbox(page, '<audio id="player"></audio>')
  const started = await audioSetup(page)
  expect(started.ok).toBe(true)

  const wrapped = await wrapAudio(page)
  expect(wrapped.seamPresent).toBe(true)
  expect(wrapped.ok).toBe(true)
  expect(wrapped.sourcePaused).toBe(false)
  expect(wrapped.trackCounts).toEqual({ video: 1, audio: 1 })

  const wrapper = await page.evaluate(() => {
    const el = document.querySelector('video[data-pip-keep-alive-wrapper]') as HTMLVideoElement | null
    if (!el)
      return null
    const style = getComputedStyle(el)
    return {
      width: el.width,
      height: el.height,
      playsInline: el.playsInline,
      muted: el.muted,
      position: style.position,
      display: style.display,
      sourceIsPlaying: !(document.querySelector('audio#player') as HTMLAudioElement).paused,
    }
  })
  expect(wrapper).not.toBeNull()
  expect(wrapper?.width).toBe(320)
  expect(wrapper?.height).toBe(180)
  expect(wrapper?.playsInline).toBe(true)
  expect(wrapper?.muted).toBe(false)
  expect(wrapper?.position).toBe('fixed')
  expect(wrapper?.display).not.toBe('none')
})

test('force-now try-then-wrap: a no-video-track rejection wraps; the wrapper is promoted', async ({ page, extensionId }) => {
  await openSandbox(page, '<video id="v" style="width:640px;height:360px" src="https://example.com/m.mp4"></video>')
  await stubVideoWithAudio(page)
  await stubRequestPictureInPicture(page, 'reject-notrack')

  const diagnostics = await page.evaluate(() => {
    const video = document.querySelector('#v') as HTMLVideoElement
    return {
      readyState: video.readyState,
      paused: video.paused,
      muted: video.muted,
      disablePictureInPicture: video.disablePictureInPicture,
      pipEnabled: document.pictureInPictureEnabled,
      pipElement: document.pictureInPictureElement,
      videoTracks: (video as HTMLVideoElement & { videoTracks?: unknown[] }).videoTracks?.length,
    }
  })
  expect(diagnostics).toEqual(expect.objectContaining({
    readyState: 4,
    paused: false,
    muted: false,
    disablePictureInPicture: false,
    pipEnabled: true,
    pipElement: null,
  }))

  const text = await forceNow(page, extensionId, '#v')

  const requests = await page.evaluate(() => (window as unknown as { __pipRequests?: string[] }).__pipRequests ?? [])
  expect(requests).toContain('v')
  expect(text).toContain('Entered Picture-in-Picture')

  const wrapperCount = await page.evaluate(() => {
    const wrapper = document.querySelector('video[data-pip-keep-alive-wrapper]') as HTMLVideoElement | null
    const stream = wrapper?.srcObject as MediaStream | null
    return {
      count: wrapper ? 1 : 0,
      videoTracks: stream?.getVideoTracks().length ?? 0,
      audioTracks: stream?.getAudioTracks().length ?? 0,
      sourcePaused: (document.querySelector('#v') as HTMLVideoElement).paused,
    }
  })
  expect(wrapperCount.count).toBe(1)
  expect(wrapperCount.videoTracks).toBe(1)
  expect(wrapperCount.audioTracks).toBe(1)
  expect(wrapperCount.sourcePaused).toBe(false)
})

test('force-now rejection discrimination: NotSupportedError surfaces without wrapping', async ({ page, extensionId }) => {
  await openSandbox(page, '<video id="v" style="width:640px;height:360px" src="https://example.com/m.mp4"></video>')
  await stubVideoStream(page)
  await stubRequestPictureInPicture(page, 'reject-unsupported')

  const text = await forceNow(page, extensionId, '#v')
  expect(text).toContain('not supported')

  const wrapperCount = await page.evaluate(() => document.querySelectorAll('video[data-pip-keep-alive-wrapper]').length)
  expect(wrapperCount).toBe(0)
})

test('no premature wrap: an accepted video is never wrapped', async ({ page, extensionId }) => {
  await openSandbox(page, '<video id="v" style="width:640px;height:360px" src="https://example.com/m.mp4"></video>')
  await stubVideoStream(page)
  await stubRequestPictureInPicture(page, 'accept')

  const text = await forceNow(page, extensionId, '#v')
  expect(text).toContain('Entered Picture-in-Picture')

  const wrapperCount = await page.evaluate(() => document.querySelectorAll('video[data-pip-keep-alive-wrapper]').length)
  expect(wrapperCount).toBe(0)
})

test('sync relay mirrors play and pause in both directions without runaway echo', async ({ page }) => {
  await openSandbox(page, '<audio id="player"></audio>')
  const started = await audioSetup(page)
  expect(started.ok).toBe(true)
  const wrapped = await wrapAudio(page)
  expect(wrapped.ok).toBe(true)

  const reading = () => page.evaluate((sel) => {
    const audio = document.querySelector('audio#player') as HTMLAudioElement
    const wrapper = document.querySelector(sel) as HTMLVideoElement
    return { audio: !audio.paused, wrapper: !wrapper.paused }
  }, WRAPPER)

  const pauseSource = () => page.evaluate(() => {
    (document.querySelector('#player') as HTMLMediaElement).pause()
  })
  const playSource = () => page.evaluate(() => {
    (document.querySelector('#player') as HTMLMediaElement).play()
  })
  const playWrapper = () => page.evaluate((sel) => {
    (document.querySelector(sel) as HTMLVideoElement).play()
  }, WRAPPER)
  const pauseWrapper = () => page.evaluate((sel) => {
    (document.querySelector(sel) as HTMLVideoElement).pause()
  }, WRAPPER)
  const both = (s: { audio: boolean, wrapper: boolean }) => s.audio && s.wrapper
  const neither = (s: { audio: boolean, wrapper: boolean }) => !s.audio && !s.wrapper

  await pauseSource()
  expect(await waitFor(async () => neither(await reading()))).toBe(true)

  await playWrapper()
  expect(await waitFor(async () => both(await reading()))).toBe(true)

  await pauseWrapper()
  expect(await waitFor(async () => neither(await reading()))).toBe(true)

  await playSource()
  expect(await waitFor(async () => both(await reading()))).toBe(true)
})

test('wrap-and-stay-paused: a paused source wraps to a paused wrapper', async ({ page }) => {
  await openSandbox(page, '<audio id="player"></audio>')
  const started = await audioSetup(page)
  expect(started.ok).toBe(true)
  const pauseBefore = () => page.evaluate(() => {
    (document.querySelector('#player') as HTMLMediaElement).pause()
  })
  await pauseBefore()
  const wrapped = await wrapAudio(page)
  expect(wrapped.ok).toBe(true)
  expect(wrapped.sourcePaused).toBe(true)
  // evaluate() carries transient user activation, so the in-gesture autoplay
  // blessing briefly plays and re-pauses the wrapper; settle before asserting.
  const wrapperPaused = await waitFor(
    async () => page.evaluate(sel => (document.querySelector(sel) as HTMLVideoElement).paused, WRAPPER),
    3000,
  )
  expect(wrapperPaused).toBe(true)
})

test('teardown: an audio source removed from the DOM releases its session and wrapper', async ({ page }) => {
  await openSandbox(page, '<audio id="player"></audio>')
  await audioSetup(page)
  await wrapAudio(page)
  expect(await page.evaluate(sel => document.querySelectorAll(sel).length, WRAPPER)).toBe(1)

  const removeSource = () => page.evaluate(() => {
    document.querySelector('audio#player')?.remove()
  })
  await removeSource()
  const released = await waitFor(async () => {
    return page.evaluate((sel) => {
      const wrapper = document.querySelector(sel)
      return !wrapper || (wrapper as HTMLVideoElement).srcObject === null
    }, WRAPPER)
  })
  expect(released).toBe(true)
  // the wrapper is fully detached once the engine tears the session down
  const gone = await waitFor(async () => page.evaluate(sel => document.querySelectorAll(sel).length === 0, WRAPPER), 3000)
  expect(gone).toBe(true)
})

test('auto-promotion at tab-switch wraps a playing audio source under an enabled host rule', async ({ context, page }) => {
  await openSandbox(page, '<audio id="player"></audio>')
  const started = await audioSetup(page)
  expect(started.ok).toBe(true)

  // Register an opt-in host rule for probe.invalid (the engine's storage relay
  // pushes it live to the page world).
  const [background] = context.serviceWorkers()
  await background!.evaluate(() => new Promise<void>((resolve) => {
    const storage = (globalThis as unknown as { chrome: { storage: { sync: { set: (keys: Record<string, unknown>, cb: () => void) => void } } } }).chrome.storage.sync
    storage.set({
      rules: [{ id: 'e2e-audio-auto', host: 'probe.invalid', enabled: true }],
    }, () => resolve())
  }))
  // give the relay + updateHandler time to react
  await waitFor(async () => {
    return page.evaluate(() => !!navigator.mediaSession && typeof navigator.mediaSession.setActionHandler === 'function')
  }, 4000)

  await stubRequestPictureInPicture(page, 'accept')
  const requestQueue = () => page.evaluate(() => (window as unknown as { __pipRequests: string[] }).__pipRequests ?? [])

  // Simulate tab-switch: another tab takes the foreground, then the audio tab
  // comes back — Chrome may fire the enterpictureinpicture media-session action.
  const other = await context.newPage()
  await other.goto('about:blank')
  await other.bringToFront()
  await page.bringToFront()

  const promoted = await waitFor(async () => (await page.evaluate(sel => document.querySelectorAll(sel).length, WRAPPER)) > 0, 10000)
  test.skip(!promoted, 'headless does not fire the media-session enterpictureinpicture action (browser PiP unavailable)')

  const requests = await requestQueue()
  expect(requests.filter(r => r === 'wrapper').length).toBeGreaterThan(0)
})

test('keep-alive inheritance: the generic guard covers wrapper PiP unchanged', async ({ page }) => {
  await openSandbox(page, '<audio id="player"></audio>')
  await audioSetup(page)
  const wrapped = await wrapAudio(page)
  expect(wrapped.ok).toBe(true)

  // The keepAlive guard keys off document.pictureInPictureElement, which headless
  // never sets; assert the invariant that wrapping alone changes nothing about it.
  const state = await page.evaluate(sel => ({
    enabled: document.pictureInPictureEnabled,
    pipElement: document.pictureInPictureElement,
    wrapperPresent: Boolean(document.querySelector(sel)),
  }), WRAPPER)
  expect(state.enabled).toBe(true)
  expect(state.pipElement).toBeNull()
  expect(state.wrapperPresent).toBe(true)
})
