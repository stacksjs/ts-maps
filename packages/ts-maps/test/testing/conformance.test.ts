import type { GeocoderOptions, GeocoderProvider, GeocoderRetrieveOptions, GeocoderSuggestOptions, GeocodingResult, GeocodingSuggestion, LatLngLike } from '../../src/core-map/services/types'
import type { RecordedRequest } from '../../src/testing'
import { Database } from 'bun:sqlite'
import { afterAll, describe, expect, it, test } from 'bun:test'
import { resolve } from 'node:path'
import { GeocoderAddressVerifier, NominatimGeocoder, PhotonGeocoder } from '../../src/core-map/services'
import { buildGazetteer, createGazetteerHandler, Gazetteer } from '../../src/gazetteer'
import {
  addressVerifierContract,
  ContractError,
  geocoderProviderCases,
  geocoderProviderContract,
  geocoderServerCases,
  geocoderServerContract,
  mockFetch,
  runCases,
} from '../../src/testing'
import { sources } from '../gazetteer/fixture'

interface Place {
  name: string
  lat: number
  lng: number
  country: string
  street?: string
  housenumber?: string
  postcode?: string
  city?: string
}

const PLACES: Place[] = [
  { name: 'Portland', lat: 45.52345, lng: -122.67621, country: 'US', city: 'Portland' },
  { name: 'Portland', lat: 43.66147, lng: -70.25533, country: 'US', city: 'Portland' },
  { name: 'Portland', lat: 50.5516, lng: -2.4419, country: 'GB', city: 'Portland' },
  { name: '1600 Pennsylvania Avenue NW', lat: 38.8977, lng: -77.0365, country: 'US', street: 'Pennsylvania Avenue NW', housenumber: '1600', postcode: '20500', city: 'Washington' },
]

const km = (a: LatLngLike, b: LatLngLike): number => Math.hypot((a.lat - b.lat), (a.lng - b.lng) * Math.cos(a.lat * Math.PI / 180))

function matching(q: string | null): Place[] {
  const needle = (q ?? '').trim().toLowerCase()
  if (!needle)
    return []
  return PLACES.filter(p => `${p.housenumber ?? ''} ${p.street ?? ''} ${p.name} ${p.city ?? ''} ${p.postcode ?? ''}`.toLowerCase().includes(needle.split(',')[0]!.trim()))
}

function near<T extends LatLngLike>(list: T[], lat: string | null, lng: string | null): T[] {
  if (lat === null || lng === null)
    return list
  const at = { lat: Number(lat), lng: Number(lng) }
  return [...list].sort((a, b) => km(a, at) - km(b, at))
}

/** A Photon instance in miniature: limit, lat/lon bias, lang accepted, 500 when failing. */
function photonBackend(failing = false): ReturnType<typeof mockFetch> {
  return mockFetch(({ url }) => {
    if (failing)
      return new Response('boom', { status: 500, statusText: 'Internal Server Error' })
    const u = new URL(url)
    const limit = Number(u.searchParams.get('limit') ?? 5)
    let list = u.pathname === '/reverse'
      ? near(PLACES, u.searchParams.get('lat'), u.searchParams.get('lon'))
      : near(matching(u.searchParams.get('q')), u.searchParams.get('lat'), u.searchParams.get('lon'))
    list = list.slice(0, limit)
    return Response.json({
      features: list.map(p => ({
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
        properties: { name: p.name, countrycode: p.country, street: p.street, housenumber: p.housenumber, postcode: p.postcode, city: p.city, extent: [p.lng - 0.1, p.lat + 0.1, p.lng + 0.1, p.lat - 0.1] },
      })),
    })
  })
}

/** A Nominatim instance in miniature: limit and countrycodes. */
function nominatimBackend(failing = false): ReturnType<typeof mockFetch> {
  return mockFetch(({ url }) => {
    if (failing)
      return new Response('boom', { status: 500, statusText: 'Internal Server Error' })
    const u = new URL(url)
    const raw = (p: Place): unknown => ({
      lat: String(p.lat),
      lon: String(p.lng),
      display_name: `${p.name}, ${p.country}`,
      class: 'place',
      type: 'city',
      importance: 0.6,
      boundingbox: [String(p.lat - 0.1), String(p.lat + 0.1), String(p.lng - 0.1), String(p.lng + 0.1)],
      address: { country_code: p.country.toLowerCase(), city: p.city },
    })
    if (u.pathname === '/reverse')
      return Response.json(raw(near(PLACES, u.searchParams.get('lat'), u.searchParams.get('lon'))[0]!))
    const codes = u.searchParams.get('countrycodes')?.toUpperCase().split(',')
    const list = matching(u.searchParams.get('q')).filter(p => !codes || codes.includes(p.country))
    return Response.json(list.slice(0, Number(u.searchParams.get('limit') ?? 5)).map(raw))
  })
}

// ---------------------------------------------------------------------------
// The built-in providers pass the provider contract.

