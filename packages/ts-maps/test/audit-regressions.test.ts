import { describe, expect, test } from 'bun:test'
import { AttributionControl } from '../src/core-map/control/AttributionControl'
import { LayersControl } from '../src/core-map/control/LayersControl'
import { ImageOverlay } from '../src/core-map/layer/ImageOverlay'
import { KeyboardHandler } from '../src/core-map/map/handler/KeyboardHandler'
import { computeTileCoords } from '../src/core-map/storage/offlineRegion'
import { cachedFetch } from '../src/core-map/storage/cachedFetch'
import { TileCache } from '../src/core-map/storage/TileCache'
import { parseColor } from '../src/core-map/style-spec/expressions/Color'
import { compile } from '../src/core-map/style-spec/expressions/compile'
import { convertLegacyFilter } from '../src/core-map/style-spec/expressions/legacyFilter'
import { createSessionToken } from '../src/core-map/services/session'
import { MapsHQAddressVerifier, MapsHQError, MapsHQGeocoder, MapsHQQuotaError, mapsHQError } from '../src/core-map/services/providers/MapsHQ'
import { GeocoderChain } from '../src/core-map/services/providers/Chain'
import { RouteBuilder } from '../src/core-map/services/route-builder'
import { ValhallaIsochrone, ValhallaMatrix } from '../src/core-map/services/providers/Valhalla'
import { decodeMvtFlat } from '../src/core-map/workers/decodeMvtFlat'
import { createTileWorker } from '../src/worker/tile-worker'

describe('audit regressions — class-field invariants', () => {
  test('ImageOverlay preserves _url set in initialize() and honours opacity: 0', () => {
    const overlay = new ImageOverlay('https://example.com/map.png', [[0, 0], [1, 1]])
    expect(overlay._url).toBe('https://example.com/map.png')
    overlay.setStyle({ opacity: 0 })
    expect(overlay.options!.opacity).toBe(0)
  })

  test('KeyboardHandler retains _panKeys and _zoomKeys populated in initialize()', () => {
    const fakeMap = { options: { keyboardPanDelta: 80, zoomDelta: 1 } }
    const handler = new KeyboardHandler(fakeMap as any)
    expect(handler._panKeys.ArrowLeft).toEqual([-80, 0])
    expect(handler._zoomKeys.Equal).toBe(1)
  })

  test('LayersControl preserves _lastZIndex incremented in initialize()', () => {
    const zIndexes: number[] = []
    const mkLayer = () => ({ setZIndex: (z: number) => zIndexes.push(z) })
    const ctrl = new LayersControl({ a: mkLayer(), b: mkLayer() })
    expect(ctrl._lastZIndex).toBe(2)
    ctrl.addOverlay(mkLayer(), 'c')
    expect(zIndexes).toEqual([1, 2, 3])
  })
})

describe('audit regressions — security & sanitization', () => {
  test('AttributionControl sanitizes unsafe HTML while preserving safe https links', () => {
    const ctrl = new AttributionControl({ prefix: false })
    const fakeMap = { _layers: {}, on() {}, off() {} }
    ;(ctrl as any)._map = fakeMap
    const el = ctrl.onAdd(fakeMap)
    ctrl.addAttribution('&copy; <a href="https://osm.org/copyright">OSM</a> &mdash; <img src=x onerror=alert(1)> <a href="javascript:alert(2)">bad</a>')
    expect(el.innerHTML).toContain('href="https://osm.org/copyright"')
    expect(el.innerHTML).toContain('rel="noopener noreferrer"')
    expect(el.textContent).toContain('©')
    expect(el.textContent).toContain('—')
    expect(el.textContent).not.toContain('&copy;')
    expect(el.innerHTML).not.toContain('<img')
    expect(el.innerHTML).not.toContain('javascript:')
  })

  test('AttributionControl leaves out its prefix when a source already credits the same name', () => {
    const ctrl = new AttributionControl()
    const fakeMap = { _layers: {}, on() {}, off() {} }
    ;(ctrl as any)._map = fakeMap
    const el = ctrl.onAdd(fakeMap)
    ctrl.addAttribution('&copy; OpenStreetMap contributors')
    expect(el.textContent).toBe('MapsHQ | © OpenStreetMap contributors')
    ctrl.addAttribution('© MapsHQ © OpenMapTiles')
    expect(el.textContent).not.toContain('MapsHQ |')
    expect(el.textContent!.match(/MapsHQ/g)).toHaveLength(1)
    // A name inside a longer word is not a credit.
    ctrl.removeAttribution('© MapsHQ © OpenMapTiles')
    ctrl.addAttribution('© MapsHQLabs')
    expect(el.textContent!.startsWith('MapsHQ |')).toBe(true)
  })

  test('tile-worker rejects %2e%2e traversal and never caches keyed TileJSON', async () => {
    const worker = createTileWorker({
      tileStore: { origin: 'https://tiles.example.com', prefix: '_tiles/' },
    })
    const bucket = {
      async get(key: string) {
        if (key === 'tiles.json') {
          const doc = JSON.stringify({ tilejson: '3.0.0', tiles: ['pmtiles://https://tiles.example.com/planet/2026.pmtiles'] })
          return { key, size: doc.length, etag: 'v1', body: new ReadableStream(), text: async () => doc } as any
        }
        return null
      },
      async head() { return null },
    }
    const ctx = { waitUntil() {} }
    const env = { TILES: bucket } as any

    const trav = await worker.fetch(new Request('https://tiles.example.com/planet%2F..%2Fsecret/0/0/0.pbf'), env, ctx)
    expect(trav.status).toBe(400)

    const internalObj = await worker.fetch(new Request('https://tiles.example.com/_tiles/planet/0/0/0.pbf'), env, ctx)
    expect(internalObj.status).toBe(404)

    const keyedJson = await worker.fetch(new Request('https://tiles.example.com/tiles.json?key=pk_abc'), env, ctx)
    expect(keyedJson.status).toBe(200)
    expect(keyedJson.headers.get('Cache-Control')).toBe('no-store')
    const parsed = await keyedJson.json() as { tiles: string[] }
    expect(parsed.tiles[0]).toContain('?key=pk_abc')
  })
})

