import type { Ref } from 'vue'
import type { AutoRule } from '~/logic/matching'
import { ref } from 'vue'
import { RULES_KEY } from '~/logic/matching'
import { relayClient } from './relayClient'

const EMPTY_RULES: AutoRule[] = []

// Read-only ruleset view for the MAIN world, fed through the ISOLATED relay.
// Promotion never writes rules (the popup/options own that), so this only needs
// the initial value plus storage.onChanged forwarding (§8).
export function useRelayRules(): { rules: Ref<AutoRule[]>, dataReady: Promise<void> } {
  const rules = ref<AutoRule[]>(EMPTY_RULES)

  relayClient.serve('storageChanged', (payload) => {
    const change = payload as { key: string, newValue?: unknown }
    if (change.key === RULES_KEY)
      rules.value = Array.isArray(change.newValue) ? change.newValue as AutoRule[] : EMPTY_RULES
  })

  const dataReady = relayClient.sendRequest<unknown>('get', RULES_KEY, { timeoutMs: 400, retries: 4, retryDelayMs: 100 }).then((value) => {
    rules.value = Array.isArray(value) ? value as AutoRule[] : EMPTY_RULES
  }).catch((err) => {
    console.error('[pip-keepalive] rules relay failed', err)
  })

  return { rules, dataReady }
}
