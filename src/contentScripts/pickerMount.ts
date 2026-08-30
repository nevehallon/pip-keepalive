import { createApp } from 'vue'

import { usePipPickerSingleton } from './pipPicker'
import { relayClient } from './relayClient'

// Feature D — dedicated picker mount, decoupled from the overlay's mount
// chain. The overlay (App.vue) only mounts after an asynchronous relay
// getUrl fetch + stylesheet settle + document.body readiness, so if the user
// invokes "Find Media to PiP" from the context menu before that finishes
// (heavy pages, right after load/reload), the picker's Vue instance wouldn't
// exist yet and the show-picker message would be received but never rendered.
// This module gives the picker its OWN shadow host + Vue instance, mounted the
// instant the MAIN content script boots (only waiting for document.body), so
// the picker is usable immediately and independently of the hover overlay.
//
// The picker lives inside a shadow root, so Vue's SFC <style> (which injects
// into document.head) can never reach it — the panel renders unstyled, which
// sites like YouTube Music subsequently squash (position:static, z auto).
// Mirror the overlay (index.ts): load the shared dist/contentScripts/style.css
// (which bundles .pip-picker) directly into the shadow root so the panel gets
// its fixed positioning + z-index and floats above the page.
import PickerView from './views/PickerView.vue'

const PICKER_HOST_ID = 'pip-keepalive-picker'

async function mountPickerHost() {
  try {
    const container = document.createElement('div')
    container.id = PICKER_HOST_ID
    const root = document.createElement('div')
    const styleEl = document.createElement('link')
    const shadowDOM = container.attachShadow?.({ mode: 'open' }) || container
    styleEl.setAttribute('rel', 'stylesheet')
    styleEl.setAttribute('href', await relayClient.sendRequest<string>('getUrl', 'dist/contentScripts/style.css', { timeoutMs: 400, retries: 4, retryDelayMs: 100 }))
    shadowDOM.appendChild(styleEl)
    await new Promise<void>((resolve) => {
      let done = false
      const settle = () => {
        if (!done) {
          done = true
          resolve()
        }
      }
      styleEl.onload = settle
      styleEl.onerror = settle
      setTimeout(settle, 1000)
    })
    shadowDOM.appendChild(root)
    document.body.appendChild(container)

    const app = createApp(PickerView)
    app.mount(root)

    // Keep the state refs alive for whoever also holds the singleton (the
    // serve('pickerShow') servant set at module load) — the mount itself does
    // not need to touch them beyond rendering the shared picker state.
    usePipPickerSingleton()
  }
  catch (err) {
    console.error('[pip-keepalive] picker mount', err)
  }
}

if (document.body) {
  void mountPickerHost().catch(err => console.error('[pip-keepalive] picker mount', err))
}
else {
  document.addEventListener('DOMContentLoaded', () => {
    void mountPickerHost().catch(err => console.error('[pip-keepalive] picker mount', err))
  }, { once: true })
}
