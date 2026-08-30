// Feature cover-wrap engine (handoff-spec §2–§5). Runs in the page's MAIN
// world. Gives an audio source a video track so PiP accepts it: a canvas cover
// frame is captureStreamed, merged with the source's real audio, and played by
// a hidden "cover wrapper" <video> whose PiP play/pause mirrors the source.
//
// One engine per document, installed at module import (index.ts side-effect,
// like keepAlive/promotion). Exposes the page-global seam window.__pipKeepAlive
// for injected (executeScript) orchestrators, and direct exports for the
// in-bundle ones (promotion steer, hover overlay).

const COVER_WRAPPER_ATTR = 'data-pip-keep-alive-wrapper'
const FRAME_WIDTH = 320
const FRAME_HEIGHT = 180
const FRAME_FPS = 15
const REDRAW_MS = 180

// The animated placeholder canvas that supplies the wrapper's video track. The
// redraw loop is interval-driven (~5.5fps): requestAnimationFrame pauses in
// hidden tabs, and an undrawn canvas freezes captureStream.
class CoverFrame {
  private readonly canvas = document.createElement('canvas')
  private readonly timer: number
  private readonly tracks: MediaStreamTrack[] = []
  private tick = 0

  constructor() {
    this.canvas.width = FRAME_WIDTH
    this.canvas.height = FRAME_HEIGHT
    this.canvas.getContext('2d', { alpha: false })
    this.tracks.push(this.canvas.captureStream(FRAME_FPS).getVideoTracks()[0])
    this.draw()
    this.timer = window.setInterval(() => this.draw(), REDRAW_MS)
  }

  videoTrack(): MediaStreamTrack {
    return this.tracks[0]
  }

  private draw() {
    const ctx = this.canvas.getContext('2d')
    if (!ctx)
      return
    const phase = (this.tick++ / 14) % 1
    const gradient = ctx.createLinearGradient(0, 0, FRAME_WIDTH, FRAME_HEIGHT)
    gradient.addColorStop(0, '#15283c')
    gradient.addColorStop(1, `hsl(${215 + phase * 34}, 42%, ${26 + phase * 22}%)`)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, FRAME_WIDTH, FRAME_HEIGHT)
    ctx.beginPath()
    ctx.fillStyle = phase > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.08)'
    ctx.arc(FRAME_WIDTH * (0.25 + phase * 0.5), FRAME_HEIGHT * 0.42, 26 + phase * 14, 0, Math.PI * 2)
    ctx.fill()
  }

  dispose() {
    window.clearInterval(this.timer)
    for (const track of this.tracks)
      track.stop()
  }
}

interface CoverSession {
  source: HTMLMediaElement
  wrapper: HTMLVideoElement
  frame: CoverFrame
  stream: MediaStream
  applying: boolean
  inPip: boolean
  onPlayPause: (event: Event) => void
}

const sessions = new WeakMap<HTMLMediaElement, CoverSession>()
const byWrapper = new WeakMap<HTMLVideoElement, CoverSession>()
// Full list so a session's source can be inspected for DOM removal (WeakMap
// values are unreachable) and so mid-PiP sources stay strongly referenced.
const all: CoverSession[] = []
const pipped: HTMLMediaElement[] = []

export type CoverWrapResult
  = | { ok: true, wrapper: HTMLVideoElement }
    | { ok: false, error: PipKeepAliveWrapError }

export function isCoverWrapper(element: HTMLMediaElement): boolean {
  return element.hasAttribute(COVER_WRAPPER_ATTR)
}

function syncPlayState(session: CoverSession, from: HTMLMediaElement, to: HTMLMediaElement) {
  if (session.applying)
    return
  if (from.paused === to.paused)
    return
  session.applying = true
  const clear = () => {
    session.applying = false
  }
  if (from.paused) {
    to.pause()
    clear()
  }
  else {
    void to.play().then(clear, clear)
  }
}

