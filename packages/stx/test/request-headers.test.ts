import { describe, expect, test } from 'bun:test'
import { Map as MapInstance } from 'ts-maps'
import { attachBasemap, mapOptionsFrom } from '../src/runtime'

describe('requestHeaders', () => {
  test('reach the map options, and are left out when not given', () => {
    const headers = { 'https://tiles.test/': { 'X-Key': 'k' } }
    expect(mapOptionsFrom({ requestHeaders: headers }).requestHeaders).toEqual(headers)
    expect('requestHeaders' in mapOptionsFrom({})).toBe(false)
  })

  test('go with the TileJSON request too', async () => {
    const container = document.createElement('div')
    container.style.width = '300px'
    container.style.height = '300px'
    document.body.appendChild(container)
    const props = { basemap: 'light' as const, tilejson: 'https://tiles.test/tiles.json', requestHeaders: { 'https://tiles.test/': { 'X-Key': 'k' } } }
    const map = new MapInstance(container, mapOptionsFrom(props) as any)
    const seen: Array<{ url: string, key: string | null }> = []
    const fetcher = (async (url: string, init?: RequestInit) => {
      seen.push({ url, key: new Headers(init?.headers).get('x-key') })
      return Response.json({ tiles: ['https://tiles.test/{z}/{x}/{y}.pbf'] })
    }) as typeof fetch
    const stop = attachBasemap(map, props, { fetch: fetcher, storage: null })
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(seen[0]).toEqual({ url: 'https://tiles.test/tiles.json', key: 'k' })
    stop()
    map.remove()
    container.remove()
  })
})
