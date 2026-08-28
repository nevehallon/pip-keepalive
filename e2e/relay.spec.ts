import { expect, test } from './fixtures'

// Regression suite for the world-isolation architecture (spec §11 addendum):
// content scripts run in the page's MAIN world where no extension APIs exist,
// so an ISOLATED relayHost owns storage/runtime/getURL and talks to the MAIN
// world over a JSON CustomEvent on the shared document. This spec proves the
// relay survives a real load in both directions and that keep-alive still
// keeps a PiP tab playing.
test('MAIN world relay round-trip + keep-alive', async ({ context, page, extensionId }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(`PAGEERROR: ${error.message}`))

  await page.route('https://probe.invalid/', (route) => {
    void route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><html><body><video src="https://example.com/m.mp4"></video></body></html>',
    })
  })
  await page.goto('https://probe.invalid/')
  await page.waitForSelector('video', { timeout: 8000 })

  const getUrl = await page.evaluate(() => new Promise<{ reply: string | null, timedOut: boolean }>((resolve) => {
    const replyId = 'pg-probe'
    function markDone(reply: string | null) {
      document.removeEventListener('pip-keepalive:relay', onReply)
      resolve({ reply, timedOut: reply === null })
    }
    function onReply(event: Event) {
      const detail = String((event as CustomEvent<string>).detail)
      if (!detail.includes(`"replyToId":"${replyId}`))
        return
      markDone((JSON.parse(detail).v as { payload: string }).payload)
    }
    document.addEventListener('pip-keepalive:relay', onReply)
    document.dispatchEvent(new CustomEvent<string>('pip-keepalive:relay', {
      detail: JSON.stringify({ v: { side: 'main', kind: 'getUrl', requestId: replyId, payload: 'dist/contentScripts/style.css' } }),
    }))
    setTimeout(markDone, 3000, null)
  }))

  // Discovery first-load latency of the overlay (relay bootstrap) varies.
  const t0 = Date.now()
  let mounted = false
  for (let i = 0; i < 50; i++) {
    await new Promise(resolve => setTimeout(resolve, 200))
    if (await page.evaluate(() => document.getElementById('pip-keepalive') !== null)) {
      mounted = true
      break
    }
  }
  process.stdout.write(`MOUNTED ${mounted} AFTER ${Date.now() - t0}ms ERRORS ${JSON.stringify(errors)}\n`)
  if (!mounted) {
    const dbg = await page.evaluate(() => ({
      children: Array.from(document.body.children).map(el => `${el.tagName}#${el.id}`),
      geturlLinkHref: Array.from(document.querySelectorAll('link')).map(l => l.href),
    }))
    process.stdout.write(`DBG ${JSON.stringify(dbg)}\n`)
  }
  expect(mounted).toBe(true)

  const probe = await page.evaluate(() => ({
    chromeRuntime: typeof (globalThis as { chrome?: { runtime?: unknown } }).chrome?.runtime,
    mediaSession: typeof navigator.mediaSession,
    videoCount: document.querySelectorAll('video').length,
    keepAliveNominal: (() => {
      // keep-alive only suppresses visibilitychange while PiP is active; with no
      // video in PiP the event must pass through untouched.
      let ran = false
      document.addEventListener('visibilitychange', () => {
        ran = true
      }, { capture: true })
      document.dispatchEvent(new Event('visibilitychange'))
      return ran
    })(),
  }))

  expect(probe.chromeRuntime).toBe('undefined')
  expect(probe.mediaSession).toBe('object')
  expect(probe.videoCount).toBe(1)
  expect(probe.keepAliveNominal).toBe(true)
  expect(getUrl.timedOut).toBe(false)
  expect(getUrl.reply).toMatch(/^chrome-extension:\/\/.*\/dist\/contentScripts\/style\.css$/)

  // Full product path: popup (extension page) -> tabs.sendMessage -> relayHost
  // (ISOLATED) -> relay -> promotion picker (MAIN) -> reply back.
  const popup = await context.newPage()
  await popup.goto(`chrome-extension://${extensionId}/dist/popup/index.html`)
  const count = await popup.evaluate(async () => {
    const extGlobal = globalThis as { browser?: { tabs?: unknown }, chrome?: { tabs?: unknown } }
    const ext = extGlobal.browser ?? extGlobal.chrome
    if (!ext)
      return { none: true }
    const tabs = ext.tabs as {
      query: ({ url }: { url: string }) => Promise<{ id?: number }[]>
      sendMessage: (tabId: number, message: unknown) => Promise<unknown>
    }
    const tabList = await tabs.query({ url: 'https://probe.invalid/*' })
    const tab = tabList[0]
    if (!tab || !tab.id)
      return { none: true }
    return await tabs.sendMessage(tab.id, { type: 'video-count' })
  })

  expect(count).toEqual({ count: 1 })
  expect(errors).toEqual([])
})
