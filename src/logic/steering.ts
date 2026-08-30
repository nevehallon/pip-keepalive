// Steering precedence at fire time (spec §8): pinned target → most-recently
// played → first in DOM. Pinning is strict: a pinned-target miss is a no-op,
// and a pinned but ineligible media element never falls back to another one.
// Candidates are media (videos and audio sources), per-feature eligibility.
export interface SteeringInput {
  candidates: HTMLMediaElement[]
  isEligible: (media: HTMLMediaElement) => boolean
  playRank: (media: HTMLMediaElement) => number
  /** undefined = no pinned selector on the winning rule */
  pinned?: { matched: boolean, video: HTMLMediaElement | null }
}

export function pickSteerTarget(input: SteeringInput): HTMLMediaElement | null {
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
