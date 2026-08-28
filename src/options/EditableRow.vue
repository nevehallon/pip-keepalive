<script setup lang="ts">
import { computed } from 'vue'

export interface EditDraft {
  id: number | null
  host: string
  urlPattern: string
  targetSelector: string
  enabled: boolean
}

export interface FieldErrors {
  host: string | null
  urlPattern: string | null
  targetSelector: string | null
}

const emit = defineEmits<{
  save: []
  cancel: []
}>()

const draft = defineModel<EditDraft>({ required: true })
const errors = defineModel<FieldErrors>('errors', { required: true })

function field<Key extends keyof EditDraft>(key: Key) {
  return computed({
    get: () => draft.value[key],
    set: (value: EditDraft[Key]) => {
      draft.value = { ...draft.value, [key]: value }
    },
  })
}

const host = field('host')
const urlPattern = field('urlPattern')
const targetSelector = field('targetSelector')
const enabled = field('enabled')
</script>

<template>
  <td class="px-3 py-2 align-top">
    <input
      v-model="host"
      class="w-full rounded border border-gray-300 px-2 py-1 focus:outline-none focus:border-teal-500"
      placeholder="example.com"
      @keydown.enter="emit('save')"
    >
    <p v-if="errors.host" class="mt-1 text-xs text-red-500">
      {{ errors.host }}
    </p>
  </td>
  <td class="px-3 py-2 align-top">
    <input
      v-model="urlPattern"
      class="w-full rounded border border-gray-300 px-2 py-1 focus:outline-none focus:border-teal-500"
      placeholder="https://*.example.com/*"
      @keydown.enter="emit('save')"
    >
    <p v-if="errors.urlPattern" class="mt-1 text-xs text-red-500">
      {{ errors.urlPattern }}
    </p>
  </td>
  <td class="px-3 py-2 align-top">
    <input
      v-model="targetSelector"
      class="w-full rounded border border-gray-300 px-2 py-1 font-mono text-xs focus:outline-none focus:border-teal-500"
      placeholder="video#main"
      @keydown.enter="emit('save')"
    >
    <p v-if="errors.targetSelector" class="mt-1 text-xs text-red-500">
      {{ errors.targetSelector }}
    </p>
  </td>
  <td class="px-3 py-2 align-top">
    <label class="inline-flex cursor-pointer items-center gap-1">
      <input v-model="enabled" type="checkbox" class="accent-teal-600">
      <span class="opacity-70">On</span>
    </label>
  </td>
  <td class="whitespace-nowrap px-3 py-2 text-right align-top">
    <button class="btn mr-1" @click="emit('save')">
      Save
    </button>
    <button class="btn" @click="emit('cancel')">
      Cancel
    </button>
  </td>
</template>
