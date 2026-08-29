import type { AutoRule } from './matching'
import { useWebExtensionStorage } from '~/composables/useWebExtensionStorage'
import { canonicalizeRuleList, nextRuleId, normalizeHost, RULES_KEY } from './matching'

export type { AutoRule }

const EMPTY_RULES: AutoRule[] = []

export function useRules() {
  const { data: rules, dataReady } = useWebExtensionStorage(RULES_KEY, EMPTY_RULES)

  // one-time silent migration of pathless urlPatterns on the first boot read
  void dataReady.then(() => {
    const canonical = canonicalizeRuleList(rules.value)
    if (canonical.some((rule, index) => rule !== rules.value[index]))
      rules.value = canonical
  })

  async function addRule(input: Omit<AutoRule, 'id'>): Promise<AutoRule> {
    await dataReady
    const rule: AutoRule = {
      id: nextRuleId(rules.value),
      host: normalizeHost(input.host),
      urlPattern: input.urlPattern?.trim() || undefined,
      enabled: input.enabled,
      targetSelector: input.targetSelector?.trim() || undefined,
    }
    rules.value = [...rules.value, rule]
    return rule
  }

  function updateRule(id: number, patch: Partial<Omit<AutoRule, 'id'>>): void {
    rules.value = rules.value.map((rule) => {
      if (rule.id !== id)
        return rule
      const next = { ...rule, ...patch }
      next.host = normalizeHost(next.host)
      next.urlPattern = next.urlPattern?.trim() || undefined
      next.targetSelector = next.targetSelector?.trim() || undefined
      return next
    })
  }

  function removeRule(id: number): void {
    rules.value = rules.value.filter(rule => rule.id !== id)
  }

  function toggleRule(id: number): void {
    rules.value = rules.value.map(rule => rule.id === id ? { ...rule, enabled: !rule.enabled } : rule)
  }

  return { rules, dataReady, addRule, updateRule, removeRule, toggleRule }
}