// Mirrors play/pause across the source ↔ wrapper pair. One handler serves all
// four events; which side is `from` is read off the event target, and the
// owning session is looked up by target at fire time (avoids a self-reference
// at construction). The equality guard kills echo loops, the applying flag
// drowns same-tick storms.
function makePlayPauseHandler(): (event: Event) => void {
  return (event) => {
    const from = event.target as HTMLMediaElement
    const session = sessions.get(from) ?? (from instanceof HTMLVideoElement ? byWrapper.get(from) : undefined)
    if (!session)
      return
    const to = from === session.source ? session.wrapper : session.source
    if (from === to)
      return
    syncPlayState(session, from, to)
  }
}

function teardown(session: CoverSession) {
  const { source, wrapper, frame, stream, onPlayPause } = session
  // unlink relay listeners first
  source.removeEventListener('play', onPlayPause)
  source.removeEventListener('pause', onPlayPause)
  wrapper.removeEventListener('play', onPlayPause)
  wrapper.removeEventListener('pause', onPlayPause)
  // an orphaned (DOM-removed) source is no longer user-facing — stop it
  if (!source.isConnected)
    source.pause()
  // stop the cover frame / redraw timer, then revoke the merged stream
  frame.dispose()
  for (const track of stream.getTracks())
    track.stop()
  wrapper.srcObject = null
  wrapper.remove()
  // drop registry references
  const pipIndex = pipped.indexOf(source)
  if (pipIndex !== -1)
    pipped.splice(pipIndex, 1)
  const allIndex = all.indexOf(session)
  if (allIndex !== -1)
    all.splice(allIndex, 1)
  sessions.delete(source)
  byWrapper.delete(wrapper)
}

function sessionOf(target: EventTarget | null): CoverSession | null {
  const wrapper = target instanceof HTMLVideoElement ? byWrapper.get(target) : undefined
  return wrapper ?? null
}

// Engine-wide: entering PiP pins the source (strong ref — removing it mid-PiP
// would free it and can freeze the window); leaving tears the session down.
document.addEventListener('enterpictureinpicture', (event) => {
  const session = sessionOf(event.target)
  if (!session)
    return
  session.inPip = true
  if (!pipped.includes(session.source))
    pipped.push(session.source)
})

document.addEventListener('leavepictureinpicture', (event) => {
  const session = sessionOf(event.target)
  if (session)
    teardown(session)
})

// Engine-wide: a source removed from the DOM while it is NOT in PiP tears the
// session down (its listeners, wrapper, timer). Mid-PiP removal keeps the
// session alive until the user closes the window.
new MutationObserver(() => {
  for (const session of all.slice()) {
    if (!session.source.isConnected && !session.inPip)
      teardown(session)
  }
}).observe(document.documentElement, { childList: true, subtree: true })

function attach(session: CoverSession) {
  const { source, wrapper, onPlayPause } = session
  source.addEventListener('play', onPlayPause)
  source.addEventListener('pause', onPlayPause)
  wrapper.addEventListener('play', onPlayPause)
  wrapper.addEventListener('pause', onPlayPause)
}

// Resolves once the wrapper's stream is parsed enough that Chrome will accept
// requestPictureInPicture() (it rejects with InvalidStateError at HAVE_NOTHING).
// Bounded by a timeout so a throttled/starved stream never hangs the gesture.
function onceMetadata(wrapper: HTMLVideoElement, timeoutMs = 500): Promise<void> {
  if (wrapper.readyState >= HTMLMediaElement.HAVE_METADATA)
    return Promise.resolve()
  let timer = 0
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      wrapper.removeEventListener('loadedmetadata', finish)
      resolve()
    }
    timer = window.setTimeout(finish, timeoutMs)
    wrapper.addEventListener('loadedmetadata', finish, { once: true })
  })
}

