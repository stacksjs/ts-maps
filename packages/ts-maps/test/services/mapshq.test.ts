import type { GeocodingResult } from '../../src/core-map/services/types'
import type { RecordedRequest } from '../../src/testing'
import { afterEach, describe, expect, it, test } from 'bun:test'
import { control, Map } from '../../src/core-map'
import { describePlace, placeFromResult, SearchEngine } from '../../src/core-map/search'
import {
  GazetteerGeocoder,
  hasSuggest,
  MapsHQAuthError,
  MapsHQError,
  MapsHQGeocoder,
  MapsHQQuotaError,
  MapsHQRateLimitError,
  RateLimitError,
} from '../../src/core-map/services'
import { geocoderProviderContract, mockFetch } from '../../src/testing'

const KEY = 'mapshq_pk_test_123'
const ATTRIBUTION = '© MapsHQ © OpenStreetMap contributors'

/** Results as MapsHQ formats them (M52): the ts-maps result shape, `properties.id` its stable id. */
const FEATURES: GeocodingResult[] = [
  {
    text: '1600 Pennsylvania Avenue NW, Washington, DC 20500, United States',
    center: { lat: 38.8977, lng: -77.0365 },
    bbox: [-77.0375, 38.8970, -77.0355, 38.8984],
    placeType: 'address',
    relevance: 0.98,
    properties: { id: 'a.v1.1600penn', house_number: '1600', street: 'Pennsylvania Avenue NW', postcode: '20500', city: 'Washington', state: 'DC', country_code: 'us', confidence: 'rooftop', source: 'openaddresses' },
  },
  {
    text: 'Pennsylvania Avenue, Baltimore, MD, United States',
    center: { lat: 39.29, lng: -76.63 },
    placeType: 'address',
    relevance: 0.7,
    properties: { id: 's.v1.pennbalt', street: 'Pennsylvania Avenue', city: 'Baltimore', state: 'MD', country_code: 'us', confidence: 'street', source: 'osm' },
  },
  {
    text: 'Washington, District of Columbia, United States',
    center: { lat: 38.9072, lng: -77.0369 },
    placeType: 'place',
    relevance: 0.6,
    properties: { id: 'p.v1.washdc', name: 'Washington', state: 'DC', country_code: 'us', source: 'osm' },
  },
  {
    text: 'Pennsylvania Road, Bristol, United Kingdom',
    center: { lat: 51.45, lng: -2.58 },
    placeType: 'address',
    relevance: 0.5,
    properties: { id: 's.v1.pennbristol', street: 'Pennsylvania Road', city: 'Bristol', country_code: 'gb', source: 'osm' },
  },
]

function problem(status: number, code: string, headers: Record<string, string> = {}, extra: Record<string, unknown> = {}): Response {
  return Response.json({ code, message: code.replace('_', ' '), ...extra }, { status, headers: { 'X-Request-Id': 'req_1', ...headers } })
}

