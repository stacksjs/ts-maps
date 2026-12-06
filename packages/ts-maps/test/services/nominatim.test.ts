import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { NominatimGeocoder } from '../../src/core-map/services/providers/Nominatim'

type FetchInput = Parameters<typeof fetch>[0]
type FetchInit = Parameters<typeof fetch>[1]

interface FetchCall {
  url: string
  init?: FetchInit
}

const originalFetch = globalThis.fetch

function mockFetch(handler: (req: FetchCall) => unknown): { calls: FetchCall[] } {
  const calls: FetchCall[] = []
  globalThis.fetch = (async (input: FetchInput, init?: FetchInit) => {
    const url = typeof input === 'string' ? input : (input as URL).toString()
    const call: FetchCall = { url, init }
    calls.push(call)
    const body = handler(call)
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => body,
    } as Response
  }) as typeof fetch
  return { calls }
}

const parisResponse = [
  {
    place_id: 1,
    osm_type: 'relation',
    osm_id: 7444,
    lat: '48.8566',
    lon: '2.3522',
    display_name: 'Paris, Île-de-France, France',
    class: 'boundary',
    type: 'administrative',
    importance: 0.85,
    boundingbox: ['48.815573', '48.902145', '2.224199', '2.469921'],
    address: { city: 'Paris', country: 'France', country_code: 'fr' },
  },
]

const reverseResponse = {
  place_id: 42,
  osm_type: 'way',
  osm_id: 100,
  lat: '48.8584',
  lon: '2.2945',
  display_name: 'Eiffel Tower, Paris, France',
  class: 'tourism',
  type: 'attraction',
  importance: 0.5,
  boundingbox: ['48.858', '48.859', '2.294', '2.295'],
  address: { tourism: 'Eiffel Tower' },
}

describe('NominatimGeocoder', () => {
  beforeEach(() => {
    // fresh handler per test
  })
  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  test('exposes stable provider name', () => {
    expect(new NominatimGeocoder().name).toBe('nominatim')
  })

  test('returns empty array for empty query without calling fetch', async () => {
    const { calls } = mockFetch(() => [])
    const geo = new NominatimGeocoder()
    const out = await geo.search('')
    expect(out).toEqual([])
    expect(calls.length).toBe(0)
  })

  test('search parses Nominatim shape into GeocodingResult', async () => {
    mockFetch(() => parisResponse)
    const geo = new NominatimGeocoder()
    const results = await geo.search('Paris')
    expect(results.length).toBe(1)
    const r = results[0]
    expect(r.text).toBe('Paris, Île-de-France, France')
    expect(r.center).toEqual({ lat: 48.8566, lng: 2.3522 })
    expect(r.bbox).toEqual([2.224199, 48.815573, 2.469921, 48.902145])
    expect(r.placeType).toBe('region')
    expect(r.relevance).toBeCloseTo(0.85, 5)
  })

  test('search composes URL params correctly', async () => {
    const { calls } = mockFetch(() => [])
    const geo = new NominatimGeocoder()
    await geo.search('Berlin', { limit: 3, language: 'en', countries: ['de'], bbox: [13, 52, 14, 53] })
    expect(calls.length).toBe(1)
    const url = new URL(calls[0].url)
    expect(url.pathname).toBe('/search')
    expect(url.searchParams.get('q')).toBe('Berlin')
    expect(url.searchParams.get('limit')).toBe('3')
    expect(url.searchParams.get('accept-language')).toBe('en')
    expect(url.searchParams.get('countrycodes')).toBe('de')
    expect(url.searchParams.get('viewbox')).toBe('13,53,14,52')
    expect(url.searchParams.get('bounded')).toBe('1')
  })

  test('sends polite User-Agent header', async () => {
    const { calls } = mockFetch(() => [])
    const geo = new NominatimGeocoder({ userAgent: 'my-app/1.0' })
    await geo.search('Tokyo')
    const headers = (calls[0].init?.headers ?? {}) as Record<string, string>
    expect(headers['User-Agent']).toBe('my-app/1.0')
  })

  test('defaults User-Agent to ts-maps', async () => {
    const { calls } = mockFetch(() => [])
    await new NominatimGeocoder().search('NYC')
    const headers = (calls[0].init?.headers ?? {}) as Record<string, string>
    expect(headers['User-Agent']).toBe('ts-maps')
  })

  test('reverse returns single result', async () => {
    mockFetch(() => reverseResponse)
    const geo = new NominatimGeocoder()
    const out = await geo.reverse({ lat: 48.8584, lng: 2.2945 })
    expect(out.length).toBe(1)
    expect(out[0].text).toBe('Eiffel Tower, Paris, France')
    expect(out[0].placeType).toBe('poi')
  })

  test('reverse returns empty when server reports an error', async () => {
    mockFetch(() => ({ error: 'Unable to geocode' }))
    const out = await new NominatimGeocoder().reverse({ lat: 0, lng: 0 })
    expect(out).toEqual([])
  })

  test('rejects on non-ok response', async () => {
    globalThis.fetch = (async () => ({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      json: async () => ({}),
    } as Response)) as unknown as typeof fetch
    const geo = new NominatimGeocoder()
    await expect(geo.search('Lagos')).rejects.toThrow(/500/)
  })

  test('a 429 backs off with a RateLimitError', async () => {
    globalThis.fetch = (async () => new Response('', { status: 429, headers: { 'Retry-After': '60' } })) as unknown as typeof fetch
    const geo = new NominatimGeocoder()
    await expect(geo.search('Lagos')).rejects.toThrow(/rate-limited/)
  })

  test('supports AbortSignal', async () => {
    globalThis.fetch = (async (_input: FetchInput, init?: FetchInit) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })
    }) as typeof fetch
    const geo = new NominatimGeocoder()
    const controller = new AbortController()
    const p = geo.search('Cairo', { signal: controller.signal })
    controller.abort()
    await expect(p).rejects.toThrow(/aborted/)
  })

  test('respects custom baseUrl', async () => {
    const { calls } = mockFetch(() => [])
    const geo = new NominatimGeocoder({ baseUrl: 'https://nominatim.example.com/' })
    await geo.search('Rome')
    expect(calls[0].url.startsWith('https://nominatim.example.com/search?')).toBe(true)
  })
})

