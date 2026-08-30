import { describe, expect, it } from 'vitest'
import { findWinningRule, RULES_KEY } from '../matching'
import { seedStarterRules, STARTER_RULES } from '../starterRules'

describe('starter ruleset', () => {
  it('carries a single, individually-verified YouTube Music rule', () => {
    expect(STARTER_RULES).toHaveLength(1)
    const [rule] = STARTER_RULES
    expect(rule).toMatchObject({
      host: 'music.youtube.com',
      enabled: true,
      targetSelector: 'video',
    })
  })

  it('assigns sequential ids and seeds into an empty ruleset', () => {
    const seeded = seedStarterRules({ [RULES_KEY]: [] })
    expect(seeded).not.toBeNull()
    expect(seeded!.map(rule => rule.id)).toEqual([1])
    // id order follows the curated list
    expect(seeded![0].targetSelector).toBe(STARTER_RULES[0].targetSelector)
  })

  it('respects an existing non-empty ruleset (never clobbers)', () => {
    const existing = [{ id: 99, host: 'example.com', enabled: true }]
    expect(seedStarterRules({ [RULES_KEY]: existing })).toBeNull()
  })

  it('respects a deliberately emptied ruleset too', () => {
    expect(seedStarterRules({})).not.toBeNull()
    expect(seedStarterRules({ [RULES_KEY]: undefined })).not.toBeNull()
  })
})

describe('starter rule wins for a YouTube Music URL', () => {
  it('findWinningRule selects the seeded music.youtube.com rule', () => {
    const rules = STARTER_RULES.map((rule, index) => ({ ...rule, id: index + 1 }))
    const url = 'https://music.youtube.com/watch?v=-ET_hrZ2gZM&list=RDAMVM7UgVqlakdAw'
    const winner = findWinningRule(rules, url)
    expect(winner).not.toBeNull()
    expect(winner!.host).toBe('music.youtube.com')
  })

  it('does not match a plain youtube.com URL', () => {
    const rules = STARTER_RULES.map((rule, index) => ({ ...rule, id: index + 1 }))
    expect(findWinningRule(rules, 'https://youtube.com/watch?v=abc')).toBeNull()
  })
})
