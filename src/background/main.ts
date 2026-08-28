import { requestPipBySrc } from '~/logic/manualActions'

// only on dev mode
if (import.meta.hot) {
  // @ts-expect-error for background HMR
  import('/@vite/client')
}

// Manual trigger surface (spec §9): the context menu (C2) and the active-tab
// tracker that lets the options-page force-now (C3) target the user's last
// web tab, since an options/popup page opened as a tab is itself the active
// tab.

const CONTEXT_MENU_ID = 'pip-keepalive-enter-pip'

browser.runtime.onInstalled.addListener((): void => {
  try {
    browser.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'Picture in Picture',
      contexts: ['video'],
    })
  }
  catch {
    // already registered
  }
})

browser.contextMenus.onClicked.addListener((info): void => {
  const tabId = (info as unknown as { tabId?: number }).tabId
  if (info.menuItemId !== CONTEXT_MENU_ID || tabId == null)
    return
  // Curried gesture (spec §9 C4): executeScript is called synchronously inside
  // the context-menu click, so the injected script runs with a trusted
  // activation. Strict srcUrl match, no fallback (spec §9 C2).
  void browser.scripting.executeScript({
    target: {
      tabId,
      frameIds: info.frameId == null ? undefined : [info.frameId],
    },
    world: 'MAIN',
    func: requestPipBySrc,
    args: [info.srcUrl ?? null],
  })
})

// --- active-tab tracker (last web tab, for options-page force-now) ---

interface ActiveTab {
  tabId: number
  url: string | null
}

let activeTab: ActiveTab | null = null

browser.tabs.onActivated.addListener((info): void => {
  void browser.tabs.get(info.tabId).then((tab) => {
    if (tab && /^https?:/i.test(tab.url ?? ''))
      activeTab = { tabId: info.tabId, url: tab.url ?? null }
  }).catch(() => {})
})

browser.tabs.onUpdated.addListener((tabId, changeInfo): void => {
  if (/^https?:/i.test(changeInfo.url ?? '') && (activeTab == null || activeTab.tabId === tabId))
    activeTab = { tabId, url: changeInfo.url ?? null }
})

browser.runtime.onMessage.addListener((message: unknown) => {
  if (message && typeof message === 'object' && (message as { type?: string }).type === 'pip-keepalive-active-tab')
    return Promise.resolve(activeTab)
  return undefined
})
