import { shallowRef } from 'vue'

// Feature C1 — hover overlay button (spec §9). Runs in the page's world (no
// extension APIs, only DOM). Per document it tracks pip-ready <video>s and
// shows a fixed button at the video's top-right on hover or keyboard focus.
// The click is a genuine page gesture, so requestPictureInPicture() is called
// directly (spec §9 C4). Kept separate from the promotion candidate registry
// (§8): pip-ready admits paused videos and demands readyState ≥ HAVE_METADATA.

export interface PipButtonDesc {
  id: number
  video: HTMLVideoElement
  left: number
  top: number
  revealed: boolean
}

const MIN_WIDTH = 64
const MIN_HEIGHT = 36
const INSET = 8
const BUTTON_WIDTH = 48

type VideoWithTracks = HTMLVideoElement & { videoTracks?: { length: number } }

function hasVideoTrack(video: HTMLVideoElement): boolean {
  return ((video as VideoWithTracks).videoTracks?.length ?? 0) > 0
}

function isPipReady(video: HTMLVideoElement): boolean {
  return document.pictureInPictureEnabled
    && video.readyState >= HTMLMediaElement.HAVE_METADATA
    && !video.disablePictureInPicture
    && video !== document.pictureInPictureElement
    && hasVideoTrack(video)
}

const NONE: PipButtonDesc[] = []

export function usePipReadyOverlay() {
  const buttons = shallowRef<PipButtonDesc[]>(NONE)
  const all: HTMLVideoElement[] = []
  const tracked = new WeakSet<HTMLVideoElement>()
  const ids = new WeakMap<HTMLVideoElement, number>()
  let counter = 0
  const pointer = { x: -1, y: -1 }

  function addVideo(video: HTMLVideoElement) {
    if (tracked.has(video))
      return
    tracked.add(video)
    ids.set(video, counter++)
    all.push(video)
  }

  function collect(node: Node) {
    if (node instanceof HTMLVideoElement) {
      addVideo(node)
      return
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      for (const video of Array.from((node as HTMLElement).querySelectorAll('video')))
        addVideo(video)
    }
  }

  function removeFromAll(video: HTMLVideoElement) {
    const index = all.indexOf(video)
    if (index !== -1)
      all.splice(index, 1)
  }

  function removeNode(node: Node) {
    if (node instanceof HTMLVideoElement) {
      removeFromAll(node)
      return
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      for (const video of Array.from((node as HTMLElement).querySelectorAll('video')))
        removeFromAll(video)
    }
  }

  // Subtree watching absorbs SPA route changes that swap <video>s in and out.
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of Array.from(record.addedNodes))
        collect(node)
      for (const node of Array.from(record.removedNodes))
        removeNode(node)
    }
  }).observe(document.documentElement, { childList: true, subtree: true })

  collect(document.documentElement)

  function intersectsViewport(rect: DOMRect): boolean {
    return rect.left < window.innerWidth
      && rect.right > 0
      && rect.top < window.innerHeight
      && rect.bottom > 0
  }

  function revealState(video: HTMLVideoElement): boolean {
    const rect = video.getBoundingClientRect()
    if (rect.width < MIN_WIDTH || rect.height < MIN_HEIGHT)
      return false
    if (document.pictureInPictureElement)
      return false
    if (!isPipReady(video))
      return false
    const active = document.activeElement
    if (active === video)
      return true
    if (active instanceof HTMLButtonElement && active.dataset.pipKeepaliveId === String(ids.get(video)))
      return true
    return pointer.x >= rect.left && pointer.x <= rect.right
      && pointer.y >= rect.top && pointer.y <= rect.bottom
  }

  function sync() {
    const next: PipButtonDesc[] = []
    for (const video of all) {
      const rect = video.getBoundingClientRect()
      if (!intersectsViewport(rect))
        continue
      const revealed = revealState(video)
      next.push({
        id: ids.get(video)!,
        video,
        left: Math.round(rect.right - BUTTON_WIDTH - INSET),
        top: Math.round(rect.top + INSET),
        revealed,
      })
    }
    const current = buttons.value
    if (next.length !== current.length || next.some((button, index) => {
      const existing = current[index]
      return existing.id !== button.id
        || existing.left !== button.left
        || existing.top !== button.top
        || existing.revealed !== button.revealed
    })) {
      buttons.value = next
    }
  }

  const frame = () => {
    sync()
    requestAnimationFrame(frame)
  }

  document.addEventListener('pointermove', (event) => {
    pointer.x = event.clientX
    pointer.y = event.clientY
  }, { passive: true })
  document.addEventListener('pointerleave', () => {
    pointer.x = -1
    pointer.y = -1
  })

  requestAnimationFrame(frame)

  function enterPip(video: HTMLVideoElement) {
    try {
      void video.requestPictureInPicture().catch(() => {})
    }
    catch {
      // site/browser rejected synchronously (unsupported) — swallow
    }
  }

  return { buttons, enterPip }
}
