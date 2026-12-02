import { afterEach, describe, expect, test } from 'bun:test'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { buildHtml, MapView } from '../src'

type WebViewInstance = {
  ref: { postMessage: (msg: string) => void }
  onMessage: ((e: { nativeEvent: { data: string } }) => void) | undefined
}

function getInstances(): WebViewInstance[] {
  return (globalThis as unknown as { __tsMapsRnTestWebViews: WebViewInstance[] }).__tsMapsRnTestWebViews
}

function lastInstance(): WebViewInstance {
  const all = getInstances()
  return all[all.length - 1]
}

// Runs the document's inline script as the WebView would, its message
// listeners taken away after the test.
const stopScripts: Array<() => void> = []
afterEach(() => {
  stopScripts.splice(0).forEach(stop => stop())
})
function runScript(script: string): void {
  const added: Array<[EventTarget, string, EventListenerOrEventListenerObject]> = []
  const targets: EventTarget[] = [window, document]
  const originals = targets.map(t => t.addEventListener)
  targets.forEach((t, i) => {
    t.addEventListener = function (this: EventTarget, type: string, fn: any, opts?: any) {
      if (type === 'message')
        added.push([t, type, fn])
      return originals[i]!.call(this, type, fn, opts)
    } as EventTarget['addEventListener']
  })
  try {
    // eslint-disable-next-line no-new-func
    new Function(script)()
  }
  finally {
    targets.forEach((t, i) => { t.addEventListener = originals[i]! })
    stopScripts.push(() => added.forEach(([t, type, fn]) => t.removeEventListener(type, fn)))
  }
}

async function page(initial: Record<string, unknown>): Promise<{ w: any, sent: any[], done: () => void }> {
  const tsMaps = await import('ts-maps')
  const html = buildHtml({ runtime: { source: 'cdn', url: 'https://unpkg.com/ts-maps' }, initial: { center: [0, 0], zoom: 2, ...initial } as any })
  const script = html.slice(html.lastIndexOf('<script>') + '<script>'.length, html.lastIndexOf('</script>'))
  const el = document.createElement('div')
  el.innerHTML = '<div id="map" style="width:400px;height:600px"></div>'
  document.body.appendChild(el)
  const w = window as any
  const sent: any[] = []
  w.tsMaps = tsMaps
  w.ReactNativeWebView = { postMessage: (raw: string) => sent.push(JSON.parse(raw)) }
  runScript(script)
  return {
    w,
    sent,
    done: () => {
      delete w.tsMaps
      delete w.ReactNativeWebView
      el.remove()
    },
  }
}

const post = (env: unknown): void => {
  window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(env) }))
}

describe('geocoder over the bridge', () => {
  test('the in-map search and geocoder control ask the named provider, and switch when it changes', async () => {
    const services = await import('ts-maps/services')
    const { w, done } = await page({ geocoder: { provider: 'mapshq', apiKey: 'mapshq_pk_secret' }, controls: [{ type: 'geocoder' }], search: { recents: false } })
    try {
      const bridge = w.__tsMapsBridge__
      expect(bridge.geocoder).toBeInstanceOf(services.MapsHQGeocoder)
      expect(bridge.search.engine.provider).toBe(bridge.geocoder)
      expect(bridge.geocoderControls[0]._provider()).toBe(bridge.geocoder)
      const map = bridge.map

      post({ type: 'setGeocoder', id: 'g1', payload: { geocoder: { provider: 'nominatim', baseUrl: 'https://n.test' } } })
      expect(bridge.geocoder).toBeInstanceOf(services.NominatimGeocoder)
      expect(bridge.search.engine.provider).toBe(bridge.geocoder)
      expect(bridge.geocoderControls[0]._controller.options.provider).toBe(bridge.geocoder)
      expect(bridge.map).toBe(map)

      // The same spec again makes nothing new.
      const same = bridge.geocoder
      post({ type: 'setGeocoder', id: 'g2', payload: { geocoder: { provider: 'nominatim', baseUrl: 'https://n.test' } } })
      expect(bridge.geocoder).toBe(same)

      post({ type: 'setGeocoder', id: 'g3', payload: { geocoder: null } })
      expect(bridge.geocoder).toBeUndefined()
      expect(bridge.search.engine.provider).toBeInstanceOf(services.PhotonGeocoder)
      expect(bridge.geocoderControls[0]._provider()).toBeInstanceOf(services.PhotonGeocoder)
    }
    finally {
      done()
    }
  })

  test('with no geocoder, the page keeps its own', async () => {
    const services = await import('ts-maps/services')
    const { w, done } = await page({ search: { recents: false } })
    try {
      expect(w.__tsMapsBridge__.geocoder).toBeUndefined()
      expect(w.__tsMapsBridge__.search.engine.provider).toBeInstanceOf(services.PhotonGeocoder)
    }
    finally {
      done()
    }
  })

  test('a bad spec is reported without its key', async () => {
    const { sent, done } = await page({ geocoder: { provider: 'nope', apiKey: 'mapshq_pk_secret' } })
    try {
      const errors = sent.filter(e => e.type === 'error')
      expect(errors).toHaveLength(1)
      expect(errors[0].payload.message).toContain('unknown geocoder "nope"')
      expect(JSON.stringify(sent)).not.toContain('mapshq_pk_secret')
    }
    finally {
      done()
    }
  })

  test('a changed spec is sent once, by value', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const runtime = { source: 'cdn' as const, url: 'https://unpkg.com/ts-maps' }
    const render = (geocoder?: any): Promise<void> => act(async () => {
      root.render(createElement(MapView, { runtime, geocoder }))
    })
    await render({ provider: 'photon' })
    const sent: any[] = []
    const instances = getInstances()
    const listen = (i: WebViewInstance): void => {
      i.ref.postMessage = (raw: string) => { sent.push(JSON.parse(raw)) }
    }
    instances.forEach(listen)
    const push = instances.push.bind(instances)
    instances.push = (...items: WebViewInstance[]) => {
      items.forEach(listen)
      return push(...items)
    }
    await act(async () => {
      lastInstance().onMessage?.({ nativeEvent: { data: JSON.stringify({ type: 'load', id: 'l1' }) } })
    })
    sent.length = 0
    await render({ provider: 'photon' })
    expect(sent.filter(e => e.type === 'setGeocoder')).toHaveLength(0)
    await render({ provider: 'mapshq', apiKey: 'k' })
    await render(undefined)
    expect(sent.filter(e => e.type === 'setGeocoder').map(e => e.payload.geocoder)).toEqual([{ provider: 'mapshq', apiKey: 'k' }, null])
    instances.push = push
    await act(async () => { root.unmount() })
    host.remove()
  })
})
