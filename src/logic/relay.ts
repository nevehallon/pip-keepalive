// Cross-world relay protocol for the MAIN-world content script.
//
// Extension APIs (storage, runtime, getURL) do not exist in the MAIN world —
// importing the polyfill there even throws at module load. A sibling
// ISOLATED-world script (relayHost.ts) owns them, and the two worlds talk via
// a CustomEvent on the shared document; JSON keeps the payload primitive, so
// it survives the world boundary, and being document-scoped it never leaks
// into other frames the way window.postMessage would.
//
// Both sides run createRelay() on their own world; requests are matched by id
// and replies resolve the caller's promise.

export interface SendOptions {
  timeoutMs?: number
  retries?: number
  retryDelayMs?: number
}

export type RelaySide = 'main' | 'isolated'

export const RELAY_EVENT = 'pip-keepalive:relay'

interface WireMessage {
  side: RelaySide
  kind: string
  requestId?: string
  replyToId?: string
  payload?: unknown
}

function toDetail(message: WireMessage) {
  return JSON.stringify({ v: message })
}

function fromDetail(detail: string): WireMessage {
  return (JSON.parse(detail) as { v: WireMessage }).v
}

export function createRelay(side: RelaySide) {
  const opposite: RelaySide = side === 'main' ? 'isolated' : 'main'
  const pending = new Map<string, (payload: unknown) => void>()
  const handlers = new Map<string, (payload: unknown) => unknown>()
  let counter = 0

  const post = (message: WireMessage) => {
    document.dispatchEvent(new CustomEvent<string>(RELAY_EVENT, { detail: toDetail(message) }))
  }

  document.addEventListener(RELAY_EVENT, (event: Event) => {
    const message = fromDetail(String((event as CustomEvent<string>).detail))
    if (message.side !== opposite)
      return
    if (message.replyToId != null) {
      const settle = pending.get(message.replyToId)
      if (settle) {
        pending.delete(message.replyToId)
        settle(message.payload)
      }
      return
    }
    if (message.kind && message.requestId != null) {
      const handler = handlers.get(message.kind)
      if (!handler)
        return
      Promise.resolve(handler(message.payload)).then((payload) => {
        post({
          side,
          replyToId: message.requestId,
          kind: message.kind,
          payload: payload === undefined ? null : payload,
        })
      })
    }
  })

  function sendRequest<T = unknown>(kind: string, payload?: unknown, options?: SendOptions): Promise<T> {
    const { timeoutMs = 2000, retries = 0, retryDelayMs = 100 } = options ?? {}
    const requestId = String(counter++)
    let attempt = 0
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    return new Promise<T>((resolve, reject) => {
      // A settle is final: it clears the timer, drops the pending entry, and
      // makes every later dispatch/timeout (a late reply to a re-posted boot
      // request) a no-op, so the host is never re-served after the first ack.
      const markSettled = () => {
        if (settled)
          return false
        settled = true
        if (timer) {
          clearTimeout(timer)
          timer = undefined
        }
        pending.delete(requestId)
        return true
      }
      const dispatch = () => {
        if (settled)
          return
        pending.set(requestId, (value: unknown) => {
          if (markSettled())
            resolve(value as T)
        })
        post({ side, kind, requestId, payload })
        timer = setTimeout(() => {
          if (settled)
            return
          if (attempt < retries) {
            attempt += 1
            timer = setTimeout(dispatch, retryDelayMs)
          }
          else {
            markSettled()
            reject(new Error(`relay timeout: ${kind}`))
          }
        }, timeoutMs)
      }
      dispatch()
    })
  }

  function serve(kind: string, handler: (payload: unknown) => unknown) {
    handlers.set(kind, handler)
  }

  return { sendRequest, serve }
}
