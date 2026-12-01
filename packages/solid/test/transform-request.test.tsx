import { describe, expect, test } from 'bun:test'
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { Map } from '../src'

const settle = (): Promise<void> => new Promise(r => setTimeout(r, 0))

describe('@ts-maps/solid transformRequest and requestHeaders', () => {
  test('reach the map, and are followed as they change', async () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    let map: any
    const first = (url: string): any => ({ url, headers: { 'X-Key': '1' } })
    const second = (url: string): any => ({ url, headers: { 'X-Key': '2' } })
    const [transform, setTransform] = createSignal<any>(first)
    const [headers, setHeaders] = createSignal<any>({ 'https://a.test/': { 'X-A': 'a' } })
    const dispose = render(() => (
      <Map center={[0, 0]} zoom={2} onLoad={(m: any) => { map = m }} transformRequest={transform()} requestHeaders={headers()} />
    ), el)
    await settle()
    expect(map.options.transformRequest).toBe(first)
    expect(map._transformRequest('https://a.test/t', 'Tile')).toEqual({ url: 'https://a.test/t', headers: { 'X-A': 'a', 'X-Key': '1' } })
    setTransform(() => second)
    setHeaders({ 'https://a.test/': { 'X-A': 'b' } })
    await settle()
    expect(map._transformRequest('https://a.test/t', 'Tile')).toEqual({ url: 'https://a.test/t', headers: { 'X-A': 'b', 'X-Key': '2' } })
    setTransform(undefined)
    setHeaders(undefined)
    await settle()
    expect(map._transformRequest).toBeUndefined()
    dispose()
    el.remove()
  })
})