describe('audit regressions — expressions, MVT & storage', () => {
  test('parseColor rejects invalid 6/8-digit hex strings instead of returning black', () => {
    expect(parseColor('#zzzzzz')).toBeNull()
    expect(parseColor('#12345g')).toBeNull()
    expect(parseColor('#112233zz')).toBeNull()
    expect(parseColor('#ff0000')).toEqual([1, 0, 0, 1])
  })

  test('interpolate blends dynamic case/match stops instead of stepping', () => {
    const expr = compile(['interpolate', ['linear'], ['zoom'], 0, ['case', ['==', ['get', 'a'], 1], 2, 4], 10, 20], 'value')
    const val = expr.evaluate({ zoom: 5, feature: { type: 1, properties: { a: 2 } } })
    expect(val).toBe(12)
  })

  test('convertLegacyFilter does not rewrite modern in/== expressions with array RHS', () => {
    const modern = ['in', 'Bridge', ['get', 'name']]
    expect(convertLegacyFilter(modern)).toEqual(modern)
  })

  test('decodeMvtFlat decodes >53-bit uint64 feature IDs without throwing', () => {
    // Minimal MVT tile: Layer(tag=3) { name="l"(1), extent=4096(5), feature(2) { id=2^60(1), type=POINT(3), geometry=[9,0,0](4) } }
    const encodeVarint = (n: bigint): number[] => {
      const out: number[] = []
      let v = n
      while (v >= 0x80n) {
        out.push(Number((v & 0x7Fn) | 0x80n))
        v >>= 7n
      }
      out.push(Number(v))
      return out
    }
    const lenDelim = (tag: number, bytes: number[]): number[] => [
      (tag << 3) | 2,
      ...encodeVarint(BigInt(bytes.length)),
      ...bytes,
    ]
    const feature = [
      (1 << 3) | 0, ...encodeVarint(1n << 60n),
      (3 << 3) | 0, 1,
      ...lenDelim(4, [9, 0, 0]),
    ]
    const layer = [
      ...lenDelim(1, [0x6C]), // "l"
      ...lenDelim(2, feature),
      (5 << 3) | 0, ...encodeVarint(4096n),
    ]
    const tileBytes = new Uint8Array(lenDelim(3, layer))
    const decoded = decodeMvtFlat(tileBytes)
    expect(decoded.layers.length).toBe(1)
    expect(decoded.layers[0]!.ids[0]).toBe(Number(1n << 60n))
  })

  test('cachedFetch refuses to cache non-OK HTTP error responses', async () => {
    const cache = new TileCache()
    const origFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response('Server Error', { status: 500 })) as unknown as typeof fetch
    try {
      await expect(cachedFetch('https://tiles.example.com/0/0/0.pbf', { cache })).rejects.toThrow(/HTTP 500/)
      expect(await cache.get('https://tiles.example.com/0/0/0.pbf')).toBeUndefined()
    }
    finally {
      globalThis.fetch = origFetch
    }
  })

  test('computeTileCoords handles antimeridian-crossing bounds without inverting', () => {
    const coords = computeTileCoords({ west: 170, south: -10, east: -170, north: 10 }, [2, 2])
    const xs = new Set(coords.map(c => c.x))
    expect(xs.has(3)).toBe(true)
    expect(xs.has(0)).toBe(true)
    expect(xs.has(1)).toBe(false)
    expect(xs.has(2)).toBe(false)
  })
})

