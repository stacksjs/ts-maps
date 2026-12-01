// The server half of the geocoder contract: a server speaking the Gazetteer
// wire contract, driven over HTTP.
//
//   GET {baseUrl}/search?q=&limit=&lat=&lng=&countries=&bbox=
//   GET {baseUrl}/reverse?lat=&lng=&limit=
//
// Both answer `{ results: GeocodingResult[] }` as JSON.

import type { ContractCase, ContractRunner } from './contract'
import type { GeocodingResult, LatLngLike } from '../core-map/services/types'
import { check, register } from './contract'
import { checkGeocodingResults, resultCountry } from './geocoder'

export interface GeocoderServerContractOptions {
  /** A query the server answers with at least two results. */
  query: string
  /** A point the server reverse-geocodes. */
  reverse: LatLngLike
  /** A query with no answer. */
  noResultsQuery?: string
  /** Countries `query` (or `countries.query`) can be filtered to. */
  countries?: { codes: string[], query?: string }
  /** Request headers sent with every call, e.g. `{ 'X-MapsHQ-Key': key }`. */
  headers?: Record<string, string>
  /** The fetch to drive the server with. Default the global one. */
  fetch?: typeof fetch
  /**
   * Whether browsers may call it: responses to a request with an `Origin`
   * must allow that origin (or `*`). With `preflightHeaders`, an `OPTIONS`
   * preflight asking for them must succeed and allow them. Default
   * `{ origin: 'https://example.com' }`; `false` skips the CORS checks.
   */
  cors?: false | { origin?: string, preflightHeaders?: string[] }
}

interface Envelope {
  results?: unknown
}

