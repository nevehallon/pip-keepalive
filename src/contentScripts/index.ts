import { createApp } from 'vue'
import { setupApp } from '~/logic/common-setup'
import { relayClient } from './relayClient'
import App from './views/App.vue'
import './cover'
import './keepAlive'
import './pickerMount'
import './promotion'

// This script runs in the page's MAIN world: no extension APIs exist here, and
// the polyfill even throws at import. Everything API-facing goes through the
// ISOLATED relay (relayHost.ts → relayClient).

async function mountOverlay() {
  try {
    const container = document.createElement('div')
    container.id = __NAME__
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
    const app = createApp(App)
    setupApp(app)
    app.mount(root)
  }
  catch (err) {
    console.error('[pip-keepalive]', err)
  }
}

if (document.body)
  void mountOverlay().catch(err => console.error('[pip-keepalive]', err))
else
  document.addEventListener('DOMContentLoaded', () => void mountOverlay().catch(err => console.error('[pip-keepalive]', err)), { once: true })
