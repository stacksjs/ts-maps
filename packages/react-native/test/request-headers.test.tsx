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

describe('requestHeaders over the bridge', () => {
  test('the document builds the map with them and accepts new ones', async () => {
    const tsMaps = await import('ts-maps')
    const requestHeaders = { 'https://tiles.test/': { 'X-Key': 'k1' } }
    const html = buildHtml({ runtime: { source: 'cdn', url: 'https://unpkg.com/ts-maps' }, initial: { center: [0, 0], zoom: 2, requestHeaders } })
    expect(html).toContain('env.type === "setRequestHeaders"')
    const script = html.slice(html.lastIndexOf('<script>') + '<script>'.length, html.lastIndexOf('</script>'))
    const page = document.createElement('div')
    page.innerHTML = '<div id="map" style="width:400px;height:600px"></div>'
    document.body.appendChild(page)
    const w = window as any
    w.tsMaps = tsMaps
    w.ReactNativeWebView = { postMessage: () => {} }
    try {
      runScript(script)
      const map = w.__tsMapsBridge__.map
      expect(map._transformRequest('https://tiles.test/1/0/0.pbf', 'Tile')).toEqual({ url: 'https://tiles.test/1/0/0.pbf', headers: { 'X-Key': 'k1' } })
      window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'setRequestHeaders', id: 'r1', payload: { requestHeaders: { 'https://tiles.test/': { 'X-Key': 'k2' } } } }) }))
      expect(map._transformRequest('https://tiles.test/1/0/0.pbf', 'Tile').headers).toEqual({ 'X-Key': 'k2' })
      window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'setRequestHeaders', id: 'r2', payload: { requestHeaders: null } }) }))
      expect(map._transformRequest).toBeUndefined()
    }
    finally {
      delete w.tsMaps
      delete w.ReactNativeWebView
      page.remove()
    }
  })

  test('changed headers are sent once, by value', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const runtime = { source: 'cdn' as const, url: 'https://unpkg.com/ts-maps' }
    const render = (requestHeaders?: Record<string, Record<string, string>>): Promise<void> => act(async () => {
      root.render(createElement(MapView, { runtime, requestHeaders }))
    })
    await render({ 'https://a.test/': { 'X-Key': '1' } })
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
    await render({ 'https://a.test/': { 'X-Key': '1' } })
    expect(sent.filter(e => e.type === 'setRequestHeaders')).toHaveLength(0)
    await render({ 'https://a.test/': { 'X-Key': '2' } })
    await render(undefined)
    expect(sent.filter(e => e.type === 'setRequestHeaders').map(e => e.payload.requestHeaders)).toEqual([{ 'https://a.test/': { 'X-Key': '2' } }, null])
    instances.push = push
    await act(async () => { root.unmount() })
    host.remove()
  })
})
