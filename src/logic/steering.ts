// Steering precedence at fire time (spec §8): pinned target → most-recently
// played → first in DOM. Pinning is strict: a pinned-target miss is a no-op,
// and a pinned but ineligible video never falls back to another one.
export interface SteeringInput {
  candidates: HTMLVideoElement[]
  isEligible: (video: HTMLVideoElement) => boolean
  playRank: (video: HTMLVideoElement) => number
  /** undefined = no pinned selector on the winning rule */
  pinned?: { matched: boolean, video: HTMLVideoElement | null }
}

export function pickSteerTarget(input: SteeringInput): HTMLVideoElement | null {
  if (input.pinned) {
    if (!input.pinned.matched)
      return null
    if (!input.pinned.video || !input.isEligible(input.pinned.video))
      return null
    return input.pinned.video
  }
  const eligible = input.candidates.filter(input.isEligible)
  // Stable sort: equal play ranks (never played) keep DOM order.
  eligible.sort((a, b) => input.playRank(b) - input.playRank(a))
  return eligible[0] ?? null
}
