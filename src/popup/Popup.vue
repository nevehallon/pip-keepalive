<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import ForceNowField from '~/components/ForceNowField.vue'
import { useRules } from '~/logic/rules'

const { rules, addRule, removeRule } = useRules()

const host = ref<string | null>(null)
const hostUnsupported = ref(false)
const videoHint = ref<'loading' | 'found' | 'none'>('loading')

const hostRules = computed(() => host.value
  ? rules.value.filter(rule => !rule.urlPattern && rule.host === host.value)
  : [])
const isEnabled = computed(() => hostRules.value.some(rule => rule.enabled))

async function resolveHost() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
  const url = tab?.url
  if (!url || !/^https?:/i.test(url)) {
    hostUnsupported.value = true
    return
  }
  try {
    host.value = new URL(url).hostname.toLowerCase()
  }
  catch {
    hostUnsupported.value = true
  }
}

async function probeVideos() {
  if (!host.value) {
    videoHint.value = 'none'
    return
  }
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
    const response = await Promise.race([
      browser.tabs.sendMessage(tab.id!, { type: 'video-count' }),
      new Promise<undefined>(resolve => setTimeout(resolve, 400, undefined)),
    ]) as { count?: number } | undefined
    videoHint.value = response?.count ? 'found' : 'none'
  }
  catch {
    videoHint.value = 'none'
  }
}

async function toggleSite() {
  if (!host.value)
    return
  if (isEnabled.value) {
    for (const rule of [...hostRules.value])
      removeRule(rule.id)
  }
  else {
    await addRule({ host: host.value, enabled: true })
  }
}

function openOptionsPage() {
  browser.runtime.openOptionsPage()
}

onMounted(async () => {
  await resolveHost()
  await probeVideos()
})
</script>

<template>
  <main class="w-[300px] px-4 py-5 text-gray-700">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center">
        <Logo />
        <span class="text-sm font-semibold">PiP-KeepAlive</span>
      </div>
      <span v-if="host" class="max-w-[140px] truncate text-xs opacity-50">{{ host }}</span>
    </div>

    <div v-if="host" class="mt-4 flex items-center justify-between rounded border border-gray-200 px-3 py-2">
      <div class="pr-2">
        <p class="text-sm font-medium">
          Auto PiP on this site
        </p>
        <p class="text-xs opacity-50">
          Promote at tab-switch
        </p>
      </div>
      <button
        type="button"
        role="switch"
        :aria-checked="isEnabled"
        class="h-5 w-9 shrink-0 rounded-full transition-colors"
        :class="isEnabled ? 'bg-teal-600' : 'bg-gray-300'"
        @click="toggleSite"
      >
        <span class="block h-4 w-4 translate-x-0.5 rounded-full bg-white transition-transform" :class="isEnabled && 'translate-x-[18px]'" />
      </button>
    </div>

    <p
      v-if="(host && videoHint === 'none') || hostUnsupported"
      class="mt-2 text-xs opacity-50"
    >
      No video detected on this page.
    </p>

    <ForceNowField />

    <button class="btn mt-4 w-full" @click="openOptionsPage">
      Manage rules
    </button>
  </main>
</template>
