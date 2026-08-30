import { createRelay } from '~/logic/relay'

// ISOLATED-world host: owns the extension APIs the MAIN world cannot reach and
// relays them over the shared document. Runs in every frame at document_start,
// before the MAIN script, so the channel is ready when the page world starts.
const relay = createRelay('isolated')

relay.serve('get', async (key) => {
  const data = await browser.storage.sync.get(String(key ?? '')) as Record<string, unknown>
  return data[String(key ?? '')] ?? null
})

relay.serve('set', async (payload) => {
  const { key, value } = payload as { key: string, value?: unknown }
  if (value == null)
    await browser.storage.sync.remove(key)
  else
    await browser.storage.sync.set({ [key]: value })
  return null
})

relay.serve('getUrl', async (path) => {
  return browser.runtime.getURL(String(path ?? ''))
})

// Runtime messages (e.g. the popup's video-count probe) are answered by the
// page world; the host forwards and returns the reply as the response. The
// in-page media picker command is routed to its own relay kind so it can have
// a dedicated MAIN-world servant without colliding with the generic
// 'runtimeMessage' handler that answers video-count.
browser.runtime.onMessage.addListener((message: unknown) => {
  const kind = (message as { type?: unknown } | null)?.type === 'pip-keepalive-show-picker'
    ? 'pickerShow'
    : 'runtimeMessage'
  const result = relay.sendRequest<unknown>(kind, message)
  return result
})

// Rule edits land here and propagate to the page world without a reload (§8).
browser.storage.onChanged.addListener((changes, areaName) => {
  for (const [key, change] of Object.entries(changes))
    void relay.sendRequest('storageChanged', { areaName, key, newValue: change.newValue }).catch(err => console.error('[pip-keepalive]', err))
})