const photon = photonBackend()
geocoderProviderContract(() => new PhotonGeocoder({ baseUrl: 'https://photon.test', fetch: photon, rateLimit: { retries: 0 } }), {
  query: 'Portland',
  reverse: { lat: 45.5, lng: -122.7 },
  noResultsQuery: 'Atlantis',
  proximity: { near: { lat: 50.6, lng: -2.4 } },
  language: { language: 'de', forwarded: true },
  failing: () => new PhotonGeocoder({ baseUrl: 'https://photon.test', fetch: photonBackend(true), rateLimit: { retries: 0 } }),
  requests: () => photon.requests,
}, { describe, it })

const nominatim = nominatimBackend()
geocoderProviderContract(() => new NominatimGeocoder({ baseUrl: 'https://nominatim.test', fetch: nominatim }), {
  query: 'Portland',
  reverse: { lat: 45.5, lng: -122.7 },
  noResultsQuery: 'Atlantis',
  countries: { codes: ['GB'] },
  proximity: { near: { lat: 50.6, lng: -2.4 } },
  failing: () => new NominatimGeocoder({ baseUrl: 'https://nominatim.test', fetch: nominatimBackend(true) }),
})

// The address verifier over a geocoder passes the verifier contract.
addressVerifierContract(() => new GeocoderAddressVerifier(new PhotonGeocoder({ baseUrl: 'https://photon.test', fetch: photon }), { name: 'photon-verifier' }), {
  match: { line: '1600 Pennsylvania Avenue NW', city: 'Washington', postalCode: '20500', country: 'US' },
  noMatch: { line: '1 Nowhere Lane', city: 'Atlantis', postalCode: '00000' },
  expect: address => address.latitude > 38 && address.latitude < 39,
  failing: () => new GeocoderAddressVerifier(new PhotonGeocoder({ baseUrl: 'https://photon.test', fetch: photonBackend(true), rateLimit: { retries: 0 } })),
})

// ---------------------------------------------------------------------------
// The built-in Gazetteer handler passes the server contract, over HTTP.

const db = new Database(':memory:')
buildGazetteer(db, sources)
const handle = createGazetteerHandler(new Gazetteer(db), { basePath: '/geo', headers: { 'Access-Control-Allow-Origin': '*' } })
const server = Bun.serve({ port: 0, fetch: async req => (await handle(req)) ?? new Response('Not found', { status: 404 }) })
afterAll(() => server.stop(true))

geocoderServerContract(`http://localhost:${server.port}/geo`, {
  query: 'Portland',
  reverse: { lat: 48.14, lng: 11.58 },
  noResultsQuery: 'Atlantis',
  countries: { codes: ['FR'], query: 'Paris' },
})

// ---------------------------------------------------------------------------
// The suggest/retrieve half, against a provider over a mocked backend.

/** A suggest/retrieve provider over a fetch, forwarding the session token unless told not to. */
class SuggestingGeocoder implements GeocoderProvider {
  name = 'suggesting'
  constructor(private fetcher: typeof fetch, private forwardToken = true) {}

  private async get(path: string, params: Record<string, string | undefined>, signal?: AbortSignal): Promise<any> {
    const qs = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => e[1] !== undefined))
    const response = await this.fetcher(`https://suggest.test/${path}?${qs}`, { signal })
    if (!response.ok)
      throw new Error(`suggesting ${path} failed: ${response.status}`)
    return response.json()
  }

  async search(query: string, opts?: GeocoderOptions): Promise<GeocodingResult[]> {
    if (!query.trim())
      return []
    return (await this.get('search', { q: query, limit: String(opts?.limit ?? 5) }, opts?.signal)).results
  }

  async reverse(): Promise<GeocodingResult[]> {
    return []
  }

  async suggest(query: string, opts?: GeocoderSuggestOptions): Promise<GeocodingSuggestion[]> {
    if (!query.trim())
      return []
    return (await this.get('suggest', { q: query, limit: String(opts?.limit ?? 5), session: this.forwardToken ? opts?.sessionToken : undefined }, opts?.signal)).suggestions
  }

  async retrieve(id: string, opts?: GeocoderRetrieveOptions): Promise<GeocodingResult | null> {
    return (await this.get(`retrieve/${id}`, { session: this.forwardToken ? opts?.sessionToken : undefined }, opts?.signal)).result
  }
}

function suggestBackend(failing = false): ReturnType<typeof mockFetch> {
  const result = (p: Place, i: number): GeocodingResult => ({ text: `${p.name}, ${p.country}`, center: { lat: p.lat, lng: p.lng }, properties: { id: String(i), country_code: p.country } })
  return mockFetch(({ url }) => {
    if (failing)
      return new Response('boom', { status: 503 })
    const u = new URL(url)
    const limit = Number(u.searchParams.get('limit') ?? 5)
    if (u.pathname === '/search')
      return Response.json({ results: matching(u.searchParams.get('q')).slice(0, limit).map(p => result(p, PLACES.indexOf(p))) })
    if (u.pathname === '/suggest')
      return Response.json({ suggestions: matching(u.searchParams.get('q')).slice(0, limit).map(p => ({ id: String(PLACES.indexOf(p)), text: p.name, secondaryText: p.country })) })
    const id = Number(u.pathname.split('/').pop())
    return Response.json({ result: PLACES[id] ? result(PLACES[id], id) : null })
  })
}

