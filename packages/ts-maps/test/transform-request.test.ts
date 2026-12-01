import type { RequestTransformFunction, ResourceType } from '../src/core-map'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { composeTransform, headersFor, Map, requestInitFor, TileLayer, transformRequestFor, VectorTileMapLayer } from '../src/core-map'
import { downloadResourceType } from '../src/core-map/offline/OfflineMaps'
import { cachedFetch, TileCache } from '../src/core-map/storage'
import { resolveTileJSON } from '../src/core-map/styles/tilejson'

interface Seen {
  url: string
  headers: Record<string, string>
  credentials?: string
}

let seen: Seen[] = []
let original: typeof fetch

beforeEach(() => {
  seen = []
  original = globalThis.fetch
  globalThis.fetch = (async (input: any, init: RequestInit = {}) => {
    const headers: Record<string, string> = {}
    new Headers(init.headers).forEach((v, k) => {
      headers[k] = v
    })
    const url = String(input)
    seen.push({ url, headers, credentials: init.credentials })
    if (url.includes('tiles.json'))
      return Response.json({ tiles: ['https://tiles.test/v/{z}/{x}/{y}.pbf'], maxzoom: 14 })
    if (url.includes('style.json'))
      return Response.json({ version: 8, sources: {}, layers: [] })
    if (url.endsWith('.json'))
      return Response.json({ dot: { x: 0, y: 0, width: 1, height: 1 } })
    return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'application/octet-stream' } })
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = original
  document.body.innerHTML = ''
})

const KEYED: RequestTransformFunction = (url, type) => url.includes('.test') ? { url, headers: { 'X-Key': `k-${type}` } } : undefined

function makeMap(options: Record<string, unknown> = {}): Map {
  const container = document.createElement('div')
  container.style.width = '400px'
  container.style.height = '400px'
  document.body.appendChild(container)
  return new Map(container, { zoomAnimation: false, fadeAnimation: false, ...options })
}

const wait = (ms = 10): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))
const header = (fragment: string): string | undefined => seen.find(s => s.url.includes(fragment))?.headers['x-key']

function vectorLayer(map: Map, options: Record<string, unknown> = {}): any {
  const layer: any = new VectorTileMapLayer('https://tiles.test/v/{z}/{x}/{y}.pbf', options as any)
  layer._map = map
  return layer
}

describe('transformRequestFor and requestInitFor', () => {
  test('no hook, or a hook returning nothing, leaves a request alone', () => {
    expect(transformRequestFor(undefined, 'https://a', 'Tile')).toBeUndefined()
    expect(transformRequestFor(() => undefined, 'https://a', 'Tile')).toBeUndefined()
    const init = { method: 'GET' }
    expect(requestInitFor(undefined, init)).toBe(init)
  })

  test('the hook sees the url and resource type; a missing url keeps the original', () => {
    const calls: Array<[string, ResourceType]> = []
    const params = transformRequestFor((url, type) => {
      calls.push([url, type])
      return { headers: { A: '1' } } as any
    }, 'https://a/1.pbf', 'Glyphs')
    expect(calls).toEqual([['https://a/1.pbf', 'Glyphs']])
    expect(params).toEqual({ url: 'https://a/1.pbf', headers: { A: '1' } })
  })

  test('headers merge over the request\'s own; credentials are set', () => {
    const init = requestInitFor({ url: 'x', headers: { 'X-Key': 'k' }, credentials: 'include' }, { headers: { Accept: 'a' }, cache: 'no-cache' })
    expect(new Headers(init.headers).get('x-key')).toBe('k')
    expect(new Headers(init.headers).get('accept')).toBe('a')
    expect(init.credentials).toBe('include')
    expect(init.cache).toBe('no-cache')
  })
})

