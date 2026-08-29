import type { AutoRule } from '../matching'
import { describe, expect, it } from 'vitest'
import {
  canonicalizeRuleList,
  findWinningRule,
  matchesRule,
  matchesUrlPattern,
  nextRuleId,
  validateHost,
  validatePatternForRule,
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
    expect(validateUrlPattern('https://youtube.com/')).toBeNull()
    expect(validateUrlPattern('<all_urls>')).toBeNull()
  })

  it('rejects pathless patterns, citing the canonical whole-site form', () => {
    const error = validateUrlPattern('https://example.com')
    expect(error).not.toBeNull()
    expect(error).toContain('/*')
    expect(validateUrlPattern('https://youtube.com')).toContain('/*')
  })

  it('rejects non-patterns and unsupported schemes', () => {
    expect(validateUrlPattern('example.com')).not.toBeNull()
    expect(validateUrlPattern('ftp://example.com/')).not.toBeNull()
    expect(validateUrlPattern('https://exa*mple.com/')).not.toBeNull()
  })
})

describe('validatePatternForRule', () => {
  it('accepts pattern hosts within the rule host family', () => {
    expect(validatePatternForRule('https://example.com/*', 'example.com')).toBeNull()
    expect(validatePatternForRule('https://*.example.com/*', 'example.com')).toBeNull()
    expect(validatePatternForRule('https://*.sub.example.com/*', 'example.com')).toBeNull()
    expect(validatePatternForRule('https://*/*', 'example.com')).toBeNull()
    expect(validatePatternForRule('<all_urls>', 'example.com')).toBeNull()
    expect(validatePatternForRule(undefined, 'example.com')).toBeNull()
  })

  it('rejects pattern hosts outside the rule host family', () => {
    expect(validatePatternForRule('https://youtube.com/*', 'example.com')).not.toBeNull()
    expect(validatePatternForRule('https://*.youtube.com/*', 'example.com')).not.toBeNull()
  })

  it('rejects pathless patterns', () => {
    expect(validatePatternForRule('https://example.com', 'example.com')).toContain('/*')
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

  it('treats <all_urls> as a whole-web wildcard', () => {
    expect(matchesUrlPattern('<all_urls>', 'https://anything.org/deep/path?x=1')).toBe(true)
    expect(matchesUrlPattern('<all_urls>', 'http://127.0.0.1/')).toBe(true)
  })
})

describe('matchesRule', () => {
  it('requires exact host and respects urlPattern and enabled', () => {
    expect(matchesRule(rule({ host: 'example.com' }), 'https://example.com/')).toBe(true)
    expect(matchesRule(rule({ host: 'example.com' }), 'https://other.com/')).toBe(false)
    expect(matchesRule(rule({ host: 'example.com', urlPattern: 'https://example.com/feed*' }), 'https://example.com/watch')).toBe(false)
    expect(matchesRule(rule({ enabled: false }), 'https://example.com/')).toBe(false)
  })

  it('lets the pattern host decide matching within the domain family', () => {
    const wildcard = rule({ host: 'example.com', urlPattern: 'https://*.example.com/*' })
    expect(matchesRule(wildcard, 'https://sub.example.com/x')).toBe(true)
    expect(matchesRule(wildcard, 'https://example.com/x')).toBe(true)
    expect(matchesRule(wildcard, 'https://other.org/x')).toBe(false)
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

  it('host-class beats length and id: an exact-host pattern wins over a longer, lower-id wildcard-host pattern', () => {
    const wildcard = rule({ id: 1, host: 'example.com', urlPattern: 'https://*.example.com/v*' })
    const exact = rule({ id: 2, host: 'example.com', urlPattern: 'https://x.example.com/v' })
    expect(findWinningRule([wildcard, exact], 'https://x.example.com/v')).toBe(exact)
  })

  it('prefers a wildcard-subdomain pattern over a star-host pattern', () => {
    const wildcard = rule({ id: 3, host: 'example.com', urlPattern: 'https://*.example.com/*' })
    const star = rule({ id: 1, host: 'example.com', urlPattern: '<all_urls>' })
    const starScheme = rule({ id: 2, host: 'example.com', urlPattern: '*://*/*' })
    expect(findWinningRule([star, wildcard], 'https://sub.example.com/x')).toBe(wildcard)
    expect(findWinningRule([starScheme, wildcard], 'https://sub.example.com/x')).toBe(wildcard)
  })

  it('prefers the longer pattern within the same host class', () => {
    const shorter = rule({ id: 1, host: 'example.com', urlPattern: 'https://*.example.com/*' })
    const longer = rule({ id: 2, host: 'example.com', urlPattern: 'https://*.example.com/watch*' })
    expect(findWinningRule([shorter, longer], 'https://sub.example.com/watch')).toBe(longer)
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

describe('canonicalizeRuleList', () => {
  it('rewrites pathless patterns to the canonical /* form', () => {
    const list = [rule({ id: 1, host: 'example.com', urlPattern: 'https://youtube.com' })]
    expect(canonicalizeRuleList(list)[0].urlPattern).toBe('https://youtube.com/*')
  })

  it('leaves valid, root and absent patterns untouched', () => {
    const list = [
      rule({ id: 1, host: 'example.com' }),
      rule({ id: 2, host: 'example.com', urlPattern: 'https://example.com/*' }),
      rule({ id: 3, host: 'example.com', urlPattern: 'https://example.com/' }),
      rule({ id: 4, host: 'example.com', urlPattern: '<all_urls>' }),
    ]
    expect(canonicalizeRuleList(list)).toEqual(list)
  })

  it('is idempotent', () => {
    const list = [rule({ id: 1, host: 'example.com', urlPattern: 'https://youtube.com' })]
    const once = canonicalizeRuleList(list)
    expect(canonicalizeRuleList(once)).toEqual(once)
  })

  it('handles a mixed list, changing only pathless rules', () => {
    const list = [
      rule({ id: 1, host: 'example.com', urlPattern: 'https://a.com' }),
      rule({ id: 2, host: 'example.com', urlPattern: 'https://example.com/*' }),
      rule({ id: 3, host: 'example.com' }),
    ]
    const canonical = canonicalizeRuleList(list)
    expect(canonical[0].urlPattern).toBe('https://a.com/*')
    expect(canonical[1]).toBe(list[1])
    expect(canonical[2]).toBe(list[2])
  })

  it('canonicalized patterns still validate', () => {
    const list = [rule({ id: 1, host: 'example.com', urlPattern: 'https://example.com' })]
    const canonical = canonicalizeRuleList(list)[0].urlPattern!
    expect(canonical).toBe('https://example.com/*')
    expect(validateUrlPattern(canonical)).toBeNull()
    expect(validatePatternForRule(canonical, 'example.com')).toBeNull()
  })
})