/** A MapsHQ API in miniature, on the documented contract. */
function mapsHQBackend(behaviour: { status?: number, code?: string, headers?: Record<string, string>, extra?: Record<string, unknown> } = {}): ReturnType<typeof mockFetch> {
  return mockFetch((request: RecordedRequest) => {
    if (behaviour.status)
      return problem(behaviour.status, behaviour.code ?? 'engine_unavailable', behaviour.headers, behaviour.extra)
    if (request.headers['x-mapshq-key'] !== KEY)
      return problem(401, request.headers['x-mapshq-key'] ? 'invalid_key' : 'missing_key')
    const u = new URL(request.url)
    const p = u.searchParams
    const envelope = (results: GeocodingResult[]): Response => Response.json({ results, attribution: ATTRIBUTION })
    const ranked = (): GeocodingResult[] => {
      const q = (p.get('q') ?? '').trim().toLowerCase()
      if (!q)
        return []
      const words = q.split(/\s+/)
      let list = FEATURES.filter(f => words.every(w => f.text.toLowerCase().includes(w)))
      const countries = p.get('countries')?.split(',')
      if (countries)
        list = list.filter(f => countries.includes(String(f.properties?.country_code)))
      if (p.has('lat') && p.has('lng')) {
        const at = { lat: Number(p.get('lat')), lng: Number(p.get('lng')) }
        list = [...list].sort((a, b) => Math.hypot(a.center.lat - at.lat, a.center.lng - at.lng) - Math.hypot(b.center.lat - at.lat, b.center.lng - at.lng))
      }
      return list.slice(0, Math.min(10, Number(p.get('limit') ?? 5)))
    }
    switch (u.pathname) {
      case '/v1/search':
        return envelope(ranked())
      case '/v1/suggest':
        // Suggestions are lighter: the formatter's text and id, no bbox.
        return envelope(ranked().map(f => ({ text: f.text, center: f.center, placeType: f.placeType, properties: { id: f.properties!.id } })))
      case '/v1/reverse': {
        const at = { lat: Number(p.get('lat')), lng: Number(p.get('lng')) }
        const list = [...FEATURES].sort((a, b) => Math.hypot(a.center.lat - at.lat, a.center.lng - at.lng) - Math.hypot(b.center.lat - at.lat, b.center.lng - at.lng))
        return envelope(list.slice(0, Number(p.get('limit') ?? 3)))
      }
      default: {
        const id = decodeURIComponent(u.pathname.replace('/v1/retrieve/', ''))
        const found = FEATURES.find(f => f.properties?.id === id)
        return found ? envelope([found]) : problem(404, 'not_found')
      }
    }
  })
}

const backend = mapsHQBackend()
const make = (fetcher: typeof fetch = backend): MapsHQGeocoder => new MapsHQGeocoder({ apiKey: KEY, baseUrl: 'https://api.mapshq.test', fetch: fetcher })

geocoderProviderContract(() => make(), {
  query: 'pennsylvania',
  suggestQuery: 'pennsylvania avenue',
  reverse: { lat: 38.9, lng: -77.04 },
  noResultsQuery: 'atlantis',
  countries: { codes: ['GB'] },
  proximity: { near: { lat: 51.4, lng: -2.6 } },
  language: { language: 'de', forwarded: true },
  failing: () => make(mapsHQBackend({ status: 503 })),
  requests: () => backend.requests,
}, { describe, it })

afterEach(() => {
  document.body.innerHTML = ''
})