describe('audit regressions — services & MapsHQ contract', () => {
  test('createSessionToken fallback emits RFC 4122 UUID v4 when randomUUID is absent', () => {
    const origCrypto = globalThis.crypto
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: { getRandomValues: (arr: Uint8Array) => origCrypto.getRandomValues(arr) },
    })
    try {
      const token = createSessionToken()
      expect(token).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    }
    finally {
      Object.defineProperty(globalThis, 'crypto', { configurable: true, value: origCrypto })
    }
  })

  test('MapsHQAddressVerifier throws MapsHQError on 404 instead of returning null', async () => {
    const verifier = new MapsHQAddressVerifier({
      apiKey: 'mapshq_pk_test',
      fetch: (async () => Response.json({ code: 'not_found', detail: 'Route missing' }, { status: 404 })) as unknown as typeof fetch,
    })
    await expect(verifier.verify({ line: '1 Main St', city: 'LA', postalCode: '90001' })).rejects.toBeInstanceOf(MapsHQError)
  })

  test('MapsHQGeocoder forwards types param and mapsHQError falls back to body.request_id/reset_at', async () => {
    let seenUrl = ''
    const geocoder = new MapsHQGeocoder({
      apiKey: 'mapshq_pk_test',
      fetch: (async (url: string | URL | Request) => {
        seenUrl = String(url)
        return Response.json({ results: [], attribution: '© MapsHQ' })
      }) as unknown as typeof fetch,
    })
    await geocoder.suggest('10 Downing', { types: ['address'] })
    expect(new URL(seenUrl).searchParams.get('types')).toBe('address')

    const resetAt = new Date(Date.now() + 60_000).toISOString()
    const err = await mapsHQError(Response.json({ code: 'quota_exceeded', detail: 'Used up', request_id: 'req-123', reset_at: resetAt }, { status: 429 }))
    expect(err).toBeInstanceOf(MapsHQQuotaError)
    expect((err as MapsHQQuotaError).requestId).toBe('req-123')
    expect((err as MapsHQQuotaError).resetAt).toBeInstanceOf(Date)
  })

  test('GeocoderChain propagates autocomplete and attribution', async () => {
    const member = {
      name: 'mock',
      autocomplete: false,
      attribution: '© Mock',
      async search() { return [{ text: 'A', center: { lat: 0, lng: 0 } }] },
      async reverse() { return [] },
    }
    const chain = new GeocoderChain([member])
    expect(chain.autocomplete).toBe(false)
    await chain.search('A')
    expect(chain.attribution).toBe('© Mock')
  })

  test('RouteBuilder.closeLoop() queues behind in-flight add() calls', async () => {
    const builder = new RouteBuilder({
      router: async (from, to) => [from, to],
    })
    const p1 = builder.add({ lat: 0, lng: 0 })
    const p2 = builder.add({ lat: 0, lng: 1 })
    const p3 = builder.closeLoop()
    await Promise.all([p1, p2, p3])
    expect(builder.isLoop).toBe(true)
    expect(builder.waypoints.length).toBe(3)
  })

  test('ValhallaMatrix maps null unreachable cells to Infinity and ValhallaIsochrone converts meters to km', async () => {
    const origFetch = globalThis.fetch
    let seenBody: any
    globalThis.fetch = (async (_url: any, init?: RequestInit) => {
      seenBody = JSON.parse(String(init?.body ?? '{}'))
      if (seenBody.contours)
        return Response.json({ features: [{ properties: { contour: 5 }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } }] })
      return Response.json({ sources_to_targets: [[{ time: null, distance: null }]] })
    }) as unknown as typeof fetch
    try {
      const matrix = await new ValhallaMatrix().getMatrix([{ lat: 0, lng: 0 }], [{ lat: 1, lng: 1 }])
      expect(matrix.durations?.[0]?.[0]).toBe(Number.POSITIVE_INFINITY)
      expect(matrix.distances?.[0]?.[0]).toBe(Number.POSITIVE_INFINITY)

      const iso = await new ValhallaIsochrone().getIsochrones({ lat: 0, lng: 0 }, { contours: [5000], contourMetric: 'distance' })
      expect(seenBody.contours).toEqual([{ distance: 5 }])
      expect(iso[0]?.contour).toBe(5000)
    }
    finally {
      globalThis.fetch = origFetch
    }
  })
})