// The public seam (window.__pipKeepAlive.wrap). Idempotent: an existing session
// is reused, and PiP can be re-requested on its wrapper. Async so the wrapper is
// ready (readyState ≥ HAVE_METADATA) before any caller fires requestPipe, which
// otherwise races the async stream parse and fails the first time (spec §3).
export async function wrap(source: HTMLMediaElement): Promise<CoverWrapResult> {
  if (isCoverWrapper(source))
    return { ok: false, error: 'WRAP_UNAVAILABLE' }
  const existing = sessions.get(source)
  if (existing) {
    await onceMetadata(existing.wrapper)
    if (existing.wrapper.paused && !source.paused)
      await existing.wrapper.play().catch(() => {})
    return { ok: true, wrapper: existing.wrapper }
  }
  if (typeof source.captureStream !== 'function')
    return { ok: false, error: 'NO_CAPTURE_SUPPORT' }
  const frame = new CoverFrame()
  // The audio track is read after the source has playback (research 01 §4): a
  // quiet/stopped element produces no track to capture.
  const audioTracks = source.captureStream().getAudioTracks()
  if (audioTracks.length === 0) {
    frame.dispose()
    return { ok: false, error: 'NO_AUDIO_TRACK' }
  }
  const stream = new MediaStream([frame.videoTrack(), ...audioTracks])
  const wrapper = document.createElement('video')
  wrapper.setAttribute(COVER_WRAPPER_ATTR, '')
  wrapper.width = FRAME_WIDTH
  wrapper.height = FRAME_HEIGHT
  wrapper.playsInline = true
  // Keep `muted` false (a muted output element silences its captured audio in
  // Chrome — bugs 40717757/40724189), but zero volume so the wrapper's copy of
  // the source's audio cannot duplicate it. The source stays the only audible
  // driver; the PiP window is a silent cover that controls it via the relay.
  wrapper.muted = false
  wrapper.volume = 0
  wrapper.srcObject = stream
  // Off-viewport but real-sized: display:none / 0×0 fails Chrome's minimum
  // visible-size gate; a fixed off-viewport offset passes it.
  Object.assign(wrapper.style, {
    position: 'fixed',
    left: '-9999px',
    top: '0',
    opacity: '0',
    pointerEvents: 'none',
  })
  ;(document.body ?? document.documentElement).appendChild(wrapper)

  const session: CoverSession = {
    source,
    wrapper,
    frame,
    stream,
    applying: false,
    inPip: false,
    onPlayPause: makePlayPauseHandler(),
  }

  sessions.set(source, session)
  byWrapper.set(wrapper, session)
  all.push(session)
  attach(session)

  if (!source.paused) {
    // Playing source: play the wrapper (this also drives the stream parse and
    // is what advances readyState to HAVE_METADATA for the PiP request).
    await wrapper.play().catch(() => {})
  }
  else if (navigator.userActivation?.isActive) {
    // Autoplay blessing (handoff-spec §2.7): inside the wrapping gesture, play
    // and immediately re-pause so later non-gesture PiP-button plays unlock.
    // The applying flag suppresses the play/pause relay so the briefly-playing
    // wrapper never turns a paused source on (mirror-at-wrap: paused→paused).
    session.applying = true
    void wrapper.play()
      .then(() => {
        if (source.paused)
          wrapper.pause()
      })
      .catch(() => {})
      .finally(() => {
        session.applying = false
      })
  }
  await onceMetadata(wrapper)
  return { ok: true, wrapper }
}

// Page-global seam for serialized orchestrators (force-now). Installed once;
// never clobbers a foreign object unless ours was removed.
const SEAM = '__pipKeepAlive'
const BRAND = Symbol.for('pip-keep-alive')
function installCoverSeam() {
  const api = { [BRAND]: true, wrap }
  const current = (window as unknown as Record<string, unknown>)[SEAM] as PipKeepAliveApi | undefined
  if (current && typeof current.wrap === 'function')
    return
  try {
    Object.defineProperty(window, SEAM, {
      value: api,
      configurable: true,
    })
  }
  catch {
    ;(window as unknown as Record<string, unknown>)[SEAM] = api
  }
}
installCoverSeam()
