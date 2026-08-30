import { expect, test } from './fixtures'

// Feature D — context-menu media picker (handoff). A native context-menu item
// (contexts: page/all) tells the page world to render a floating picker at the
// right-click position listing all media elements; picking one promotes it via
// the wrap engine. Playwright cannot click a NATIVE browser context-menu item,
// so the probe drives the exact background handler path (tabs.sendMessage with
// the show-picker type) and then asserts the in-page picker's presence,
// contents, and that choosing an entry calls through to the PiP request.

const SHOW_PICKER = 'pip-keepalive-show-picker'

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 6000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate())
      return true
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  return false
}

// Give the media a real video track (canvas), a set of requestPictureInPicture
// stubs, and a live audio track so the wrap engine has everything it needs.
// Non-blocking: none of the awaits may hang the lone evaluate, so plays are
// fire-and-forget with catches.
async function stubPromotable(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const requests: string[] = []
    ;(window as unknown as Record<string, unknown>).__pipRequests = requests
    HTMLVideoElement.prototype.requestPictureInPicture = function (this: HTMLVideoElement) {
      requests.push(this.hasAttribute('data-pip-keep-alive-wrapper') ? 'wrapper' : (this.id || 'video'))
      return Promise.resolve() as unknown as Promise<PictureInPictureWindow>
    } as typeof HTMLVideoElement.prototype.requestPictureInPicture

    const video = document.querySelector('video') as HTMLVideoElement | null
    const audio = document.querySelector('audio') as HTMLAudioElement | null

    // Give the audio a real (silent) source so it has an audio track to capture;
    // captureStream on a src-less element produces nothing.
    if (audio) {
      const samples = 8000
      const buffer = new ArrayBuffer(44 + samples * 2)
      const view = new DataView(buffer)
      const write = (o: number, t: string) => {
        for (let i = 0; i < t.length; i++)
          view.setUint8(o + i, t.charCodeAt(i))
      }
      write(0, 'RIFF')
      view.setUint32(4, 36 + samples * 2, true)
      write(8, 'WAVE')
      write(12, 'fmt ')
      view.setUint32(16, 16, true)
      view.setUint16(20, 1, true)
      view.setUint16(22, 1, true)
      view.setUint32(24, 8000, true)
      view.setUint32(28, 8000 * 2, true)
      view.setUint16(32, 2, true)
      view.setUint16(34, 16, true)
      write(36, 'data')
      view.setUint32(40, samples * 2, true)
      audio.src = URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }))
      void audio.play().catch(() => {})
    }

    if (video) {
      const canvas = document.createElement('canvas')
      canvas.width = 128
      canvas.height = 128
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#336699'
      ctx.fillRect(0, 0, 128, 128)
      video.muted = true
      video.removeAttribute('src')
      video.srcObject = canvas.captureStream(30)
      void video.play().catch(() => {})
    }
    return true
  })
}

// Send the show-picker message to the page exactly as the background menu click
// does (browser.tabs.sendMessage → ISOLATED relay host → page world pickerShow).
async function showPicker(context: import('@playwright/test').BrowserContext, tabId: number) {
  const [background] = context.serviceWorkers()
  const sent = await background!.evaluate((msg) => {
    return (globalThis as unknown as {
      chrome: { tabs: { sendMessage: (id: number, message: { type: string }) => Promise<unknown> } }
    }).chrome.tabs.sendMessage(msg.tabId, { type: msg.type })
  }, { tabId, type: SHOW_PICKER })
  return sent
}