describe('NominatimGeocoder and the usage policy', () => {
  test('the public server is not for autocomplete; your own is', () => {
    expect(new NominatimGeocoder().autocomplete).toBe(false)
    expect(new NominatimGeocoder({ baseUrl: 'https://nominatim.example.org' }).autocomplete).toBe(true)
    expect(new NominatimGeocoder({ autocomplete: true }).autocomplete).toBe(true)
  })

  test('requests asked for together all run, in order, spaced apart', async () => {
    const order: string[] = []
    const at: number[] = []
    const fetcher = (async (input: FetchInput) => {
      order.push(new URL(String(input)).searchParams.get('q')!)
      at.push(Date.now())
      return { ok: true, status: 200, statusText: 'OK', json: async () => [] } as unknown as Response
    }) as typeof fetch
    const geocoder = new NominatimGeocoder({ fetch: fetcher, interval: 40 })
    await Promise.all(['a', 'b', 'c'].map(q => geocoder.search(q)))
    expect(order).toEqual(['a', 'b', 'c'])
    expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(35)
    expect(at[2]! - at[1]!).toBeGreaterThanOrEqual(35)
  })

  test('aborting a queued spaced request cancels its timer and does not delay subsequent requests', async () => {
    const order: string[] = []
    const at: number[] = []
    const fetcher = (async (input: FetchInput) => {
      order.push(new URL(String(input)).searchParams.get('q')!)
      at.push(Date.now())
      return { ok: true, status: 200, statusText: 'OK', json: async () => [] } as unknown as Response
    }) as typeof fetch

    const geocoder = new NominatimGeocoder({ fetch: fetcher, interval: 80 })
    const abort2 = new AbortController()
    const abort3 = new AbortController()

    const p1 = geocoder.search('first')
    const p2 = geocoder.search('second', { signal: abort2.signal }).then(() => null, err => err)
    const p3 = geocoder.search('third', { signal: abort3.signal }).then(() => null, err => err)
    const p4 = geocoder.search('fourth')

    // Abort the two middle requests immediately while they wait in the queue.
    const tAbort = Date.now()
    abort2.abort()
    abort3.abort()

    const [err2, err3] = await Promise.all([p2, p3])
    expect(err2).toMatchObject({ name: 'AbortError' })
    expect(err3).toMatchObject({ name: 'AbortError' })
    // Rejections must happen immediately, not after waiting 80ms-160ms.
    expect(Date.now() - tAbort).toBeLessThan(40)

    await Promise.all([p1, p4])
    expect(order).toEqual(['first', 'fourth'])
    // 'fourth' runs after a single 80ms gap, not 3 * 80ms (240ms) wasted on aborted slots.
    const gap = at[1]! - at[0]!
    expect(gap).toBeGreaterThanOrEqual(70)
    expect(gap).toBeLessThan(180)
  })
})