describe('the map applies transformRequest', () => {
  test('to vector tiles', async () => {
    const map = makeMap({ transformRequest: KEYED })
    const layer = vectorLayer(map)
    await layer._fetchTileBytes('https://tiles.test/v/1/0/0.pbf', { abort: new AbortController() })
    expect(header('/v/1/0/0.pbf')).toBe('k-Tile')
  })

  test('rewriting the url and setting credentials', async () => {
    const map = makeMap({ transformRequest: (url: string) => ({ url: `${url}?sig=abc`, credentials: 'include' as const }) })
    await vectorLayer(map)._fetchTileBytes('https://tiles.test/v/2/0/0.pbf', { abort: new AbortController() })
    expect(seen[0]).toMatchObject({ url: 'https://tiles.test/v/2/0/0.pbf?sig=abc', credentials: 'include' })
  })

  test('with no hook, a tile request is as before', async () => {
    const map = makeMap()
    await vectorLayer(map)._fetchTileBytes('https://tiles.test/v/3/0/0.pbf', { abort: new AbortController() })
    expect(seen[0]).toMatchObject({ url: 'https://tiles.test/v/3/0/0.pbf', headers: {} })
  })

  test('setTransformRequest applies to the next request without reloading the style', async () => {
    const map = makeMap()
    const layer = vectorLayer(map)
    await layer._fetchTileBytes('https://tiles.test/v/4/0/0.pbf', { abort: new AbortController() })
    map.setTransformRequest(url => ({ url, headers: { 'X-Key': 'rotated' } }))
    await layer._fetchTileBytes('https://tiles.test/v/4/0/1.pbf', { abort: new AbortController() })
    map.setTransformRequest(null)
    await layer._fetchTileBytes('https://tiles.test/v/4/0/2.pbf', { abort: new AbortController() })
    expect(header('/v/4/0/0.pbf')).toBeUndefined()
    expect(header('/v/4/0/1.pbf')).toBe('rotated')
    expect(header('/v/4/0/2.pbf')).toBeUndefined()
    expect(map.options.transformRequest).toBeUndefined()
  })

  test('to glyphs', async () => {
    const map = makeMap({ transformRequest: KEYED, style: { version: 8, sources: {}, layers: [], glyphs: 'https://fonts.test/{fontstack}/{range}.pbf' } })
    await map.getGlyphSource().load('Noto Sans', 65).catch(() => {})
    expect(header('fonts.test/Noto%20Sans/0-255.pbf') ?? header('fonts.test/Noto Sans/0-255.pbf')).toBe('k-Glyphs')
  })

  test('to the sprite index and, with headers, the sprite image', async () => {
    const map = makeMap({ transformRequest: KEYED })
    map.setStyle({ version: 8, sources: {}, layers: [], sprite: 'https://sprites.test/basic' } as any)
    await wait(30)
    expect(header('sprites.test/basic') ?? '').toMatch(/^k-Sprite/)
    expect(seen.find(s => /basic(@2x)?\.json/.test(s.url))?.headers['x-key']).toBe('k-SpriteJSON')
    expect(seen.find(s => /basic(@2x)?\.png/.test(s.url))?.headers['x-key']).toBe('k-SpriteImage')
  })

  test('to TileJSON and the style document', async () => {
    const map = makeMap({ transformRequest: KEYED })
    map.setStyle('https://styles.test/style.json')
    await wait(20)
    expect(header('style.json')).toBe('k-Style')
    map.setStyle({ version: 8, sources: { v: { type: 'vector', url: 'https://tiles.test/tiles.json' } }, layers: [] } as any)
    await wait(20)
    expect(header('tiles.json')).toBe('k-Source')
  })

  test('to raster tiles, fetched as bytes when the hook adds headers', async () => {
    const map = makeMap({ transformRequest: KEYED })
    const layer: any = new TileLayer('https://raster.test/{z}/{x}/{y}.png')
    layer._map = map
    const img: any = document.createElement('img')
    layer._resolveOnline(img, 'https://raster.test/1/0/0.png')
    await wait(10)
    expect(header('raster.test/1/0/0.png')).toBe('k-Tile')
    // A hook that only rewrites the URL keeps the plain <img> path.
    map.setTransformRequest(url => ({ url: `${url}?v=2` }))
    layer._resolveOnline(img, 'https://raster.test/1/0/1.png')
    expect(img.src).toContain('1/0/1.png?v=2')
  })

  test('to PMTiles archive range requests', async () => {
    const map = makeMap()
    expect(map._archiveFetch()).toBeUndefined()
    map.setTransformRequest(KEYED)
    const archiveFetch = map._archiveFetch()!
    expect(map._archiveFetch()).toBe(archiveFetch)
    await archiveFetch('https://archives.test/planet.pmtiles', { headers: { Range: 'bytes=0-16383' } })
    expect(seen[0]!.headers).toEqual({ 'range': 'bytes=0-16383', 'x-key': 'k-Tile' })
  })
})

