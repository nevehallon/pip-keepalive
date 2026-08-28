import { describe, expect, it } from 'vitest'
import { pickSteerTarget } from '../steering'

function makeVideos(n: number): HTMLVideoElement[] {
  return Array.from({ length: n }, () => document.createElement('video'))
}

const alwaysEligible = () => true
const rankOf = (map: Map<HTMLVideoElement, number>) => (video: HTMLVideoElement) => map.get(video) ?? 0

describe('pickSteerTarget', () => {
  it('returns null with no candidates', () => {
    expect(pickSteerTarget({ candidates: [], isEligible: alwaysEligible, playRank: () => 0 })).toBeNull()
  })

  it('skips ineligible candidates and keeps DOM order for never-played ties', () => {
    const [a, b, c] = makeVideos(3)
    expect(pickSteerTarget({ candidates: [a, b, c], isEligible: video => video !== b, playRank: () => 0 })).toBe(a)
  })

  it('prefers the most recently played video over DOM order', () => {
    const [a, b, c] = makeVideos(3)
    const recent = new Map<HTMLVideoElement, number>([[b, 1]])
    expect(pickSteerTarget({ candidates: [a, b, c], isEligible: alwaysEligible, playRank: rankOf(recent) })).toBe(b)
  })

  it('ranks by recency, not by registration order', () => {
    const [x, y] = makeVideos(2)
    const recent = new Map<HTMLVideoElement, number>([[y, 2], [x, 1]])
    expect(pickSteerTarget({ candidates: [x, y], isEligible: alwaysEligible, playRank: rankOf(recent) })).toBe(y)
  })

  it('returns null when no candidate is eligible', () => {
    const [a, b] = makeVideos(2)
    expect(pickSteerTarget({ candidates: [a, b], isEligible: () => false, playRank: () => 0 })).toBeNull()
  })

  it('pinned-target miss is a no-op', () => {
    const [a] = makeVideos(1)
    expect(pickSteerTarget({
      candidates: [a],
      isEligible: alwaysEligible,
      playRank: () => 0,
      pinned: { matched: false, video: null },
    })).toBeNull()
  })

  it('pinned target wins over the heuristic', () => {
    const [a, b] = makeVideos(2)
    expect(pickSteerTarget({
      candidates: [a, b],
      isEligible: alwaysEligible,
      playRank: () => 0,
      pinned: { matched: true, video: a },
    })).toBe(a)
  })

  it('pinned but ineligible video never falls back', () => {
    const [a, b] = makeVideos(2)
    expect(pickSteerTarget({
      candidates: [a, b],
      isEligible: video => video !== a,
      playRank: () => 0,
      pinned: { matched: true, video: a },
    })).toBeNull()
  })
})
