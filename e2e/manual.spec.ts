import { expect, test } from './fixtures'

// Manual trigger surface (spec §9): C1 hover overlay, C3 force-now selector.
// Playwright locators cannot cross the (now open) extension shadow root, so
// observables are read via page.evaluate, which runs in the same world as the
// overlay. Clicks are real CDP mouse events so the button receives a trusted
// gesture (spec §9 C4).

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 6000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate())
      return true
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  return false
}

// Give the video a REAL decoded video track (a canvas MediaStream), so Chrome's
// internal pip-ready checks pass instead of the surface videoTracks property.
async function stubPipReadyVideo(page: import('@playwright/test').Page) {
  return page.evaluate(async () => {
    const video = document.querySelector('video') as HTMLVideoElement | null
    if (!video)
      return
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#336699'
    ctx.fillRect(0, 0, 128, 128)
    ctx.strokeStyle = '#ffffff'
    ctx.strokeRect(8, 8, 112, 112)
    video.muted = true
    video.removeAttribute('src')
    video.srcObject = canvas.captureStream(30)
    // The overlay's pip-ready heuristic reads videoTracks, which headless
    // Chrome leaves undefined here; the real PiP path still uses the actual
    // stream track underneath.
    Object.defineProperty(video, 'videoTracks', { value: [{ kind: 'video' }], configurable: true })
    await video.play()
  })
}

function overlayButtonState() {
  return (page: import('@playwright/test').Page) => page.evaluate(() => {
    const host = document.getElementById('pip-keepalive')
    const button = host?.shadowRoot?.querySelector('.pip-keepalive-btn')
    if (!button)
      return null
    const rect = button.getBoundingClientRect()
    const style = getComputedStyle(button)
    return {
      left: rect.left,
      top: rect.top,
      centerX: rect.left + rect.width / 2,
      centerY: rect.top + rect.height / 2,
      opacity: style.opacity,
      visibility: style.visibility,
      ariaLabel: button.getAttribute('aria-label'),
      ariaHidden: button.getAttribute('aria-hidden'),
    }
  })
}

test('hover overlay shows a pip-ready button at the video top-right and swallows the click', async ({ context, page, extensionId }) => {
  void context
  void extensionId
  const errors: string[] = []
  page.on('pageerror', error => errors.push(`PAGEERROR: ${error.message}`))

  await page.route('https://probe.invalid/', (route) => {
    void route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><html><body><video id="v" style="width:640px;height:360px" src="https://example.com/m.mp4"></video></body></html>',
    })
  })
  await page.goto('https://probe.invalid/')
  await page.waitForSelector('video')

  const supported = await page.evaluate(() => document.pictureInPictureEnabled)
  test.skip(!supported, 'PiP is not enabled in this browser')

  await stubPipReadyVideo(page)

  const buttonState = overlayButtonState()

  // Overlay bootstraps asynchronously (styling via the relay getUrl); hidden
  // buttons mount for any on-screen video even before it is pip-ready.
  expect(await waitFor(async () => (await buttonState(page)) !== null)).toBe(true)

  const hidden = await buttonState(page)
  expect(hidden!.visibility).toBe('hidden')
  expect(hidden!.ariaHidden).toBe('true')
  expect(hidden!.ariaLabel).toBe('Enter Picture-in-Picture')

  const geometry = await page.evaluate(() => {
    const video = document.querySelector('video')!.getBoundingClientRect()
    const button = document.getElementById('pip-keepalive')!.shadowRoot!.querySelector('.pip-keepalive-btn')!.getBoundingClientRect()
    return {
      expectedLeft: Math.round(video.right - 48 - 8),
      expectedTop: Math.round(video.top + 8),
      actualLeft: button.left,
      actualTop: button.top,
    }
  })
  expect(geometry.actualLeft).toBe(geometry.expectedLeft)
  expect(geometry.actualTop).toBe(geometry.expectedTop)

  // Hover the video → button fades in (150ms transition).
  await page.hover('#v')
  expect(await waitFor(async () => {
    const state = await buttonState(page)
    return state !== null && state.opacity === '1' && state.visibility === 'visible' && state.ariaHidden === 'false'
  })).toBe(true)

  // Pointer away → fades back out.
  await page.mouse.move(9999, 9999)
  expect(await waitFor(async () => {
    const state = await buttonState(page)
    return state !== null && state.visibility === 'hidden'
  })).toBe(true)

  // Real trusted click on the button → requestPictureInPicture(), whose
  // rejection (headless: not supported) is swallowed, never a page error.
  await page.hover('#v')
  expect(await waitFor(async () => (await buttonState(page))?.visibility === 'visible')).toBe(true)
  const revealed = await buttonState(page)
  await page.mouse.click(revealed!.centerX, revealed!.centerY)

  await page.waitForTimeout(300)
  expect(errors).toEqual([])
})

test('options force-now curries the gesture through executeScript (spec §9 C4)', async ({ context, page, extensionId }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(`PAGEERROR: ${error.message}`))

  await page.route('https://probe.invalid/', (route) => {
    void route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><html><body><video id="v" style="width:640px;height:360px" src="https://example.com/m.mp4"></video></body></html>',
    })
  })
  await page.goto('https://probe.invalid/')
  await page.waitForSelector('video')

  const supported = await page.evaluate(() => document.pictureInPictureEnabled)
  test.skip(!supported, 'PiP is not enabled in this browser')

  await stubPipReadyVideo(page)

  // Make the probe tab the active web tab so the extension page, which is
  // itself the active tab, can still target a real page for force-now.
  await page.bringToFront()
  await page.waitForTimeout(300)

  const options = await context.newPage()
  await options.goto(`chrome-extension://${extensionId}/dist/options/index.html`)

  await options.fill('#force-now-selector', '#v')
  await options.getByRole('button', { name: 'Force now' }).click()

  // Currying verified live (spec §9 C4): executeScript was called synchronously
  // inside the options page's trusted click, so the injected MAIN-world script
  // carries a user gesture. With one, PiP enters or is refused for an unrelated
  // reason ('not supported', headless); without, it refuses with
  // NotAllowedError → 'blocked'. Failure signals to rule out: blocked /
  // injection failure / no active tab / selector miss.
  await waitFor(async () => {
    const text = await options.evaluate(() => document.body.textContent ?? '')
    return /Entered Picture-in-Picture|Picture-in-Picture is not supported on this page/.test(text)
  }, 8000)
  const body = await options.evaluate(() => document.body.textContent ?? '')
  expect(body).not.toMatch(/blocked|Injection failed|No active tab|No element matches/)

  expect(errors).toEqual([])
})
