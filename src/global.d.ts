declare const __DEV__: boolean
/** Extension name, defined in packageJson.name */
declare const __NAME__: string

declare module '*.vue' {
  const component: any
  export default component
}

/** Chrome's MediaStream extraction is not in the DOM lib typings. */
interface HTMLMediaElement {
  captureStream?: () => MediaStream
}

type PipKeepAliveWrapError = 'NO_CAPTURE_SUPPORT' | 'NO_AUDIO_TRACK' | 'WRAP_UNAVAILABLE'

interface PipKeepAliveApi {
  wrap: (source: HTMLMediaElement) => Promise<{ ok: true, wrapper: HTMLVideoElement } | { ok: false, error: PipKeepAliveWrapError }>
}

/** Page-global seam installed by the cover engine (src/contentScripts/cover.ts). */
interface Window {
  __pipKeepAlive?: PipKeepAliveApi
}