/** The cases of the server contract. */
export function geocoderServerCases(baseUrl: string, options: GeocoderServerContractOptions): ContractCase[] {
  const base = baseUrl.replace(/\/$/, '')
  const doFetch = options.fetch ?? fetch
  const cases: ContractCase[] = []
  const add = (rule: string, name: string, run: () => Promise<void>): void => {
    cases.push({ rule, name, run })
  }
  const get = (path: string, params: Record<string, string | number> = {}, init: RequestInit = {}): Promise<Response> => {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))
    return doFetch(`${base}/${path}${qs.size ? `?${qs}` : ''}`, { ...init, headers: { ...options.headers, ...(init.headers as Record<string, string> | undefined) } })
  }
  const envelope = async (response: Response, rule: string, what: string): Promise<GeocodingResult[]> => {
    check(response.status === 200, rule, `${what} answered ${response.status}; want 200`)
    check((response.headers.get('content-type') ?? '').includes('json'), rule, `${what} answered ${response.headers.get('content-type') ?? 'no content type'}; want JSON`)
    const body = await response.json() as Envelope
    check(body && typeof body === 'object' && Array.isArray(body.results), rule, `${what} did not answer { results: [...] }`)
    checkGeocodingResults(body.results, what)
    return body.results
  }
  const { query, reverse: at } = options

  add('server.search.envelope', 'answers search with { results }', async () => {
    const results = await envelope(await get('search', { q: query }), 'server.search.envelope', `GET /search?q=${query}`)
    check(results.length >= 2, 'fixture.query', `GET /search?q=${query} gave ${results.length} result(s); the fixture query needs at least two`)
  })

  add('server.search.limit', 'honours limit', async () => {
    const results = await envelope(await get('search', { q: query, limit: 1 }), 'server.search.envelope', `GET /search?limit=1`)
    check(results.length <= 1, 'server.search.limit', `GET /search?q=${query}&limit=1 returned ${results.length} results`)
  })

  add('server.search.proximity', 'accepts lat and lng', async () => {
    await envelope(await get('search', { q: query, lat: at.lat, lng: at.lng }), 'server.search.proximity', 'GET /search with lat and lng')
  })

  add('server.search.empty', 'answers an empty query, and one with no match, with no results', async () => {
    const blank = await envelope(await get('search', { q: '' }), 'server.search.empty', 'GET /search?q=')
    check(blank.length === 0, 'server.search.empty', `GET /search?q= returned ${blank.length} results; want none`)
    if (options.noResultsQuery !== undefined) {
      const none = await envelope(await get('search', { q: options.noResultsQuery }), 'server.search.empty', `GET /search?q=${options.noResultsQuery}`)
      check(none.length === 0, 'server.search.empty', `GET /search?q=${options.noResultsQuery} returned ${none.length} results; want none`)
    }
  })

  if (options.countries) {
    const { codes, query: cq = query } = options.countries
    const wanted = new Set(codes.map(c => c.toUpperCase()))
    add('server.search.countries', `filters to ${codes.join(', ')}`, async () => {
      const results = await envelope(await get('search', { q: cq, countries: codes.join(',') }), 'server.search.envelope', 'GET /search with countries')
      for (const r of results) {
        const country = resultCountry(r)
        check(country === undefined || wanted.has(country), 'server.search.countries', `GET /search?countries=${codes.join(',')} returned "${r.text}" in ${country}`)
      }
    })
  }

  add('server.reverse.envelope', 'answers reverse with { results }', async () => {
    const results = await envelope(await get('reverse', { lat: at.lat, lng: at.lng }), 'server.reverse.envelope', `GET /reverse?lat=${at.lat}&lng=${at.lng}`)
    check(results.length >= 1, 'server.reverse.envelope', 'GET /reverse found nothing at the fixture point')
  })

  add('server.reverse.limit', 'honours limit', async () => {
    const results = await envelope(await get('reverse', { lat: at.lat, lng: at.lng, limit: 1 }), 'server.reverse.envelope', 'GET /reverse with limit=1')
    check(results.length <= 1, 'server.reverse.limit', `GET /reverse with limit=1 returned ${results.length} results`)
  })

  add('server.reverse.missing', 'refuses reverse without coordinates with a 4xx', async () => {
    const response = await get('reverse', { lat: at.lat })
    check(response.status >= 400 && response.status < 500, 'server.reverse.missing', `GET /reverse without lng answered ${response.status}; want 400 or 422`)
  })

  add('server.method', 'refuses writes with 405', async () => {
    const response = await get('search', { q: query }, { method: 'POST' })
    check(response.status === 405, 'server.method', `POST /search answered ${response.status}; want 405`)
  })

  if (options.cors !== false) {
    const origin = options.cors?.origin ?? 'https://example.com'
    const allows = (response: Response): boolean => {
      const allowed = response.headers.get('access-control-allow-origin')
      return allowed === '*' || allowed === origin
    }
    add('server.cors', 'lets browsers read answers', async () => {
      for (const [path, params] of [['search', { q: query }], ['reverse', { lat: at.lat, lng: at.lng }]] as const) {
        const response = await get(path, params, { headers: { Origin: origin } })
        check(allows(response), 'server.cors', `GET /${path} from ${origin} has Access-Control-Allow-Origin ${response.headers.get('access-control-allow-origin') ?? '(none)'}`)
      }
    })
    const wantHeaders = options.cors?.preflightHeaders
    if (wantHeaders?.length) {
      add('server.cors.preflight', `allows ${wantHeaders.join(', ')} in a preflight`, async () => {
        const response = await doFetch(`${base}/search?q=${encodeURIComponent(query)}`, {
          method: 'OPTIONS',
          headers: { 'Origin': origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': wantHeaders.join(', ') },
        })
        check(response.status >= 200 && response.status < 300, 'server.cors.preflight', `OPTIONS /search answered ${response.status}; want 2xx`)
        check(allows(response), 'server.cors.preflight', 'the preflight does not allow the origin')
        const allowed = (response.headers.get('access-control-allow-headers') ?? '').toLowerCase().split(',').map(h => h.trim())
        for (const header of wantHeaders)
          check(allowed.includes('*') || allowed.includes(header.toLowerCase()), 'server.cors.preflight', `the preflight does not allow the ${header} header`)
      })
    }
  }

  return cases
}

/** Register the server contract with a test runner: `bun:test` (or the runner's globals) by default. */
export function geocoderServerContract(baseUrl: string, options: GeocoderServerContractOptions, runner?: Partial<ContractRunner>): void {
  register(`geocoder server contract: ${baseUrl}`, geocoderServerCases(baseUrl, options), runner)
}
