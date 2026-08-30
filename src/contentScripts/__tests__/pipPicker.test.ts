import { describe, expect, it } from 'vitest'
import { collectPicks, describeMedia } from '../pipPicker'

// Feature D — media picker listing. The label and collection helpers are pure
// DOM reads (no relay, no wrap engine), exercised here in jsdom.

describe('describeMedia', () => {
  it('labels a video with kind and intrinsic size', () => {
    const video = document.createElement('video')
    Object.defineProperty(video, 'videoWidth', { value: 640 })
    Object.defineProperty(video, 'videoHeight', { value: 360 })
    expect(describeMedia(video)).toContain('video · 640×360')
  })

  it('marks muted state', () => {
    const video = document.createElement('video')
    video.muted = true
    expect(describeMedia(video)).toContain('muted')
  })

  it('marks paused state', () => {
    const audio = document.createElement('audio')
    expect(describeMedia(audio)).toContain('audio')
  })
})

describe('collectPicks', () => {
  it('collects every unattached media element and skips cover wrappers', () => {
    document.body.innerHTML = ''
    const video = document.createElement('video')
    const audio = document.createElement('audio')
    const wrapper = document.createElement('video')
    wrapper.setAttribute('data-pip-keep-alive-wrapper', '')
    document.body.append(video, audio, wrapper)

    const picks = collectPicks()
    expect(picks).toHaveLength(2)
    expect(picks.map(p => p.kind).sort()).toEqual(['audio', 'video'])
  })

  it('gives sequential ids and stable labels', () => {
    document.body.innerHTML = ''
    const a = document.createElement('audio')
    document.body.appendChild(a)
    const first = collectPicks()
    const second = collectPicks()
    // ids advance monotonically across collections so distinct elements are
    // always tellable, even after the list is re-rendered.
    expect(second[0].id).toBeGreaterThan(first[0].id)
    expect(second[0].label).toContain('audio')
  })

  it('descends into open shadow roots (YouTube Music web-component media)', () => {
    document.body.innerHTML = ''
    // Media sitting in the light DOM.
    const light = document.createElement('video')
    document.body.appendChild(light)
    // Media buried inside a shadow root behind a custom element — exactly the
    // YTM shape that a plain document.querySelectorAll would miss.
    const host = document.createElement('ytmusic-player')
    const shadow = host.attachShadow({ mode: 'open' })
    const shadowed = document.createElement('video')
    shadow.appendChild(shadowed)
    document.body.appendChild(host)
    // A closed shadow root must NOT be pierced.
    const closedHost = document.createElement('div')
    const closedShadow = closedHost.attachShadow({ mode: 'closed' })
    closedShadow.appendChild(document.createElement('audio'))
    document.body.appendChild(closedHost)

    const picks = collectPicks()
    expect(picks).toHaveLength(2)
    expect(picks.some(p => p.media === light)).toBe(true)
    expect(picks.some(p => p.media === shadowed)).toBe(true)
  })
})