describe('caches key on the url before the hook', () => {
  test('a header that changes between loads still hits the cache', async () => {
    const map = makeMap({ transformRequest: () => ({ url: 'https://tiles.test/v/5/0/0.pbf?sig=one', headers: { 'X-Key': 'one' } }) })
    const cache = new TileCache()
    const layer = vectorLayer(map)
    layer._offlineCache = cache
    await layer._fetchTileBytes('https://tiles.test/v/5/0/0.pbf', { abort: new AbortController() })
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({ url: 'https://tiles.test/v/5/0/0.pbf?sig=one', headers: { 'x-key': 'one' } })
    expect(await cache.get('https://tiles.test/v/5/0/0.pbf')).toBeDefined()

    map.setTransformRequest(() => ({ url: 'https://tiles.test/v/5/0/0.pbf?sig=two', headers: { 'X-Key': 'two' } }))
    const again = await layer._fetchTileBytes('https://tiles.test/v/5/0/0.pbf', { abort: new AbortController() })
    expect(seen).toHaveLength(1)
    expect([...again]).toEqual([1, 2, 3])
  })

  test('cachedFetch asks the network with the request given and stores under the url', async () => {
    const cache = new TileCache()
    const res = await cachedFetch('https://a.test/t.pbf', { cache, request: { url: 'https://a.test/t.pbf?k=1', init: { headers: { 'X-Key': 'k' } } } })
    expect(res.fromCache).toBe(false)
    expect(seen[0]).toMatchObject({ url: 'https://a.test/t.pbf?k=1', headers: { 'x-key': 'k' } })
    expect((await cachedFetch('https://a.test/t.pbf', { cache })).fromCache).toBe(true)
  })
})

describe('outside the map', () => {
  test('resolveTileJSON asks through a transformRequest', async () => {
    const found = await resolveTileJSON('https://tiles.test/tiles.json', { storage: null, transformRequest: KEYED })
    expect(found?.tiles).toBe('https://tiles.test/v/{z}/{x}/{y}.pbf')
    expect(header('tiles.json')).toBe('k-Source')
  })

  test('downloads are told what they are fetching', () => {
    const map: any = {
      _styleUrl: 'https://s.test/style.json',
      _style: { spec: { sprite: 'https://s.test/sprite', glyphs: 'https://s.test/fonts/{fontstack}/{range}.pbf' } },
    }
    expect(downloadResourceType('https://s.test/style.json', map)).toBe('Style')
    expect(downloadResourceType('https://s.test/sprite@2x.json', map)).toBe('SpriteJSON')
    expect(downloadResourceType('https://s.test/sprite.png', map)).toBe('SpriteImage')
    expect(downloadResourceType('https://s.test/fonts/Noto/0-255.pbf', map)).toBe('Glyphs')
    expect(downloadResourceType('https://s.test/v/1/2/3.pbf', map)).toBe('Tile')
  })
})

describe('requestHeaders, the serialisable form', () => {
  test('adds headers by url prefix only', () => {
    const transform = composeTransform(undefined, { 'https://tiles.test/': { 'X-Key': 'a' }, 'https://tiles.test/v/': { 'X-Extra': 'b' } })!
    expect(transform('https://tiles.test/v/1/0/0.pbf', 'Tile')).toEqual({ url: 'https://tiles.test/v/1/0/0.pbf', headers: { 'X-Key': 'a', 'X-Extra': 'b' } })
    expect(transform('https://other.test/v/1/0/0.pbf', 'Tile')).toBeUndefined()
    expect(composeTransform(undefined, {})).toBeUndefined()
    expect(headersFor(undefined, 'x')).toBeUndefined()
  })

  test('sit under what transformRequest returns', () => {
    const transform = composeTransform(url => ({ url: `${url}?s=1`, headers: { 'X-Key': 'hook' } }), { 'https://tiles.test/': { 'X-Key': 'plain', 'X-Other': 'o' } })!
    expect(transform('https://tiles.test/a', 'Tile')).toEqual({ url: 'https://tiles.test/a?s=1', headers: { 'X-Key': 'hook', 'X-Other': 'o' } })
  })

  test('the map option and setRequestHeaders reach tile requests', async () => {
    const map = makeMap({ requestHeaders: { 'https://tiles.test/': { 'X-Key': 'first' } } })
    const layer = vectorLayer(map)
    await layer._fetchTileBytes('https://tiles.test/v/6/0/0.pbf', { abort: new AbortController() })
    map.setRequestHeaders({ 'https://tiles.test/': { 'X-Key': 'second' } })
    await layer._fetchTileBytes('https://tiles.test/v/6/0/1.pbf', { abort: new AbortController() })
    map.setRequestHeaders(null)
    await layer._fetchTileBytes('https://tiles.test/v/6/0/2.pbf', { abort: new AbortController() })
    expect(header('/v/6/0/0.pbf')).toBe('first')
    expect(header('/v/6/0/1.pbf')).toBe('second')
    expect(header('/v/6/0/2.pbf')).toBeUndefined()
  })
})
