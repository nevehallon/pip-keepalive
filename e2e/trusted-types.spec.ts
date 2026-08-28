import { expect, test } from './fixtures'

// Regression for the youtube.com/tv crash: Vue 3.4's app.mount() cleared the
// mount container with `container.innerHTML = ""`, which page CSPs that enforce
// `require-trusted-types-for 'script'` block with a TrustedHTML TypeError. The
// overlay silently failed to mount. Vue 3.5.42 clears via textContent instead.
// These specs prove the overlay mounts with no page errors under the bare
// directive youtube.com/tv sends, and under the strictest `trusted-types 'none'`
// so we never depend on a Trusted Types policy being creatable.
//
// The CSP must arrive over a real HTTP response (see scripts/ready-server.mjs):
// a policy delivered via `route.fulfill` is not enforced on the document.
for (const path of ['/trusted-types', '/trusted-types-strict']) {
  test(`overlay mounts under ${path}`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(`PAGEERROR: ${error.message}`))

    const url = `http://localhost:3303${path}`
    await page.goto(url)
    await page.waitForSelector('video', { timeout: 8000 })

    // Version-agnostic proof that Trusted Types is actually enforced on the
    // document (older engine builds lack trustedTypes.isTypeEnforced): an empty
    // innerHTML assignment on a detached element must throw TrustedHTML.
    const enforced = await page.evaluate(() => {
      const d = document.createElement('div')
      try {
        d.innerHTML = ''
        return { enforcementThrows: false, errorKind: null }
      }
      catch (error) {
        return { enforcementThrows: true, errorKind: (error as Error).name }
      }
    })

    const t0 = Date.now()
    let mounted = false
    for (let i = 0; i < 80; i++) {
      await new Promise(resolve => setTimeout(resolve, 250))
      if (await page.evaluate(() => document.getElementById('pip-keepalive') !== null)) {
        mounted = true
        break
      }
    }
    process.stdout.write(`${path} MOUNTED ${mounted} AFTER ${Date.now() - t0}ms ERRORS ${JSON.stringify(errors)}\n`)
    if (!mounted) {
      const dbg = await page.evaluate(() => ({
        children: Array.from(document.body.children).map(el => `${el.tagName}#${el.id}`),
      }))
      process.stdout.write(`DBG ${JSON.stringify(dbg)}\n`)
    }

    expect(enforced.enforcementThrows).toBe(true)
    expect(enforced.errorKind).toBe('TypeError')
    expect(mounted).toBe(true)
    expect(errors).toEqual([])
  })
}