const suggestFetch = suggestBackend()
geocoderProviderContract(() => new SuggestingGeocoder(suggestFetch), {
  query: 'Portland',
  failing: () => new SuggestingGeocoder(suggestBackend(true)),
  requests: () => suggestFetch.requests,
})

// ---------------------------------------------------------------------------
// Broken implementations fail with a message naming the rule.

class BrokenGeocoder implements GeocoderProvider {
  name = 'broken'
  async search(query: string, opts?: GeocoderOptions): Promise<GeocodingResult[]> {
    if (opts?.signal?.aborted)
      throw new DOMException('aborted', 'AbortError')
    if (!query)
      return []
    // Ignores limit, and gives bboxes as [west, north, east, south].
    return [0, 1, 2].map(i => ({ text: `Place ${i}`, center: { lat: 10 + i, lng: 20 }, bbox: [19, 11 + i, 21, 9 + i] as [number, number, number, number] }))
  }

  async reverse(): Promise<GeocodingResult[]> {
    return []
  }
}

describe('a broken provider fails the contract', () => {
  test('wrong bbox order and an ignored limit are named', async () => {
    const report = await runCases(geocoderProviderCases(() => new BrokenGeocoder(), { query: 'place' }))
    const rules = report.failed.map(f => f.rule)
    expect(rules).toContain('result.bbox-order')
    expect(rules).toContain('search.limit')
    for (const failure of report.failed) {
      expect(failure.error).toBeInstanceOf(ContractError)
      expect((failure.error as Error).message).toStartWith(`[${failure.rule}]`)
    }
    const limit = report.failed.find(f => f.rule === 'search.limit')!
    expect((limit.error as Error).message).toContain('limit: 1')
  })

  test('a provider that swallows failures and aborts is named', async () => {
    class Swallowing extends BrokenGeocoder {
      async search(): Promise<GeocodingResult[]> {
        return []
      }
    }
    const report = await runCases(geocoderProviderCases(() => new Swallowing(), { query: 'x', failing: () => new Swallowing() }))
    const rules = report.failed.map(f => f.rule)
    expect(rules).toContain('search.abort')
    expect(rules).toContain('search.error')
    expect(rules).toContain('fixture.query')
  })

  test('a provider that drops the session token is named', async () => {
    const backend = suggestBackend()
    const report = await runCases(geocoderProviderCases(() => new SuggestingGeocoder(backend, false), { query: 'Portland', requests: () => backend.requests }))
    expect(report.failed.map(f => f.rule)).toEqual(['suggest.session'])
  })

  test('a server without CORS or the envelope is named', async () => {
    const bare = Bun.serve({
      port: 0,
      fetch: (req) => {
        const u = new URL(req.url)
        if (u.pathname === '/search')
          return Response.json([{ text: 'x', center: { lat: 1, lng: 2 } }])
        return new Response('nope', { status: 500 })
      },
    })
    try {
      const report = await runCases(geocoderServerCases(`http://localhost:${bare.port}`, { query: 'x', reverse: { lat: 1, lng: 2 } }))
      const rules = report.failed.map(f => f.rule)
      expect(rules).toContain('server.search.envelope')
      expect(rules).toContain('server.cors')
      expect(rules).toContain('server.reverse.missing')
    }
    finally {
      bare.stop(true)
    }
  })
})

describe('mockFetch', () => {
  test('records requests and rejects aborted ones', async () => {
    const f = mockFetch(() => new Response('ok'))
    const response = await f('https://a.test/x', { headers: { 'X-Key': 'k' } })
    expect(await response.text()).toBe('ok')
    expect(f.requests[0]).toEqual({ url: 'https://a.test/x', method: 'GET', headers: { 'x-key': 'k' }, body: undefined } satisfies RecordedRequest)
    const controller = new AbortController()
    const pending = f('https://a.test/y', { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toHaveProperty('name', 'AbortError')
  })
})

describe('ts-maps/testing', () => {
  test('is a published subpath', async () => {
    const manifest = await Bun.file(resolve(import.meta.dir, '../../package.json')).json() as { exports: Record<string, { bun: string }> }
    expect(manifest.exports['./testing']?.bun).toBe('./src/testing/index.ts')
  })

  test('does not bundle the renderer', async () => {
    const result = await Bun.build({ entrypoints: [resolve(import.meta.dir, '../../src/testing/index.ts')], target: 'browser', format: 'esm' })
    expect(result.success).toBe(true)
    const code = await result.outputs[0]!.text()
    expect(code).not.toContain('getContext(')
    expect(code).not.toContain('WebGL')
    expect(code.length).toBeLessThan(60_000)
  })
})
