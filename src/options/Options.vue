<script setup lang="ts">
import type { EditDraft, FieldErrors } from './EditableRow.vue'
import type { AutoRule } from '~/logic/rules'
import { ref } from 'vue'
import ForceNowField from '~/components/ForceNowField.vue'
import { validateHost, validatePatternForRule, validateUrlPattern } from '~/logic/matching'
import { useRules } from '~/logic/rules'
import EditableRow from './EditableRow.vue'

const { rules, dataReady, addRule, updateRule, removeRule } = useRules()

const editing = ref<EditDraft | null>(null)
const fieldErrors = ref<FieldErrors>({ host: null, urlPattern: null, targetSelector: null })

function blankDraft(): EditDraft {
  return { id: null, host: '', urlPattern: '', targetSelector: '', enabled: true }
}

function startEdit(rule: AutoRule) {
  editing.value = {
    id: rule.id,
    host: rule.host,
    urlPattern: rule.urlPattern ?? '',
    targetSelector: rule.targetSelector ?? '',
    enabled: rule.enabled,
  }
  resetErrors()
}

function startAdd() {
  editing.value = blankDraft()
  resetErrors()
}

function resetErrors() {
  fieldErrors.value = { host: null, urlPattern: null, targetSelector: null }
}

function validateSelector(selector: string): string | null {
  if (!selector.trim())
    return null
  try {
    document.createDocumentFragment().querySelector(selector)
  }
  catch {
    return 'Not a valid CSS selector'
  }
  return null
}

async function save() {
  if (!editing.value)
    return
  const patternError = [
    ...new Set([
      validateUrlPattern(editing.value.urlPattern),
      validatePatternForRule(editing.value.urlPattern, editing.value.host),
    ].filter((error): error is string => error != null)),
  ].join('; ')
  const errors: FieldErrors = {
    host: validateHost(editing.value.host),
    urlPattern: patternError || null,
    targetSelector: validateSelector(editing.value.targetSelector),
  }
  fieldErrors.value = errors
  if (errors.host || errors.urlPattern || errors.targetSelector)
    return
  await dataReady
  const payload = {
    host: editing.value.host,
    urlPattern: editing.value.urlPattern.trim() || undefined,
    targetSelector: editing.value.targetSelector.trim() || undefined,
    enabled: editing.value.enabled,
  }
  if (editing.value.id == null)
    await addRule(payload)
  else
    updateRule(editing.value.id, payload)
  editing.value = null
  resetErrors()
}

function cancelEdit() {
  editing.value = null
  resetErrors()
}

function toggleEnabled(rule: AutoRule) {
  updateRule(rule.id, { enabled: !rule.enabled })
}

function deleteRule(rule: AutoRule) {
  if (editing.value?.id === rule.id)
    editing.value = null
  removeRule(rule.id)
}
</script>

<template>
  <main class="mx-auto max-w-4xl px-6 py-8 text-gray-700 dark:text-gray-200">
    <div class="flex items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold">
          PiP-KeepAlive rules
        </h1>
        <p class="mt-1 text-sm opacity-60">
          A rule opts a site into automatic Picture-in-Picture. No rule, no automatic behavior.
        </p>
      </div>
      <button class="btn shrink-0" @click="startAdd">
        Add rule
      </button>
    </div>

    <div class="mt-6 overflow-x-auto rounded border border-gray-300 dark:border-gray-700">
      <table class="w-full text-sm">
        <thead>
          <tr class="border-b border-gray-300 text-xs uppercase tracking-wide opacity-70 dark:border-gray-700">
            <th class="px-3 py-2 text-left font-medium">
              Host
            </th>
            <th class="px-3 py-2 text-left font-medium">
              URL pattern
            </th>
            <th class="px-3 py-2 text-left font-medium">
              Pinned selector
            </th>
            <th class="px-3 py-2 text-left font-medium">
              Enabled
            </th>
            <th class="px-3 py-2 text-right font-medium">
              Actions
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="rule in rules"
            :key="rule.id"
            class="border-b border-gray-100 last:border-0 dark:border-gray-800"
          >
            <EditableRow
              v-if="editing && editing.id === rule.id"
              v-model="editing"
              v-model:errors="fieldErrors"
              @save="save"
              @cancel="cancelEdit"
            />
            <template v-else>
              <td class="px-3 py-2">
                {{ rule.host }}
              </td>
              <td class="px-3 py-2">
                {{ rule.urlPattern || '—' }}
              </td>
              <td class="px-3 py-2 font-mono text-xs">
                {{ rule.targetSelector || '—' }}
              </td>
              <td class="px-3 py-2">
                <button
                  type="button"
                  role="switch"
                  :aria-checked="rule.enabled"
                  class="h-5 w-9 rounded-full transition-colors"
                  :class="rule.enabled ? 'bg-teal-600' : 'bg-gray-300'"
                  @click="toggleEnabled(rule)"
                >
                  <span class="block h-4 w-4 translate-x-0.5 rounded-full bg-white transition-transform" :class="rule.enabled && 'translate-x-[18px]'" />
                </button>
              </td>
              <td class="whitespace-nowrap px-3 py-2 text-right">
                <button class="btn mr-1" @click="startEdit(rule)">
                  Edit
                </button>
                <button class="btn" @click="deleteRule(rule)">
                  Delete
                </button>
              </td>
            </template>
          </tr>
          <tr v-if="editing && editing.id == null" class="border-t border-gray-200 dark:border-gray-700">
            <EditableRow
              v-model="editing"
              v-model:errors="fieldErrors"
              @save="save"
              @cancel="cancelEdit"
            />
          </tr>
        </tbody>
      </table>
    </div>

    <p v-if="rules.length === 0 && !(editing && editing.id == null)" class="mt-6 text-sm opacity-60">
      No rules yet. Add one above, or enable this site from the extension's popup.
    </p>

    <ForceNowField />

    <div class="mt-10 border-t border-gray-200 pt-4 text-xs opacity-50 dark:border-gray-800">
      <p>
        A rule matches a page by exact host, optionally narrowed by a Chrome match-pattern URL filter. When several rules match, the most specific wins: URL pattern over host-only, longer pattern over shorter, ties break to the lowest id.
      </p>
    </div>
  </main>
</template>
