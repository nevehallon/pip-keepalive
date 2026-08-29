import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRelay } from '../relay'

// Relay runs over the document's CustomEvent channel (spec §1.1). Under jsdom
// both worlds live on the same document, so we construct a MAIN and an
// ISOLATED relay side by side and drive the timing with fake timers — this
// exercises the boot retry (drop → re-dispatch → ack) and the reject-on-exhaust
// paths without relying on real network timing.

describe('createRelay', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('resolves a served request and re-serves only until the first ack', async () => {
    const main = createRelay('main')
    const isolated = createRelay('isolated')
    let served = 0
    isolated.serve('get', (payload) => {
      served += 1
      return `ack:${String(payload)}`
    })

    const promise = main.sendRequest<string>('get', 'boot', { timeoutMs: 50, retries: 5, retryDelayMs: 10 })
    expect(await promise).toBe('ack:boot')
    expect(served).toBe(1)

    // A settled request is final: even after every retry window elapses, the
    // host must not be re-served (late timer = no re-dispatch, no reject).
    await vi.advanceTimersByTimeAsync(1000)
    expect(served).toBe(1)
  })

  it('rejects on retry exhaustion when the host never acks', async () => {
    const main = createRelay('main')
    const isolated = createRelay('isolated')
    let served = 0
    // A handler that never answers simulates the host-ingest-but-drops case
    // (request received, reply never posted) → the client must retry then
    // reject on exhaustion.
    isolated.serve('missing', () => {
      served += 1
      return new Promise(() => {})
    })

    const promise = main.sendRequest('missing', undefined, { timeoutMs: 50, retries: 2, retryDelayMs: 10 })
    const assertion = expect(promise).rejects.toThrow('relay timeout: missing')
    await vi.advanceTimersByTimeAsync(500)
    await assertion
    // timeout + 2 retry re-dispatches = 3 posts, then the final reject.
    expect(served).toBe(3)
  })
})
