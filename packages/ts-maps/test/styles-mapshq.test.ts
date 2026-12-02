import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { Map, styles, VectorTileMapLayer } from '../src/core-map'

const KEY = 'mapshq_pk_test_789'
const ATTRIBUTION = '© MapsHQ © OpenStreetMap contributors'

let seen: Array<{ url: string, key: string | null }> = []
let original: typeof fetch

beforeEach(() => {
  seen = []
  original = globalThis.fetch
  globalThis.fetch = (async (input: any, init: RequestInit = {}) => {
    const url = String(input)
    seen.push({ url, key: new Headers(init.headers).get('x-mapshq-key') })
    if (url.includes('/tiles.json'))
      return Response.json({ tiles: ['https://tiles.mapshq.test/v1/{z}/{x}/{y}.pbf'], maxzoom: 14, attribution: ATTRIBUTION })
    return new Response(new Uint8Array(0), { status: 204 })
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = original
  document.body.innerHTML = ''
})

const wait = (ms = 20): Promise<void> => new Promise(r => setTimeout(r, ms))

describe('styles.mapshq', () => {
  test('points the basemap at the host\'s TileJSON, with no source-layer remapping', () => {
    const style = styles.mapshq()
    const [source] = Object.values(style.sources) as any[]
    expect(source.url).toBe('https://tiles.mapshq.org/tiles.json')
    expect(source.tiles).toBeUndefined()
    expect(source.attribution).toBeUndefined()
    expect(style.layers.some((l: any) => l['source-layer'] === 'transportation')).toBe(true)
    expect(styles.mapshq({ baseUrl: 'https://tiles.mapshq.test/' }).sources).toMatchObject({ [Object.keys(style.sources)[0]!]: { url: 'https://tiles.mapshq.test/tiles.json' } })
  })

  test('light by default, dark on request', () => {
    const bg = (s: any): unknown => s.layers.find((l: any) => l.type === 'background')?.paint?.['background-color']
    expect(styles.mapshq().name).toBe('MapsHQ light')
    expect(styles.mapshq({ theme: 'dark' }).name).toBe('MapsHQ dark')
    expect(bg(styles.mapshq())).toBe(bg(styles.light({ url: 'x' })))
    expect(bg(styles.mapshq({ theme: 'dark' }))).toBe(bg(styles.dark({ url: 'x' })))
  })

  test('carries the key as a header for its own host only, never in a URL', () => {
    const style = styles.mapshq({ key: KEY })
    expect(style.metadata?.['ts-maps:request-headers']).toEqual({ 'https://tiles.mapshq.org/': { 'X-MapsHQ-Key': KEY } })
    expect(JSON.stringify(style.sources)).not.toContain(KEY)
    expect(styles.mapshq().metadata?.['ts-maps:request-headers']).toBeUndefined()
  })

  test('the query fallback puts the key on the TileJSON URL instead', () => {
    const style = styles.mapshq({ key: KEY, keyTransport: 'query' })
    expect((Object.values(style.sources)[0] as any).url).toBe(`https://tiles.mapshq.org/tiles.json?key=${KEY}`)
    expect(style.metadata?.['ts-maps:request-headers']).toBeUndefined()
  })

  test('tiles from resolveTileJSON, with a fallback host, are used as given', () => {
    const style = styles.mapshq({ key: KEY, tiles: 'https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf' })
    expect((Object.values(style.sources)[0] as any).tiles).toEqual(['https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf'])
  })

  test('on a map, the TileJSON and tiles are asked with the key header, and its attribution shows', async () => {
    const container = document.createElement('div')
    container.style.width = '400px'
    container.style.height = '300px'
    document.body.appendChild(container)
    const map = new Map(container, { center: [40, -74], zoom: 3, zoomAnimation: false, style: styles.mapshq({ key: KEY, baseUrl: 'https://tiles.mapshq.test' }) })
    await wait()
    const tilejson = seen.find(s => s.url.endsWith('/tiles.json'))
    expect(tilejson).toEqual({ url: 'https://tiles.mapshq.test/tiles.json', key: KEY })
    let layer: any
    map.eachLayer((l: any) => {
      if (l instanceof VectorTileMapLayer)
        layer = l
    })
    await layer._fetchTileBytes('https://tiles.mapshq.test/v1/3/2/3.pbf', { abort: new AbortController() })
    expect(seen.at(-1)).toEqual({ url: 'https://tiles.mapshq.test/v1/3/2/3.pbf', key: KEY })
    // Another host is never sent the key.
    await layer._fetchTileBytes('https://elsewhere.test/3/2/3.pbf', { abort: new AbortController() })
    expect(seen.at(-1)).toEqual({ url: 'https://elsewhere.test/3/2/3.pbf', key: null })
    expect((map as any).attributionControl._container.textContent).toContain('MapsHQ')

    // A style without the key takes its headers away.
    map.setStyle(styles.light({ tiles: 'https://tiles.mapshq.test/v1/{z}/{x}/{y}.pbf' }))
    await layer._fetchTileBytes('https://tiles.mapshq.test/v1/3/2/4.pbf', { abort: new AbortController() })
    expect(seen.at(-1)?.key).toBeNull()
    expect((map as any)._transformRequest).toBeUndefined()
    map.remove()
  })
})
