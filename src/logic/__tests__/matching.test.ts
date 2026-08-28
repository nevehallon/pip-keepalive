import type { AutoRule } from '../matching'
import { describe, expect, it } from 'vitest'
import {
  findWinningRule,
  matchesRule,
  matchesUrlPattern,
  nextRuleId,
  validateHost,
  validateUrlPattern,
} from '../matching'

function rule(overrides: Partial<AutoRule>): AutoRule {
  return {
    id: 1,
    host: 'example.com',
    enabled: true,
    ...overrides,
  }
}

describe('nextRuleId', () => {
  it('starts at 1 for an empty ruleset', () => {
    expect(nextRuleId([])).toBe(1)
  })

  it('is max existing id + 1', () => {
    expect(nextRuleId([rule({ id: 3 }), rule({ id: 7 })])).toBe(8)
  })
})

describe('validateHost', () => {
  it('accepts plain hostnames, lowercased', () => {
    expect(validateHost('Example.COM')).toBeNull()
    expect(validateHost('localhost')).toBeNull()
  })

  it('rejects empty, scheme, port and wildcards', () => {
    expect(validateHost('')).not.toBeNull()
    expect(validateHost('http://example.com')).not.toBeNull()
    expect(validateHost('example.com:8080')).not.toBeNull()
    expect(validateHost('*.example.com')).not.toBeNull()
  })
})

describe('validateUrlPattern', () => {
  it('accepts Chrome match patterns and empty (optional)', () => {
    expect(validateUrlPattern(undefined)).toBeNull()
    expect(validateUrlPattern('https://*.example.com/*')).toBeNull()
    expect(validateUrlPattern('*://example.com/*')).toBeNull()
    expect(validateUrlPattern('https://example.com')).toBeNull()
  })

  it('rejects non-patterns and unsupported schemes', () => {
    expect(validateUrlPattern('example.com')).not.toBeNull()
    expect(validateUrlPattern('ftp://example.com/')).not.toBeNull()
    expect(validateUrlPattern('https://exa*mple.com/')).not.toBeNull()
  })
})

describe('matchesUrlPattern', () => {
  it('matches scheme, host wildcard and path glob', () => {
    expect(matchesUrlPattern('https://*.example.com/*', 'https://www.example.com/video?x=1')).toBe(true)
    expect(matchesUrlPattern('https://*.example.com/*', 'https://example.com/')).toBe(true)
    expect(matchesUrlPattern('https://youtube.com/watch*', 'https://youtube.com/watch?v=abc')).toBe(true)
  })

  it('rejects wrong scheme, host or path', () => {
    expect(matchesUrlPattern('https://*.example.com/*', 'http://www.example.com/')).toBe(false)
    expect(matchesUrlPattern('https://*.example.com/*', 'https://other.org/')).toBe(false)
    expect(matchesUrlPattern('https://youtube.com/watch*', 'https://youtube.com/feed')).toBe(false)
  })
})

describe('matchesRule', () => {
  it('requires exact host and respects urlPattern and enabled', () => {
    expect(matchesRule(rule({ host: 'example.com' }), 'https://example.com/')).toBe(true)
    expect(matchesRule(rule({ host: 'example.com' }), 'https://other.com/')).toBe(false)
    expect(matchesRule(rule({ host: 'example.com', urlPattern: 'https://example.com/feed*' }), 'https://example.com/watch')).toBe(false)
    expect(matchesRule(rule({ enabled: false }), 'https://example.com/')).toBe(false)
  })
})

describe('findWinningRule', () => {
  const hostOnly = rule({ id: 1, host: 'example.com' })
  const pattern = rule({ id: 2, host: 'example.com', urlPattern: 'https://example.com/*' })
  const longerPattern = rule({ id: 3, host: 'example.com', urlPattern: 'https://example.com/videos/*' })

  it('returns null when nothing matches', () => {
    expect(findWinningRule([hostOnly], 'https://other.com/')).toBeNull()
  })

  it('prefers a urlPattern rule over a host-only rule', () => {
    expect(findWinningRule([hostOnly, pattern], 'https://example.com/')).toBe(pattern)
  })

  it('prefers a longer pattern over a shorter one', () => {
    expect(findWinningRule([pattern, longerPattern], 'https://example.com/videos/x')).toBe(longerPattern)
  })

  it('breaks ties to the lowest id', () => {
    const a = rule({ id: 5, host: 'example.com', urlPattern: 'https://example.com/*' })
    const b = rule({ id: 2, host: 'example.com', urlPattern: 'https://example.com/*' })
    expect(findWinningRule([a, b], 'https://example.com/')).toBe(b)
  })

  it('ignores disabled rules', () => {
    const disabled = rule({ id: 1, host: 'example.com', enabled: false })
    expect(findWinningRule([disabled, pattern], 'https://example.com/')).toBe(pattern)
  })
})