describe('MapsHQGeocoder', () => {
  test('is a GeocoderProvider with suggest and retrieve', () => {
    const geocoder = make()
    expect(geocoder.name).toBe('mapshq')
    expect(geocoder.autocomplete).toBe(true)
    expect(hasSuggest(geocoder)).toBe(true)
    expect(geocoder.baseUrl).toBe('https://api.mapshq.test')
    expect(new MapsHQGeocoder({ apiKey: KEY }).baseUrl).toBe('https://api.mapshq.org')
    expect(() => new MapsHQGeocoder({ apiKey: '' })).toThrow('apiKey')
  })

  test('sends the key as a header and never in the URL', async () => {
    const fetcher = mapsHQBackend()
    const geocoder = make(fetcher)
    const [s] = await geocoder.suggest('1600 pennsylvania', { sessionToken: 'tok-1' })
    await geocoder.retrieve(s!.id, { sessionToken: 'tok-1' })
    await geocoder.search('pennsylvania')
    await geocoder.reverse({ lat: 38.9, lng: -77 })
    expect(fetcher.requests).toHaveLength(4)
    for (const request of fetcher.requests) {
      expect(request.headers['x-mapshq-key']).toBe(KEY)
      expect(request.url).not.toContain(KEY)
      expect(request.url).not.toContain('key=')
    }
  })

  test('maps the options onto the documented parameters', async () => {
    const fetcher = mapsHQBackend()
    await make(fetcher).suggest('1600 penn', { limit: 3, language: 'en', proximity: { lat: 38.9, lng: -77 }, bbox: [-78, 38, -76, 40], countries: ['US', 'CA'], types: ['address', 'street'], sessionToken: 'tok-2' })
    const u = new URL(fetcher.requests[0]!.url)
    expect(u.pathname).toBe('/v1/suggest')
    expect(Object.fromEntries(u.searchParams)).toEqual({ q: '1600 penn', limit: '3', lat: '38.9', lng: '-77', bbox: '-78,38,-76,40', countries: 'us,ca', types: 'address,street', language: 'en', session_token: 'tok-2' })
    await make(fetcher).retrieve('a.v1.1600penn', { sessionToken: 'tok-2' })
    expect(fetcher.requests[1]!.url).toBe('https://api.mapshq.test/v1/retrieve/a.v1.1600penn?session_token=tok-2')
  })

  test('narrows search to the result types asked for, and sends none when none are asked for', async () => {
    const fetcher = mapsHQBackend()
    await make(fetcher).search('paris', { types: ['place'] })
    expect(new URL(fetcher.requests[0]!.url).searchParams.get('types')).toBe('place')
    await make(fetcher).search('paris', { types: [] })
    expect(new URL(fetcher.requests[1]!.url).searchParams.has('types')).toBe(false)
  })

  test('suggestions carry the stable id and a two-line label; retrieve returns the full result', async () => {
    const geocoder = make()
    const suggestions = await geocoder.suggest('1600 pennsylvania')
    expect(suggestions[0]).toMatchObject({ id: 'a.v1.1600penn', text: '1600 Pennsylvania Avenue NW', secondaryText: 'Washington, DC 20500, United States', placeType: 'address' })
    const full = await geocoder.retrieve('a.v1.1600penn')
    expect(full?.bbox).toEqual(FEATURES[0]!.bbox)
    expect(full?.properties).toMatchObject({ confidence: 'rooftop', source: 'openaddresses', postcode: '20500', country_code: 'us' })
    expect(await geocoder.retrieve('gone')).toBeNull()
  })

  test('results carry both spellings ts-maps reads, and an OSM kind for the icon', async () => {
    const [result] = await make().search('1600 pennsylvania')
    expect(result!.properties).toMatchObject({ housenumber: '1600', house_number: '1600', street: 'Pennsylvania Avenue NW', road: 'Pennsylvania Avenue NW', osm_key: 'place', osm_value: 'house' })
  })

  test('the search engine shows a MapsHQ address with its street line, city and icon', async () => {
    const engine = new SearchEngine({ map: { getCenter: () => ({ lat: 38.9, lng: -77.03 }) }, provider: make(), offline: null })
    const [place] = await engine.search('1600 pennsylvania')
    expect(place).toMatchObject({ name: '1600 Pennsylvania Avenue NW', address: '1600 Pennsylvania Avenue NW, Washington', kind: 'address', source: 'online' })
    expect(describePlace(place!)).toContain('Washington')
    const street = placeFromResult((await make().search('pennsylvania avenue baltimore'))[0]!, 0)
    expect(street.kind).toBe('street')
    const city = placeFromResult((await make().search('washington district'))[0]!, 0)
    expect(city.kind).toBe('city')
    expect(city.rank).toBe(4)
  })

  test('remembers the attribution, and the geocoder control credits it', async () => {
    const geocoder = make()
    expect(geocoder.attribution).toBeUndefined()
    const container = document.createElement('div')
    container.style.width = '400px'
    container.style.height = '300px'
    document.body.appendChild(container)
    const map = new Map(container, { zoomAnimation: false })
    map.setView([38.9, -77], 10)
    const box: any = control.geocoder({ provider: geocoder, debounce: 0 }).addTo(map)
    box._input.value = '1600 pennsylvania'
    box._input.dispatchEvent(new Event('input'))
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(geocoder.attribution).toBe(ATTRIBUTION)
    expect((map as any).attributionControl._container.innerHTML).toContain(ATTRIBUTION)
    box.remove()
    expect((map as any).attributionControl._container.innerHTML).not.toContain(ATTRIBUTION)
  })

  test('401 and 403 are MapsHQAuthErrors', async () => {
    const wrong = new MapsHQGeocoder({ apiKey: 'wrong', baseUrl: 'https://api.mapshq.test', fetch: backend })
    const error = await wrong.search('x').catch(e => e)
    expect(error).toBeInstanceOf(MapsHQAuthError)
    expect(error).toMatchObject({ status: 401, code: 'invalid_key', requestId: 'req_1' })
    const forbidden = await make(mapsHQBackend({ status: 403, code: 'origin_not_allowed' })).search('x').catch(e => e)
    expect(forbidden).toBeInstanceOf(MapsHQAuthError)
    expect(forbidden.code).toBe('origin_not_allowed')
  })

  test('429 rate_limited is a RateLimitError with retryAfter', async () => {
    const error = await make(mapsHQBackend({ status: 429, code: 'rate_limited', headers: { 'Retry-After': '7' } })).suggest('x').catch(e => e)
    expect(error).toBeInstanceOf(MapsHQRateLimitError)
    expect(error).toBeInstanceOf(RateLimitError)
    expect(error.retryAfter).toBe(7000)
    expect(error.code).toBe('rate_limited')
  })

  test('429 quota_exceeded is a MapsHQQuotaError with the upgrade link', async () => {
    const error = await make(mapsHQBackend({ status: 429, code: 'quota_exceeded', headers: { 'Retry-After': '3600' }, extra: { upgrade_url: 'https://mapshq.org/billing' } })).search('x').catch(e => e)
    expect(error).toBeInstanceOf(MapsHQQuotaError)
    expect(error).toBeInstanceOf(MapsHQError)
    expect(error).toMatchObject({ upgradeUrl: 'https://mapshq.org/billing', retryAfter: 3_600_000 })
  })

  test('other failures are MapsHQErrors naming the code and parameter', async () => {
    const error = await make(mapsHQBackend({ status: 400, code: 'invalid_parameter', extra: { param: 'bbox' } })).search('x').catch(e => e)
    expect(error).toBeInstanceOf(MapsHQError)
    expect(error).toMatchObject({ status: 400, code: 'invalid_parameter', param: 'bbox' })
  })

  test('a slow answer times out with a MapsHQError; a caller abort stays an abort', async () => {
    const slow = mockFetch(() => new Promise<Response>(() => {}))
    const geocoder = new MapsHQGeocoder({ apiKey: KEY, baseUrl: 'https://api.mapshq.test', fetch: slow, timeoutMs: 10 })
    const error = await geocoder.search('x').catch(e => e)
    expect(error).toBeInstanceOf(MapsHQError)
    expect(error.code).toBe('timeout')
    const controller = new AbortController()
    const pending = geocoder.search('x', { signal: controller.signal })
    controller.abort()
    expect((await pending.catch(e => e)).name).toBe('AbortError')
  })

  // A wait of two seconds or less is asked again first (test/autocomplete.test.ts).
  test('the geocoder control shows a 429 as its usual error', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const map = new Map(container, { zoomAnimation: false })
    map.setView([0, 0], 3)
    const box: any = control.geocoder({ provider: make(mapsHQBackend({ status: 429, code: 'rate_limited', headers: { 'Retry-After': '30' } })), debounce: 0 }).addTo(map)
    let reported: any
    map.on('geocodeerror', (e: any) => { reported = e })
    box._input.value = 'pennsylvania'
    box._input.dispatchEvent(new Event('input'))
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(reported.error).toBeInstanceOf(MapsHQRateLimitError)
    expect(reported.error.retryAfter).toBe(30000)
  })

  test('/v1/search and /v1/reverse also answer GazetteerGeocoder with a baseUrl and the key header', async () => {
    const original = globalThis.fetch
    globalThis.fetch = backend
    try {
      const gazetteer = new GazetteerGeocoder({ baseUrl: 'https://api.mapshq.test/v1', headers: { 'X-MapsHQ-Key': KEY } })
      expect((await gazetteer.search('pennsylvania')).length).toBeGreaterThan(1)
      expect((await gazetteer.reverse({ lat: 38.9, lng: -77 }, { limit: 1 }))).toHaveLength(1)
    }
    finally {
      globalThis.fetch = original
    }
  })
})
