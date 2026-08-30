<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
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

const resolving = ref(true)
const selector = ref('video')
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
    case 'WRAP_UNAVAILABLE':
      return 'The audio wrapper is unavailable on this page'
    case 'NO_CAPTURE_SUPPORT':
      return 'This audio source cannot be captured'
    case 'NO_AUDIO_TRACK':
      return 'This source is not producing audio yet'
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
  try {
    // A toolbar popup's active tab IS the web page behind it; the options page
    // itself is non-http, so there we use the background's tracked active video
    // tab. The tracked fallback is only legal when THIS page is the active
    // extension tab (options, or the popup opened as a tab) — a toolbar popup
    // hanging over a non-http tab (chrome://newtab, …) must block with a hint,
    // never inject into some unrelated tracked tab.
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
    if (tab?.url && /^https?:/i.test(tab.url)) {
      tabId.value = tab.id ?? null
      host.value = hostFromUrl(tab.url)
      return
    }
    // The options page's own URL is null to tabs.query, so a non-http (or null)
    // active tab is either the options page itself or a non-web tab (newtab…).
    // The background decides which is legal to target; it never leaks an
    // unrelated tracked tab to a toolbar popup hanging over a non-web tab.
    const reply = await browser.runtime.sendMessage<{ tabId?: number, url?: string | null } | undefined>({ type: 'pip-keepalive-active-tab' })
    if (reply?.tabId) {
      tabId.value = reply.tabId
      host.value = hostFromUrl(reply.url)
      return
    }
    tabId.value = null
    host.value = null
    fail('force-now needs a video tab — switch tabs')
  }
  finally {
    resolving.value = false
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

watch(selector, () => {
  lastOk.value = false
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
      <button type="button" class="btn shrink-0" :disabled="!selector.trim() || resolving" @click="force">
        Force now
      </button>
    </div>
    <p v-if="status" class="mt-1 text-xs" :class="statusError ? 'text-red-500' : 'opacity-60'">
      {{ status }}
    </p>
    <button type="button" class="btn mt-2" :disabled="!lastOk" @click="saveAsRule">
      Save as rule
    </button>
  </div>
</template>
