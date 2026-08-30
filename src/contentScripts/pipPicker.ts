import { ref, shallowRef } from 'vue'
import { wrap as coverWrap } from './cover'
import { relayClient } from './relayClient'

// Feature D — in-page media picker (context menu). A native context menu item
// (contexts: page/all) tells the page world to render a floating picker at the
// right-click position listing every media element, so users can promote media
// hidden behind site UI (e.g. YouTube Music) that the hover overlay can't
// reach. Proceeds by the same rules as force-now: <audio> wraps directly, a
// <video> try-then-wraps on the platform's "no video track" rejection.

export interface MediaPick {
  id: number
  media: HTMLMediaElement
  label: string
  kind: 'video' | 'audio'
}

// Last known right-click position, captured from the page-world contextmenu
// event (the native menu click itself delivers no coordinates to the page).
let lastX = 0
let lastY = 0

// Opening the picker is itself the product of a native context-menu item click,
// and on sites with a custom/persistent context menu that selection can trail a
// plain click into the page. That trailing click would otherwise dismiss the
// picker the instant it opens — a real "does nothing" on YouTube Music. Ignore
// click-dismissals inside a short grace window after opening (long enough to
// absorb the menu-selection click, brief enough that a later deliberate click
// still closes it).
const OPEN_GRACE_MS = 350
let openedAt = 0

interface SizeInfo {
  width?: number
  height?: number
  paused: boolean
  muted: boolean
}

function sizeOf(media: HTMLMediaElement): SizeInfo {
  if (media instanceof HTMLVideoElement) {
    const vw = media.videoWidth || media.width
    const vh = media.videoHeight || media.height
    return { width: vw || undefined, height: vh || undefined, paused: media.paused, muted: media.muted }
  }
  return { paused: media.paused, muted: media.muted }
}

// A terse, identifying label: kind + intrinsic size, plus live state markers so
// distinct elements (several of the same kind on one page) stay tellable.
export function describeMedia(media: HTMLMediaElement): string {
  const kind = media instanceof HTMLVideoElement ? 'video' : 'audio'
  const state = sizeOf(media)
  const parts: string[] = [kind]
  if (state.width && state.height)
    parts.push(`${state.width}×${state.height}`)
  if (state.muted)
    parts.push('muted')
  if (state.paused)
    parts.push('paused')
  return parts.join(' · ')
}

let pickCounter = 0

// Feature D collects media for sites like YouTube Music that keep their
// <video>/<audio> behind a #shadow-root boundary (a web-component page): a
// plain document.querySelectorAll('video, audio') sees only the light DOM and
// would find nothing. Recursively descend into every open shadowRoot so the
// picker lists media the hover overlay can't reach. Closed shadow roots are
// intentionally skipped (their internals are unreachable by design).
function collectAllMedia(root: Document | ShadowRoot = document): HTMLMediaElement[] {
  const media = Array.from(root.querySelectorAll('video, audio'))
    .filter((el): el is HTMLMediaElement => el instanceof HTMLMediaElement)
  for (const host of Array.from(root.querySelectorAll('*'))) {
    const shadow = host.shadowRoot
    if (shadow)
      media.push(...collectAllMedia(shadow))
  }
  return media
}

export function collectPicks(): MediaPick[] {
  const seen = new Set<HTMLMediaElement>()
  const result: MediaPick[] = []
  for (const element of collectAllMedia(document)) {
    if (element.hasAttribute('data-pip-keep-alive-wrapper'))
      continue
    if (seen.has(element))
      continue
    seen.add(element)
    result.push({ id: pickCounter++, media: element, label: describeMedia(element), kind: element instanceof HTMLVideoElement ? 'video' : 'audio' })
  }
  return result
}

// Pick-up date: promote the chosen element, honoring try-then-wrap for videos
// and direct wrap for audio (handoff-spec §3). The click is a real page gesture,
// so the request runs with trusted activation.
export function promote(media: HTMLMediaElement): Promise<void> {
  if (media instanceof HTMLAudioElement) {
    return coverWrap(media).then((wrapped) => {
      if (wrapped.ok)
        return wrapped.wrapper.requestPictureInPicture()
      return undefined
    }).then(() => undefined, () => {})
  }
  const video = media as HTMLVideoElement
  return video.requestPictureInPicture().catch((reason: unknown) => {
    if (reason instanceof DOMException
      && reason.name === 'InvalidStateError'
      && video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      return coverWrap(video).then((wrapped) => {
        if (wrapped.ok)
          return wrapped.wrapper.requestPictureInPicture()
        return undefined
      }).then(() => undefined, () => {})
    }
  }).then(() => undefined)
}

export function usePipPicker() {
  const visible = ref(false)
  const x = ref(0)
  const y = ref(0)
  const picks = shallowRef<MediaPick[]>([])

  // Decoupled from the Vue mount lifecycle: this registers the relay servant
  // and the page listeners as soon as the MAIN content script loads (module
  // top-level below), so a context-menu click right after document_start is
  // never dropped into a void while the overlay stylesheet/mount is still
  // booting (see index.ts mountOverlay).
  document.addEventListener('contextmenu', (event) => {
    lastX = event.clientX
    lastY = event.clientY
  }, true)

  relayClient.serve('pickerShow', () => {
    picks.value = collectPicks()
    x.value = lastX
    y.value = lastY
    visible.value = true
    openedAt = performance.now()
    return null
  })

  // Dismiss on ordinary page interaction: a left click, an Escape, or a scroll
  // dismisses the picker so it never lingers over content. A click on the panel
  // itself is consumed by the item's own handler (which then closes), so a
  // panel-targeted click must NOT be treated as an outside dismiss here.
  function close() {
    visible.value = false
    picks.value = []
  }

  document.addEventListener('click', (event) => {
    // A click that trails the context-menu selection that opened the picker
    // (common when a site owns the menu, e.g. YouTube Music) must not instantly
    // close it — ignore dismissals inside the open grace window.
    if (performance.now() - openedAt < OPEN_GRACE_MS)
      return
    // The picker lives inside a shadow root, so at document level event.target
    // is the shadow HOST, not the internal .pip-picker. composedPath() pierces
    // the boundary: if the click originated inside the panel, the item's own
    // Vue handler does the pick and the close — never treat it as an outside
    // dismiss.
    const inside = event.composedPath().some(
      node => node instanceof Element && node.classList.contains('pip-picker'),
    )
    if (inside)
      return
    close()
  }, true)
  document.addEventListener('scroll', close, true)
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape')
      close()
  }, true)

  function pick(id: number) {
    const entry = picks.value.find(p => p.id === id)
    close()
    if (entry)
      void promote(entry.media)
  }

  return { visible, x, y, picks, pick, close }
}

// Singleton: register the picker servant and listeners once at module load so
// it is live the instant the MAIN content script boots — independent of the
// overlay's Vue mount / stylesheet fetch. PickerView reuses the same instance.
let pickerApi: ReturnType<typeof usePipPicker> | null = null

export function usePipPickerSingleton(): ReturnType<typeof usePipPicker> {
  if (!pickerApi)
    pickerApi = usePipPicker()
  return pickerApi
}

usePipPickerSingleton()