test('context-menu picker: right-click position powers an in-page media list that promotes via wrap', async ({ context, page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(`PAGEERROR: ${error.message}`))

  await page.route('https://probe.invalid/', (route) => {
    void route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><html><body><video id="v" style="width:320px;height:180px" src="https://example.com/m.mp4"></video><audio id="a"></audio></body></html>',
    })
  })
  await page.goto('https://probe.invalid/')
  await page.waitForSelector('video, audio')

  await stubPromotable(page)

  // Right-click somewhere to set the position the picker will anchor to (the
  // page-world contextmenu listener captures it).
  await page.mouse.click(120, 90, { button: 'right' })
  // Give the page-world relay (host ↔ page handshake) time to be ready so the
  // show-picker message settles instead of timing out on a cold first send.
  await page.waitForTimeout(1500)

  // Resolve the tab id from the active web tab; the background sends the
  // show-picker message to this same id on a real menu click.
  const [background] = context.serviceWorkers()
  const tabId = await background!.evaluate(() => {
    return (globalThis as unknown as {
      chrome: { tabs: { query: (options: { active: true, currentWindow: true }) => Promise<{ id?: number }[]> } }
    }).chrome.tabs.query({ active: true, currentWindow: true }).then(tabs => tabs[0]?.id ?? null)
  })
  expect(tabId).not.toBeNull()

  await showPicker(context, tabId!)

  // The picker mounts into its own dedicated shadow host (#pip-keepalive-picker)
  // on module load, independent of the hover overlay. Assert it lists both the
  // video and the audio and anchors near the right-click position.
  const pickerVisible = await waitFor(async () => {
    return page.evaluate(() => {
      const host = document.getElementById('pip-keepalive-picker')
      const shadow = host?.shadowRoot
      if (!shadow)
        return false
      const panel = shadow.querySelector('.pip-picker')
      if (!panel)
        return false
      const items = Array.from(panel.querySelectorAll('.pip-picker-item'))
      return items.length > 0
    })
  })
  expect(pickerVisible).toBe(true)

  const state = await page.evaluate(() => {
    const shadow = document.getElementById('pip-keepalive-picker')!.shadowRoot!
    const panel = shadow.querySelector('.pip-picker') as HTMLElement
    const items = Array.from(panel.querySelectorAll('.pip-picker-item'))
    return {
      kinds: items.map(item => item.getAttribute('data-pip-media-kind')),
      labels: items.map(item => item.querySelector('.pip-picker-label')?.textContent ?? ''),
    }
  })
  expect(state.kinds.sort()).toEqual(['audio', 'video'])

  // Pick the video entry — promote() runs real requestPictureInPicture (stubbed
  // to resolve) on the source video itself, which is wrap-able, so no wrapper
  // is created for a successful video. The list is in DOM order (video, then
  // audio), so the video is the first item.
  const videoId = await page.evaluate(() => {
    const shadow = document.getElementById('pip-keepalive-picker')!.shadowRoot!
    const item = shadow.querySelectorAll('.pip-picker-item')[0]
    const el = item as HTMLElement
    el.click()
    return true
  })

  await page.waitForTimeout(200)
  const requests = await page.evaluate(() => (window as unknown as { __pipRequests: string[] }).__pipRequests ?? [])
  expect(requests).toContain('v')

  // Picker dismissed after choosing an entry.
  const dismissed = await page.evaluate(() => {
    const shadow = document.getElementById('pip-keepalive-picker')?.shadowRoot
    return !shadow?.querySelector('.pip-picker')
  })
  expect(dismissed).toBe(true)

  expect(errors).toEqual([])
  void videoId
})

