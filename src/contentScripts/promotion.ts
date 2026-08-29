import type { AutoRule } from '~/logic/matching'
import { watch } from 'vue'
import { findWinningRule } from '~/logic/matching'
import { pickSteerTarget } from '~/logic/steering'
import { whenDocumentElement } from './bootstrap'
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
// Re-checked at fire time, never cached.
function isEligible(video: HTMLVideoElement): boolean {
  return !video.paused
    && video !== document.pictureInPictureElement
    && !video.disablePictureInPicture
}

const { rules, dataReady } = useRelayRules()

// --- candidate registry: live set of <video> elements per document, kept in
// DOM-ish order by a MutationObserver (spec §8).
const registry: HTMLVideoElement[] = []
const tracked = new WeakSet<HTMLVideoElement>()
let playSeq = 0
const playRank = new WeakMap<HTMLVideoElement, number>()

function track(video: HTMLVideoElement) {
  if (tracked.has(video))
    return
  tracked.add(video)
  video.addEventListener('play', () => {
    playRank.set(video, ++playSeq)
  })
}

function collectVideos(node: Node, into: HTMLVideoElement[]) {
  if (node instanceof HTMLVideoElement) {
    into.push(node)
    return
  }
  if (node.nodeType === Node.ELEMENT_NODE)
    into.push(...Array.from((node as HTMLElement).querySelectorAll('video')))
}

function handleAdded(node: Node) {
  const added: HTMLVideoElement[] = []
  collectVideos(node, added)
  for (const video of added) {
    if (tracked.has(video))
      continue
    track(video)
    registry.push(video)
  }
}

function handleRemoved(node: Node) {
  const removed: HTMLVideoElement[] = []
  collectVideos(node, removed)
  for (const video of removed) {
    const index = registry.indexOf(video)
    if (index !== -1)
      registry.splice(index, 1)
  }
}

function byDomOrder(a: HTMLVideoElement, b: HTMLVideoElement) {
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

// --- pinned target (§8): the matched element, or its first <video> descendant
// (same convention as the force-now field, §9 C3). Matches nothing → miss.
function resolvePinned(rule: AutoRule): { matched: boolean, video: HTMLVideoElement | null } | undefined {
  if (!rule.targetSelector)
    return undefined
  const element = document.querySelector(rule.targetSelector)
  if (!element)
    return { matched: false, video: null }
  const video = element instanceof HTMLVideoElement ? element : element.querySelector('video')
  return { matched: true, video }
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
    playRank: video => playRank.get(video) ?? 0,
    pinned: resolvePinned(winning),
  })
  if (!target)
    return
  // Chrome grants the handler activation, so this is not a user gesture; the
  // auto path never consumes one (guard 4). requestPictureInPicture can still
  // reject (e.g. already entering) — swallowed.
  void target.requestPictureInPicture().catch(() => {})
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
