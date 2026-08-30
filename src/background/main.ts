import { requestPipBySrc } from '~/logic/manualActions'
import { RULES_KEY } from '~/logic/matching'
import { seedStarterRules } from '~/logic/starterRules'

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
const PICKER_MENU_ID = 'pip-keepalive-find-media'
const SHOW_PICKER = 'pip-keepalive-show-picker'

browser.runtime.onInstalled.addListener(async (details): Promise<void> => {
  try {
    // Clear any stale menu tree from prior dev reloads so IDs never collide or
    // orphan (an orphaned menu sends clicks to a background that no longer
    // exists). Await the removal so create() below never races a half-deleted
    // tree.
    await browser.contextMenus.removeAll()
    // C2 — direct PiP for the right-clicked video element (contexts: video).
    browser.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'Picture in Picture',
      contexts: ['video'],
    })
    // Media picker — available anywhere on a page so media hidden behind site
    // UI (e.g. YouTube Music) can still be promoted. A single static item that
    // tells the page world to render the in-page floating picker (the element
    // list itself is dynamic, so it cannot be a native submenu).
    browser.contextMenus.create({
      id: PICKER_MENU_ID,
      title: 'Find Media to PiP',
      contexts: ['page', 'all'],
    })
  }
  catch {
    // already registered
  }

  if (details.reason === 'install') {
    void browser.storage.sync.get(RULES_KEY).then((stored) => {
      const seeded = seedStarterRules(stored)
      if (seeded && seeded.length)
        return browser.storage.sync.set({ [RULES_KEY]: seeded })
    }).catch(() => {})
  }
})

browser.contextMenus.onClicked.addListener((info, tab): void => {
  const tabId = tab?.id
  if (tabId == null)
    return
  if (info.menuItemId === PICKER_MENU_ID) {
    // Tell the page world to render the in-page floating media picker at where
    // the user right-clicked. The picker lives in the page world (it reads live
    // media + the wrap engine), so this is just a ping — no native submenu.
    void browser.tabs.sendMessage(tabId, { type: SHOW_PICKER }).catch(() => {})
    return
  }
  if (info.menuItemId !== CONTEXT_MENU_ID)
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

interface MessageSender {
  tab?: { id?: number }
  url?: string
}

let activeTab: ActiveTab | null = null

function isWebUrl(url: string | null | undefined): boolean {
  return /^https?:/i.test(url ?? '')
}

browser.tabs.onActivated.addListener((info): void => {
  void browser.tabs.get(info.tabId).then((tab) => {
    if (tab && isWebUrl(tab.url))
      activeTab = { tabId: info.tabId, url: tab.url ?? null }
  }).catch(() => {})
})

browser.tabs.onUpdated.addListener((tabId, changeInfo): void => {
  if (isWebUrl(changeInfo.url) && (activeTab == null || activeTab.tabId === tabId))
    activeTab = { tabId, url: changeInfo.url ?? null }
})

browser.tabs.onRemoved.addListener((tabId): void => {
  if (activeTab?.tabId === tabId)
    activeTab = null
})

// The event cache can be cold when the service worker restarts late (idle
// suspension) or a web tab was active before this worker ever ran, so the
// message handler self-heals instead of trusting an empty cache: fall back to
// querying all tabs and picking the most plausible web tab.
async function resolveActiveWebTab(): Promise<ActiveTab | null> {
  if (activeTab) {
    try {
      const tab = await browser.tabs.get(activeTab.tabId)
      if (isWebUrl(tab.url))
        return activeTab
    }
    catch {
      // tab is gone
    }
    activeTab = null
  }
  const tabs = await browser.tabs.query({})
  const web = tabs.filter(tab => tab.id != null && isWebUrl(tab.url))
    .sort((a, b) => Number(b.active) - Number(a.active))
  const pick = web[0]
  if (!pick)
    return null
  activeTab = { tabId: pick.id!, url: pick.url ?? null }
  return activeTab
}

// Tracked fallback is only legal from the OPTIONS page while it is the active
// tab. A toolbar popup's own active tab is resolved directly by the component
// (an http tab); for a popup hanging over a non-web tab there is no safe
// target — never inject into some unrelated tracked tab.
async function resolveTrackedWebTab(sender: MessageSender): Promise<ActiveTab | null> {
  if (!sender.tab || !sender.url?.startsWith(browser.runtime.getURL('dist/options/')))
    return null
  const [active] = await browser.tabs.query({ active: true, currentWindow: true })
  if (!active || active.id === undefined || active.id !== sender.tab.id)
    return null
  return resolveActiveWebTab()
}

browser.runtime.onMessage.addListener((message: unknown, sender: MessageSender) => {
  if (message && typeof message === 'object' && (message as { type?: string }).type === 'pip-keepalive-active-tab')
    return resolveTrackedWebTab(sender)
  return undefined
})
