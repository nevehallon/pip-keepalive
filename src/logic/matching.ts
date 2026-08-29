export const RULES_KEY = 'rules'

export interface AutoRule {
  id: number
  host: string
  urlPattern?: string
  enabled: boolean
  targetSelector?: string
}

const HOST_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/

export function normalizeHost(host: string): string {
  return host.trim().toLowerCase()
}

export function nextRuleId(rules: AutoRule[]): number {
  return rules.reduce((max, rule) => Math.max(max, rule.id), 0) + 1
}

// --- validation (per-field, used by the options editor) ---

export function validateHost(host: string): string | null {
  const value = normalizeHost(host)
  if (!value)
    return 'Host is required'
  if (!HOST_RE.test(value))
    return 'Plain hostname only — no scheme, port or wildcard (e.g. example.com)'
  return null
}

export interface MatchPattern {
  scheme: string
  host: string
  path: string
}

export function parseMatchPattern(pattern: string): MatchPattern | null {
  const separator = pattern.indexOf('://')
  if (separator === -1)
    return null
  const scheme = pattern.slice(0, separator).toLowerCase()
  const rest = pattern.slice(separator + 3)
  const slashIndex = rest.indexOf('/')
  const host = (slashIndex === -1 ? rest : rest.slice(0, slashIndex)).toLowerCase()
  const path = slashIndex === -1 ? '/' : rest.slice(slashIndex)
  if (!host || !path.startsWith('/'))
    return null
  return { scheme, host, path }
}

function isValidPatternHost(host: string): boolean {
  if (host === '*')
    return true
  const base = host.startsWith('*.') ? host.slice(2) : host
  return !base.includes('*') && (base === 'localhost' || HOST_RE.test(base))
}

function hasPatternPath(pattern: string): boolean {
  const separator = pattern.indexOf('://')
  if (separator === -1)
    return true
  return pattern.slice(separator + 3).includes('/')
}

export function validateUrlPattern(pattern: string | undefined): string | null {
  const value = pattern?.trim()
  if (!value)
    return null
  if (value === '<all_urls>')
    return null
  const parsed = parseMatchPattern(value)
  if (!parsed)
    return 'Not a valid Chrome match pattern (e.g. https://*.example.com/*)'
  if (parsed.scheme !== '*' && parsed.scheme !== 'http' && parsed.scheme !== 'https')
    return 'Use the http, https or * scheme'
  if (!isValidPatternHost(parsed.host))
    return 'Not a valid host in the match pattern (e.g. *.example.com)'
  if (!hasPatternPath(value))
    return 'path required — e.g. https://youtube.com/*'
  return null
}

export function validatePatternForRule(pattern: string | undefined, host: string): string | null {
  const fieldError = validateUrlPattern(pattern)
  if (fieldError)
    return fieldError
  if (!pattern)
    return null
  const parsed = parseMatchPattern(pattern.trim())
  if (!parsed || parsed.host === '*')
    return null
  const base = normalizeHost(parsed.host.startsWith('*.') ? parsed.host.slice(2) : parsed.host)
  const anchor = normalizeHost(host)
  if (base === anchor || base.endsWith(`.${anchor}`))
    return null
  return `Pattern host must be within ${anchor} (e.g. https://${anchor}/*)`
}

// --- matching (spec §5) ---

export function matchesUrlPattern(pattern: string, url: string): boolean {
  // <all_urls> is the whole-web wildcard: host-deciding by definition (spec
  // §5.1) and it has no '://' to parse, so short-circuit before parsing.
  if (pattern === '<all_urls>')
    return true
  const parsed = parseMatchPattern(pattern)
  if (!parsed)
    return false
  let target: URL
  try {
    target = new URL(url)
  }
  catch {
    return false
  }
  if (parsed.scheme !== '*' && target.protocol.replace(/:$/, '') !== parsed.scheme)
    return false
  const hostname = target.hostname.toLowerCase()
  if (parsed.host !== '*') {
    if (parsed.host.startsWith('*.')) {
      const suffix = parsed.host.slice(2)
      if (hostname !== suffix && !hostname.endsWith(`.${suffix}`))
        return false
    }
    else if (hostname !== parsed.host) {
      return false
    }
  }
  return matchPatternPathRegex(parsed.path).test(target.pathname + target.search)
}

function escapeRegExpChar(char: string): string {
  return /[.*+?^${}()|[\]\\]/.test(char) ? `\\${char}` : char
}

function matchPatternPathRegex(path: string): RegExp {
  let expression = ''
  for (const char of path) {
    if (char === '*')
      expression += '.*'
    else
      expression += escapeRegExpChar(char)
  }
  return new RegExp(`^${expression}$`)
}

export function matchesRule(rule: AutoRule, url: string): boolean {
  if (!rule.enabled)
    return false
  if (rule.urlPattern)
    return matchesUrlPattern(rule.urlPattern, url)
  let target: URL
  try {
    target = new URL(url)
  }
  catch {
    return false
  }
  return target.hostname.toLowerCase() === rule.host
}

const HOST_EXACT = 0
const HOST_WILDCARD = 1
const HOST_STAR = 2

function patternHostKind(pattern: string): number {
  const parsed = parseMatchPattern(pattern)
  if (!parsed || parsed.host === '*')
    return HOST_STAR
  if (parsed.host.includes('*.'))
    return HOST_WILDCARD
  return HOST_EXACT
}

function isMoreSpecific(a: AutoRule, b: AutoRule): boolean {
  const aHasPattern = a.urlPattern != null
  const bHasPattern = b.urlPattern != null
  if (aHasPattern && bHasPattern) {
    const aKind = patternHostKind(a.urlPattern!)
    const bKind = patternHostKind(b.urlPattern!)
    if (aKind !== bKind)
      return aKind < bKind
    if (a.urlPattern!.length !== b.urlPattern!.length)
      return a.urlPattern!.length > b.urlPattern!.length
  }
  else if (aHasPattern !== bHasPattern) {
    return aHasPattern
  }
  return a.id < b.id
}

export function findWinningRule(rules: AutoRule[], url: string): AutoRule | null {
  let winner: AutoRule | null = null
  for (const rule of rules) {
    if (!matchesRule(rule, url))
      continue
    if (!winner || isMoreSpecific(rule, winner))
      winner = rule
  }
  return winner
}

export function canonicalizeRuleList(rules: AutoRule[]): AutoRule[] {
  return rules.map((rule) => {
    const pattern = rule.urlPattern?.trim()
    if (pattern && !hasPatternPath(pattern))
      return { ...rule, urlPattern: `${pattern}/*` }
    return rule
  })
}