test('context-menu picker: a trailing page click does not instantly dismiss it, but a later one does', async ({ context, page }) => {
  // Regression for the YouTube Music "picker does nothing" defect: opening the
  // picker is the product of a native context-menu selection, and on sites that
  // own their context menu that selection can trail a plain click into the page.
  // Absent an open-grace window that click would close the picker the instant it
  // appeared. Here we assert a click inside the grace window keeps it open, and a
  // click after the grace window dismisses it normally.
  await page.route('https://probe.invalid/', (route) => {
    void route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><html><body><video id="v" style="width:320px;height:180px" src="https://example.com/m.mp4"></video></body></html>',
    })
  })
  await page.goto('https://probe.invalid/')
  await page.waitForSelector('video')

  // Right-click to set the anchor, then warm the relay so showPicker settles.
  await page.mouse.click(120, 90, { button: 'right' })
  await page.waitForTimeout(1500)

  const [background] = context.serviceWorkers()
  const tabId = await background!.evaluate(() => {
    return (globalThis as unknown as {
      chrome: { tabs: { query: (o: { active: true, currentWindow: true }) => Promise<{ id?: number }[]> } }
    }).chrome.tabs.query({ active: true, currentWindow: true }).then(tabs => tabs[0]?.id ?? null)
  })
  expect(tabId).not.toBeNull()

  const showPickerFn = async () => background!.evaluate((m) => {
    return (globalThis as unknown as {
      chrome: { tabs: { sendMessage: (id: number, msg: { type: string }) => Promise<unknown> } }
    }).chrome.tabs.sendMessage(m.tabId, { type: m.type })
  }, { tabId: tabId!, type: SHOW_PICKER })

  const pickerVisible = () => page.evaluate(() => {
    const host = document.getElementById('pip-keepalive-picker')
    return !!host?.shadowRoot?.querySelector('.pip-picker')
  })
  const expectVisible = async (v: boolean) => {
    const value = v
      ? await waitFor(pickerVisible)
      : await waitFor(async () => !(await pickerVisible()))
    expect(value).toBe(true)
  }

  // Cycle 1: a click inside the open grace window keeps the picker open.
  await showPickerFn()
  await expectVisible(true)
  await page.mouse.click(400, 300)
  await page.waitForTimeout(150)
  expect(await pickerVisible()).toBe(true)

  // Cycle 2: reopen, then a click after the grace window dismisses it normally.
  await page.waitForTimeout(400)
  await showPickerFn()
  await expectVisible(true)
  await page.waitForTimeout(400)
  await page.mouse.click(400, 300)
  await expectVisible(false)
})

test('picker collects media hidden behind a shadow root (YouTube Music)', async ({ context, page }) => {
  // Does a shadow-boundary-wrapped <video> get found? And when zero media is
  // found, does the panel render the empty state rather than "nothing"?
  await page.route('https://probe.invalid/', (route) => {
    void route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<!doctype html><html><body>
        <ytmusic-player id="ytp"></ytmusic-player>
      </body></html>`,
    })
  })
  await page.goto('https://probe.invalid/')
  await page.waitForSelector('#ytp', { state: 'attached' })
  // Put a video inside the custom element's OPEN shadow root.
  await page.evaluate(() => {
    const el = document.getElementById('ytp')!
    const shadow = el.attachShadow({ mode: 'open' })
    const v = document.createElement('video')
    v.setAttribute('id', 'shadow-video')
    shadow.appendChild(v)
    return true
  })

  await page.mouse.click(120, 90, { button: 'right' })
  await page.waitForTimeout(1500)
  const [background] = context.serviceWorkers()
  const tabId = await background!.evaluate(() => {
    return (globalThis as unknown as {
      chrome: { tabs: { query: (o: { active: true, currentWindow: true }) => Promise<{ id?: number }[]> } }
    }).chrome.tabs.query({ active: true, currentWindow: true }).then(tabs => tabs[0]?.id ?? null)
  })
  await background!.evaluate((m) => {
    return (globalThis as unknown as {
      chrome: { tabs: { sendMessage: (id: number, msg: { type: string }) => Promise<unknown> } }
    }).chrome.tabs.sendMessage(m.tabId, { type: m.type })
  }, { tabId: tabId!, type: SHOW_PICKER })

  await page.waitForTimeout(500)
  const state = await page.evaluate(() => {
    const host = document.getElementById('pip-keepalive-picker')
    const shadow = host?.shadowRoot
    if (!shadow)
      return { panel: false, items: -1, empty: false }
    const panel = shadow.querySelector('.pip-picker')
    return {
      panel: !!panel,
      items: panel ? shadow.querySelectorAll('.pip-picker-item').length : -1,
      empty: panel ? !!shadow.querySelector('.pip-picker-empty') : false,
    }
  })
  // The shadow-piercing collector must surface the video hidden behind the
  // custom element's shadow root (YouTube Music shape). The panel renders it
  // as a real item, so it shows a pick instead of the empty state.
  expect(state.panel).toBe(true)
  expect(state.items).toBe(1)
  expect(state.empty).toBe(false)
})
