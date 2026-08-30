import type { AutoRule } from '~/logic/matching'
import { watch } from 'vue'
import { findWinningRule } from '~/logic/matching'
import { pickSteerTarget } from '~/logic/steering'
import { whenDocumentElement } from './bootstrap'
import { wrap as coverWrap, isCoverWrapper } from './cover'
import { relayClient } from './relayClient'
import { useRelayRules } from './useRelayRules'

// Feature B — promotion (spec §8). Auto behavior is opt-in per site: when the
// topmost frame matches an enabled rule, we register the media-session
// `enterpictureinpicture` handler, which Chrome fires at tab-switch without a
// page gesture. Inside it we steer the promotion to an eligible candidate.
// Straight DOM/API work stays here; only the ruleset is relayed (ISOLATED).

const ENTER_PIP_ACTION = 'enterpictureinpicture' as MediaSessionAction

// --- eligibility (§8): playing, not already in PiP, no disablePictureInPicture.
// Track presence is delegated to Chrome's requestPictureInPicture() rejection —
// `videoTracks.length` reads 0 on many HLS/MSE streams Chrome still accepts.
// Re-checked at fire time, never cached. Audio sources are eligible by playing
// alone (audio→wrap handling happens at steer time).
function isEligible(media: HTMLMediaElement): boolean {
  return !media.paused
    && media !== document.pictureInPictureElement
    && (media instanceof HTMLVideoElement ? !media.disablePictureInPicture : true)
}

const { rules, dataReady } = useRelayRules()

// --- candidate registry: live set of media elements per document, kept in
// DOM-ish order by a MutationObserver (spec §8).
const registry: HTMLMediaElement[] = []
const tracked = new WeakSet<HTMLMediaElement>()
let playSeq = 0
const playRank = new WeakMap<HTMLMediaElement, number>()

function track(media: HTMLMediaElement) {
  if (tracked.has(media))
    return
  tracked.add(media)
  media.addEventListener('play', () => {
    playRank.set(media, ++playSeq)
  })
}

function collectMedia(node: Node, into: HTMLMediaElement[]) {
  if (node instanceof HTMLMediaElement) {
    if (!isCoverWrapper(node))
      into.push(node)
    return
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    const elements = Array.from((node as HTMLElement).querySelectorAll('video, audio'))
    if (elements.length > 0)
      into.push(...elements.filter((el): el is HTMLMediaElement => el instanceof HTMLMediaElement && !isCoverWrapper(el)))
  }
}

function handleAdded(node: Node) {
  const added: HTMLMediaElement[] = []
  collectMedia(node, added)
  for (const media of added) {
    if (tracked.has(media))
      continue
    track(media)
    registry.push(media)
  }
}

function handleRemoved(node: Node) {
  const removed: HTMLMediaElement[] = []
  collectMedia(node, removed)
  for (const media of removed) {
    const index = registry.indexOf(media)
    if (index !== -1)
      registry.splice(index, 1)
  }
}

function byDomOrder(a: HTMLMediaElement, b: HTMLMediaElement) {
  if (a === b)
    return 0
  return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
}

// Feature A-style guarded bootstrap (§1.2): seed existing videos first, then
// observe. Runs once document.documentElement exists so a top-level throw can't
// kill the whole MAIN bundle; re-seeding is safe (tracked WeakSet).
let started = false
function startPromotion() {
  if (started)
    return
  started = true
  handleAdded(document.documentElement)
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of Array.from(record.addedNodes))
        handleAdded(node)
      for (const node of Array.from(record.removedNodes))
        handleRemoved(node)
    }
  }).observe(document.documentElement, { childList: true, subtree: true })
}

whenDocumentElement(startPromotion)

// --- pinned target (§8): the matched element, or its first media descendant
// (same convention as the force-now field, §9 C3). Matches nothing, or only
// the engine's own wrapper, → miss.
function resolvePinned(rule: AutoRule): { matched: boolean, video: HTMLMediaElement | null } | undefined {
  if (!rule.targetSelector)
    return undefined
  const element = document.querySelector(rule.targetSelector)
  if (!element)
    return { matched: false, video: null }
  const media = element instanceof HTMLMediaElement ? element : element.querySelector('video, audio') as HTMLMediaElement | Element | null
  if (!media || (media instanceof HTMLMediaElement && isCoverWrapper(media)))
    return { matched: false, video: null }
  return { matched: true, video: media instanceof HTMLMediaElement ? media : null }
}

// --- steering at fire time: re-validates guards 1–4 on the current ruleset and
// picks the candidate by precedence; a no-op when nothing should happen.
function steer() {
  if (document.pictureInPictureElement)
    return
  const winning = findWinningRule(rules.value, location.href)
  if (!winning)
    return
  const target = pickSteerTarget({
    candidates: registry.slice().sort(byDomOrder),
    isEligible,
    playRank: media => playRank.get(media) ?? 0,
    pinned: resolvePinned(winning),
  })
  if (!target)
    return
  // Chrome grants the handler activation, so this is not a user gesture; the
  // auto path never consumes one (guard 4). Audio sources (and videos Chrome
  // rejects for having no video track) are wrapped by the cover engine and the
  // wrapper promoted instead, still inside this same handler tick.
  if (target instanceof HTMLAudioElement) {
    void coverWrap(target).then((wrapped) => {
      if (wrapped.ok)
        void wrapped.wrapper.requestPictureInPicture().catch(() => {})
    })
    return
  }
  const video = target as HTMLVideoElement
  void video.requestPictureInPicture().catch((reason: unknown) => {
    if (reason instanceof DOMException
      && reason.name === 'InvalidStateError'
      && video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      void coverWrap(video).then((wrapped) => {
        if (wrapped.ok)
          void wrapped.wrapper.requestPictureInPicture().catch(() => {})
      })
    }
  })
}

// --- handler lifecycle: register while an enabled rule matches, unregister
// otherwise. Re-evaluated when the ruleset changes so edits apply live. steer()
// re-checks rules + guards anyway, so an over-registered handler stays inert.
function updateHandler() {
  const matching = findWinningRule(rules.value, location.href)
  const session = navigator.mediaSession
  if (!session || !session.setActionHandler)
    return
  if (matching)
    session.setActionHandler(ENTER_PIP_ACTION, () => steer())
  else
    session.setActionHandler(ENTER_PIP_ACTION, null)
}

if (window.top === window) {
  void dataReady.then(() => updateHandler()).catch(err => console.error('[pip-keepalive]', err))
  watch(rules, () => updateHandler())
}

// The popup's video-count probe (§10) is answered in the page world too — any
// frame reply is fine, and the request only ever targets the tab's top frame.
relayClient.serve('runtimeMessage', (message) => {
  if (message && typeof message === 'object' && 'type' in message && message.type === 'video-count')
    return { count: document.querySelectorAll('video').length }
  return undefined
})
