<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { requestPipForSelector } from '~/logic/manualActions'
import { useRules } from '~/logic/rules'

// C3 — force-now selector field (spec §9), shared by popup and options.
// Targets the user's current web tab: the popup's own active tab (a real
// toolbar popup sits over the web tab), or — when this page IS the active tab
// (options, or the popup opened as a tab) — the background's active-tab
// tracker.

interface ForceResult {
  ok: boolean
  error?: string
}

const selector = ref('')
const status = ref<string | null>(null)
const statusError = ref(false)
const lastOk = ref(false)
const tabId = ref<number | null>(null)
const host = ref<string | null>(null)

const { addRule } = useRules()

function describeError(name: string): string {
  switch (name) {
    case 'SELECTOR_NO_MATCH':
      return 'No element matches the selector'
    case 'NotAllowedError':
      return 'The browser blocked the action outside a user gesture'
    case 'NotSupportedError':
      return 'Picture-in-Picture is not supported on this page'
    case 'InvalidStateError':
      return 'The video is not pip-ready'
    default:
      return name
  }
}

function hostFromUrl(url: string | null | undefined): string | null {
  if (!url || !/^https?:/i.test(url))
    return null
  try {
    return new URL(url).hostname.toLowerCase()
  }
  catch {
    return null
  }
}

async function resolveTarget() {
  // A toolbar popup's current-window active tab IS the web page behind it.
  // But the options page is itself the active tab (its own url is not
  // http(s), and may even be absent), so there we fall back to the
  // background's active-tab tracker, and finally to the last web-ish tab in
  // the window, so force-now still targets a real page.
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
  if (tab?.url && /^https?:/i.test(tab.url)) {
    tabId.value = tab.id ?? null
    host.value = hostFromUrl(tab.url)
    return
  }
  const reply = await browser.runtime.sendMessage<{ tabId?: number, url?: string | null } | undefined>({ type: 'pip-keepalive-active-tab' })
  if (reply?.tabId) {
    tabId.value = reply.tabId
    host.value = hostFromUrl(reply.url)
    return
  }
  const webTabs = await browser.tabs.query({})
  const candidate = webTabs.filter(item => item.url && /^https?:/i.test(item.url)).at(-1)
  if (candidate) {
    tabId.value = candidate.id ?? null
    host.value = hostFromUrl(candidate.url)
  }
}

function fail(message: string) {
  status.value = message
  statusError.value = true
}

function force() {
  const value = selector.value.trim()
  if (!value)
    return
  // Curried gesture (spec §9 C4): executeScript is invoked synchronously
  // inside this trusted click, so the injected MAIN-world script runs with a
  // trusted activation no matter how many layers the extension page sits
  // behind.
  if (tabId.value == null) {
    fail('No active tab')
    return
  }
  lastOk.value = false
  status.value = 'Requesting…'
  statusError.value = false
  try {
    void browser.scripting.executeScript<{ result: unknown }[]>({
      target: { tabId: tabId.value },
      world: 'MAIN',
      func: requestPipForSelector,
      args: [value],
    }).then(([result]) => {
      const outcome = result?.result as ForceResult | undefined
      if (outcome?.ok) {
        status.value = 'Entered Picture-in-Picture'
        lastOk.value = true
      }
      else {
        fail(describeError(outcome?.error ?? 'Unknown error'))
      }
    }, (reason: unknown) => {
      fail(`Injection failed: ${(reason as Error).message}`)
    })
  }
  catch (reason) {
    fail(`Injection failed: ${(reason as Error).message}`)
  }
}

async function saveAsRule() {
  const value = selector.value.trim()
  if (!host.value || !value)
    return
  await addRule({ host: host.value, enabled: true, targetSelector: value })
  status.value = 'Saved as an auto rule'
  statusError.value = false
  lastOk.value = false
}

onMounted(() => {
  void resolveTarget()
})
</script>

<template>
  <div class="mt-4">
    <label class="block text-sm font-medium" for="force-now-selector">
      Force Picture-in-Picture
    </label>
    <p class="text-xs opacity-60">
      Enter PiP on the current tab for a CSS selector now.
    </p>
    <div class="mt-2 flex gap-2">
      <input
        id="force-now-selector"
        v-model="selector"
        class="min-w-0 flex-1 rounded border border-gray-300 px-2 py-1 font-mono text-xs focus:border-teal-500 focus:outline-none"
        placeholder="video#main"
        @keydown.enter="force"
      >
      <button type="button" class="btn shrink-0" :disabled="!selector.trim()" @click="force">
        Force now
      </button>
    </div>
    <p v-if="status" class="mt-1 text-xs" :class="statusError ? 'text-red-500' : 'opacity-60'">
      {{ status }}
    </p>
    <button v-if="lastOk" type="button" class="btn mt-2" @click="saveAsRule">
      Save as rule
    </button>
  </div>
</template>
