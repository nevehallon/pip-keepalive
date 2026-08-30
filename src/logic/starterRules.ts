import type { AutoRule } from './matching'
import { RULES_KEY } from './matching'

// Curated starter ruleset ("Option A"). A frozen, individually-verified list of
// hosts whose Picture-in-Picture needs the cover wrapper (trackless or muted
// MSE audio). Seeded into RULES_KEY once on first install only; from then on
// the user owns them like any other rule — edit, toggle or delete freely.
//
// Discipline: every entry must be explicitly verified against the real site
// (wrap() succeeds, DOM selector is stable) before it is added here. Do not
// guess at hosts — an unverified default actively breaks the out-of-the-box
// experience it is meant to fix. Append as new hosts are confirmed.
export type StarterRule = Omit<AutoRule, 'id'>

export const STARTER_RULES: StarterRule[] = [
  {
    host: 'music.youtube.com',
    urlPattern: 'https://music.youtube.com/*',
    enabled: true,
    // The single <video> on the page ('#movie_player video' is the same element
    // and more brittle to Google's DOM churn); the cover-wrap engine try-then-
    // wraps its trackless MSE stream at fire time.
    targetSelector: 'video',
  },
]

// Guarded seeding for a first install. Returns the id-assigned ruleset to write
// into RULES_KEY, or null when the user already has rules — never clobber a
// ruleset they built or explicitly emptied. Pure so it is unit-testable without
// touching the background module.
export function seedStarterRules(stored: Record<string, unknown>): AutoRule[] | null {
  const current = stored[RULES_KEY]
  if (Array.isArray(current) && current.length)
    return null
  return STARTER_RULES.map((rule, index) => ({ ...rule, id: index + 1 }))
}
