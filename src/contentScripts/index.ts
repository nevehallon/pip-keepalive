import { createApp } from 'vue'
import { setupApp } from '~/logic/common-setup'
import { relayClient } from './relayClient'
import App from './views/App.vue'
import './keepAlive'
import './promotion'

// This script runs in the page's MAIN world: no extension APIs exist here, and
// the polyfill even throws at import. Everything API-facing goes through the
// ISOLATED relay (relayHost.ts → relayClient).

async function mountOverlay() {
  const container = document.createElement('div')
  container.id = __NAME__
  const root = document.createElement('div')
  const styleEl = document.createElement('link')
  const shadowDOM = container.attachShadow?.({ mode: 'open' }) || container
  styleEl.setAttribute('rel', 'stylesheet')
  styleEl.setAttribute('href', await relayClient.sendRequest<string>('getUrl', 'dist/contentScripts/style.css'))
  shadowDOM.appendChild(styleEl)
  shadowDOM.appendChild(root)
  document.body.appendChild(container)
  const app = createApp(App)
  setupApp(app)
  app.mount(root)
}

if (document.body)
  void mountOverlay()
else
  document.addEventListener('DOMContentLoaded', () => void mountOverlay(), { once: true })
