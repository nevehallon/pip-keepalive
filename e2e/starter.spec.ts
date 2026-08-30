import { expect, test } from './fixtures'

// Starter ruleset seeding (Option A): a first install preloads the verified
// YouTube Music rule into RULES_KEY so the cover-wrap engine auto-promotes the
// site out of the box, with no manual rule. The persistent profile is fresh per
// test, so onInstalled 'install' fires when the service worker boots.

test('a fresh install seeds the curated YouTube Music rule into storage', async ({ context }) => {
  let [background] = context.serviceWorkers()
  if (!background)
    background = await context.waitForEvent('serviceworker')

  // onInstalled writes asynchronously; poll until the seeded rules land.
  const seeded = await background!.evaluate(() => new Promise<unknown>((resolve) => {
    const bg = globalThis as unknown as {
      chrome: { storage: { sync: { get: (keys: string, cb: (stored: Record<string, unknown>) => void) => void } } }
    }
    const deadline = Date.now() + 5000
    const tick = () => {
      bg.chrome.storage.sync.get('rules', (stored) => {
        if (Array.isArray(stored.rules) && stored.rules.length)
          return resolve(stored.rules)
        if (Date.now() > deadline)
          return resolve(stored.rules)
        setTimeout(tick, 150)
      })
    }
    tick()
  }))

  expect(Array.isArray(seeded)).toBe(true)
  const rules = seeded as Array<{ host: string, enabled: boolean, targetSelector?: string }>
  const music = rules.find(rule => rule.host === 'music.youtube.com')
  expect(music).toBeTruthy()
  expect(music!.enabled).toBe(true)
  expect(music!.targetSelector).toBe('video')
})
