// The provider half of the geocoder contract: what any `GeocoderProvider`
// must do, checked against a provider you make, wired to a real backend or a
// mocked fetch.

import type { ContractCase, ContractRunner, RecordedRequest } from './contract'
import type { GeocoderProvider, GeocodingResult, GeocodingSuggestion, LatLngLike } from '../core-map/services/types'
import { hasSuggest } from '../core-map/services/session'
import { check, ContractError, expectAbort, expectFailure, register } from './contract'

const PLACE_TYPES = new Set(['country', 'region', 'district', 'postcode', 'place', 'address', 'poi'])

/** Whether a longitude is inside a bbox, an antimeridian-crossing one (west > east) included. */
function lngInside(lng: number, west: number, east: number): boolean {
  return west <= east ? lng >= west && lng <= east : lng >= west || lng <= east
}

/** A tolerance in degrees for a centre on a bbox's edge. */
const EDGE = 1e-6

function validLatLng(p: LatLngLike | undefined): boolean {
  return !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180
}

/**
 * Check one result against the shape rules: a label, a valid centre, a bbox
 * in `[west, south, east, north]` order holding the centre, a known
 * `placeType`, and `relevance` in 0..1. `where` says which call it came from.
 */
export function checkGeocodingResult(result: GeocodingResult, where: string = 'result'): void {
  check(result && typeof result === 'object', 'result.shape', `${where} is not an object`)
  check(typeof result.text === 'string' && result.text.trim().length > 0, 'result.text', `${where} has no text label`)
  check(validLatLng(result.center), 'result.center', `${where} "${result.text}" has an invalid center ${JSON.stringify(result.center)}; want finite { lat in -90..90, lng in -180..180 }`)
  if (result.bbox !== undefined) {
    const b = result.bbox
    check(Array.isArray(b) && b.length === 4 && b.every(Number.isFinite), 'result.bbox', `${where} "${result.text}" has a bbox that is not four finite numbers`)
    const [w, s, e, n] = b
    check(Math.abs(w) <= 180 && Math.abs(e) <= 180 && Math.abs(s) <= 90 && Math.abs(n) <= 90, 'result.bbox-order', `${where} "${result.text}" bbox ${JSON.stringify(b)} is out of range; want [west, south, east, north]`)
    check(s <= n, 'result.bbox-order', `${where} "${result.text}" bbox ${JSON.stringify(b)} has south > north; want [west, south, east, north]`)
    const { lat, lng } = result.center
    check(lat >= s - EDGE && lat <= n + EDGE && lngInside(lng, w - EDGE, e + EDGE), 'result.bbox-order', `${where} "${result.text}" center ${lat},${lng} is outside its bbox ${JSON.stringify(b)}; want [west, south, east, north]`)
  }
  if (result.placeType !== undefined)
    check(PLACE_TYPES.has(result.placeType), 'result.placeType', `${where} "${result.text}" has unknown placeType "${result.placeType}"`)
  if (result.relevance !== undefined)
    check(Number.isFinite(result.relevance) && result.relevance >= 0 && result.relevance <= 1, 'result.relevance', `${where} "${result.text}" relevance ${result.relevance} is outside 0..1`)
  if (result.properties !== undefined)
    check(result.properties !== null && typeof result.properties === 'object', 'result.properties', `${where} "${result.text}" properties is not an object`)
}

/** Check a list of results: an array, each valid. */
export function checkGeocodingResults(results: unknown, where: string): asserts results is GeocodingResult[] {
  check(Array.isArray(results), 'result.array', `${where} did not resolve to an array`)
  results.forEach((r, i) => checkGeocodingResult(r as GeocodingResult, `${where}[${i}]`))
}

/** Check one suggestion: an id, a label, and a valid centre where it has one. */
export function checkGeocodingSuggestion(s: GeocodingSuggestion, where: string = 'suggestion'): void {
  check(s && typeof s === 'object', 'suggest.shape', `${where} is not an object`)
  check(typeof s.id === 'string' && s.id.length > 0, 'suggest.id', `${where} has no string id`)
  check(typeof s.text === 'string' && s.text.trim().length > 0, 'suggest.text', `${where} has no text`)
  if (s.secondaryText !== undefined)
    check(typeof s.secondaryText === 'string', 'suggest.shape', `${where} secondaryText is not a string`)
  if (s.center !== undefined)
    check(validLatLng(s.center), 'suggest.center', `${where} "${s.text}" has an invalid center ${JSON.stringify(s.center)}`)
  if (s.placeType !== undefined)
    check(PLACE_TYPES.has(s.placeType), 'suggest.placeType', `${where} "${s.text}" has unknown placeType "${s.placeType}"`)
}

/** A result's ISO country code, from the property names providers use. */
export function resultCountry(result: GeocodingResult): string | undefined {
  const p = (result.properties ?? {}) as Record<string, unknown>
  for (const key of ['country_code', 'countrycode', 'countryCode', 'country']) {
    const v = p[key]
    if (typeof v === 'string' && /^[a-z]{2}$/i.test(v))
      return v.toUpperCase()
  }
  return undefined
}

function distance(a: LatLngLike, b: LatLngLike): number {
  const kx = Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180)
  return Math.hypot((a.lng - b.lng) * kx, a.lat - b.lat) * 111_320
}

/** Whether a request carried `value` in its URL or a header. */
function carried(request: RecordedRequest, value: string): boolean {
  return request.url.includes(encodeURIComponent(value)) || request.url.includes(value) || Object.values(request.headers).some(h => h.includes(value))
}

export interface GeocoderContractFixtures {
  /** A query the backend answers with at least two results. */
  query: string
  /** A point the backend reverse-geocodes to at least one result. */
  reverse?: LatLngLike
  /** A query the backend has no answer for. */
  noResultsQuery?: string
  /** Countries to filter `query` (or `countries.query`) to; results naming a country must name one of these. */
  countries?: { codes: string[], query?: string }
  /** A point to bias `query` (or `proximity.query`) towards: the top result must be no farther from it than without. */
  proximity?: { near: LatLngLike, query?: string }
  /**
   * A language to ask in. The call must succeed; with `forwarded` the
   * language must reach the request (needs `requests`), and `check` may
   * judge the results.
   */
  language?: { language: string, query?: string, forwarded?: boolean, check?: (results: GeocodingResult[]) => boolean }
  /** Makes the same provider wired to a backend that fails (a 500, say): calls must reject. */
  failing?: () => GeocoderProvider
  /**
   * The requests the provider made, newest last, e.g. a `mockFetch`'s
   * `requests`. Enables the checks that options reach the backend: session
   * tokens and a forwarded language.
   */
  requests?: () => RecordedRequest[]
  /** A query for `suggest`. Default `query`. */
  suggestQuery?: string
}

/** The cases of the provider contract, to run with any runner or `runCases`. */
export function geocoderProviderCases(make: () => GeocoderProvider, fixtures: GeocoderContractFixtures): ContractCase[] {
  const cases: ContractCase[] = []
  const add = (rule: string, name: string, run: () => Promise<void>): void => {
    cases.push({ rule, name, run })
  }
  const q = fixtures.query

  add('provider.shape', 'has a name, search and reverse', async () => {
    const p = make()
    check(typeof p.name === 'string' && p.name.length > 0, 'provider.shape', 'provider has no name')
    check(typeof p.search === 'function' && typeof p.reverse === 'function', 'provider.shape', 'provider lacks search or reverse')
    check(typeof p.suggest === typeof p.retrieve, 'provider.shape', 'provider has one of suggest/retrieve without the other')
    if (p.autocomplete !== undefined)
      check(typeof p.autocomplete === 'boolean', 'provider.shape', 'autocomplete is not a boolean')
  })

  add('search.results', 'answers the fixture query with valid results', async () => {
    const results = await make().search(q)
    checkGeocodingResults(results, `search("${q}")`)
    check(results.length >= 2, 'fixture.query', `search("${q}") gave ${results.length} result(s); the fixture query needs at least two to test limit`)
  })

  add('search.limit', 'returns no more than limit', async () => {
    for (const limit of [1, 2]) {
      const results = await make().search(q, { limit })
      check(Array.isArray(results) && results.length <= limit, 'search.limit', `search("${q}", { limit: ${limit} }) returned ${Array.isArray(results) ? results.length : 'no array of'} results`)
      checkGeocodingResults(results, `search("${q}", { limit: ${limit} })`)
    }
  })

  add('search.empty', 'answers an empty query, and one with no match, with []', async () => {
    const blank = await make().search('')
    check(Array.isArray(blank) && blank.length === 0, 'search.empty', `search("") gave ${JSON.stringify(blank)?.slice(0, 80)}; want []`)
    if (fixtures.noResultsQuery !== undefined) {
      const none = await make().search(fixtures.noResultsQuery)
      check(Array.isArray(none) && none.length === 0, 'search.empty', `search("${fixtures.noResultsQuery}") gave ${Array.isArray(none) ? none.length : typeof none} result(s); want []`)
    }
  })

  add('search.abort', 'rejects with an AbortError when aborted, before and during the request', async () => {
    const pre = new AbortController()
    pre.abort()
    await expectAbort(make().search(q, { signal: pre.signal }), 'search.abort', 'search with an aborted signal')
    const during = new AbortController()
    const pending = make().search(q, { signal: during.signal })
    during.abort()
    await expectAbort(pending, 'search.abort', 'search aborted in flight')
  })

  if (fixtures.failing) {
    const failing = fixtures.failing
    add('search.error', 'rejects when the backend fails', async () => {
      await expectFailure(failing().search(q), 'search.error', 'search against a failing backend')
    })
  }

  if (fixtures.countries) {
    const { codes, query = q } = fixtures.countries
    const wanted = new Set(codes.map(c => c.toUpperCase()))
    add('search.countries', `keeps to ${codes.join(', ')}`, async () => {
      const results = await make().search(query, { countries: codes })
      checkGeocodingResults(results, `search("${query}", { countries })`)
      for (const r of results) {
        const country = resultCountry(r)
        check(country === undefined || wanted.has(country), 'search.countries', `search("${query}", { countries: ${JSON.stringify(codes)} }) returned "${r.text}" in ${country}`)
      }
    })
  }

  if (fixtures.proximity) {
    const { near, query = q } = fixtures.proximity
    add('search.proximity', 'ranks nearer results higher', async () => {
      const plain = await make().search(query)
      const biased = await make().search(query, { proximity: near })
      checkGeocodingResults(biased, `search("${query}", { proximity })`)
      check(biased.length > 0, 'search.proximity', `search("${query}", { proximity }) returned nothing`)
      if (plain.length) {
        const before = distance(plain[0]!.center, near)
        const after = distance(biased[0]!.center, near)
        check(after <= before + 1, 'search.proximity', `with proximity the top result "${biased[0]!.text}" is ${Math.round(after)} m away, farther than "${plain[0]!.text}" without it (${Math.round(before)} m)`)
      }
    })
  }

  if (fixtures.language) {
    const { language, query = q, forwarded, check: judge } = fixtures.language
    add('search.language', `asks in ${language}`, async () => {
      const results = await make().search(query, { language })
      checkGeocodingResults(results, `search("${query}", { language: "${language}" })`)
      if (judge)
        check(judge(results), 'search.language', `results for language "${language}" did not satisfy the fixture's check`)
      if (forwarded) {
        const last = fixtures.requests?.().at(-1)
        check(!!last, 'search.language', 'the fixture asks for a forwarded language but recorded no request')
        check(carried(last!, language) || Object.entries(last!.headers).some(([k, v]) => k === 'accept-language' && v.includes(language)), 'search.language', `language "${language}" did not reach the request ${last!.url}`)
      }
    })
  }

  if (fixtures.reverse) {
    const at = fixtures.reverse
    add('reverse.results', 'reverse-geocodes the fixture point', async () => {
      const results = await make().reverse(at)
      checkGeocodingResults(results, `reverse(${at.lat},${at.lng})`)
      check(results.length >= 1, 'reverse.results', `reverse(${at.lat},${at.lng}) found nothing`)
    })
    add('reverse.limit', 'returns no more than limit', async () => {
      const results = await make().reverse(at, { limit: 1 })
      check(Array.isArray(results) && results.length <= 1, 'reverse.limit', `reverse with { limit: 1 } returned ${Array.isArray(results) ? results.length : 'no array of'} results`)
      checkGeocodingResults(results, `reverse(${at.lat},${at.lng}, { limit: 1 })`)
    })
    add('reverse.abort', 'rejects with an AbortError when aborted', async () => {
      const pre = new AbortController()
      pre.abort()
      await expectAbort(make().reverse(at, { signal: pre.signal }), 'reverse.abort', 'reverse with an aborted signal')
    })
    if (fixtures.failing) {
      const failing = fixtures.failing
      add('reverse.error', 'rejects when the backend fails', async () => {
        await expectFailure(failing().reverse(at), 'reverse.error', 'reverse against a failing backend')
      })
    }
  }

  if (hasSuggest(make())) {
    const sq = fixtures.suggestQuery ?? q
    add('suggest.results', 'suggests with ids and labels, within limit', async () => {
      const p = make()
      if (!hasSuggest(p))
        throw new ContractError('provider.shape', 'suggest/retrieve disappeared between instances')
      const suggestions = await p.suggest(sq, { limit: 2 })
      check(Array.isArray(suggestions), 'suggest.shape', `suggest("${sq}") did not resolve to an array`)
      check(suggestions.length > 0, 'suggest.results', `suggest("${sq}") gave nothing`)
      check(suggestions.length <= 2, 'suggest.limit', `suggest("${sq}", { limit: 2 }) returned ${suggestions.length}`)
      suggestions.forEach((s, i) => checkGeocodingSuggestion(s, `suggest("${sq}")[${i}]`))
      check(new Set(suggestions.map(s => s.id)).size === suggestions.length, 'suggest.id', `suggest("${sq}") returned duplicate ids`)
    })
    add('retrieve.result', 'retrieves every suggested id as a full result', async () => {
      const p = make()
      if (!hasSuggest(p))
        return
      const suggestions = await p.suggest(sq, { limit: 2 })
      for (const s of suggestions) {
        const result = await p.retrieve(s.id)
        check(result !== null && result !== undefined, 'retrieve.result', `retrieve("${s.id}") of suggestion "${s.text}" gave null`)
        checkGeocodingResult(result!, `retrieve("${s.id}")`)
      }
    })
    add('suggest.abort', 'suggest rejects with an AbortError when aborted', async () => {
      const p = make()
      if (!hasSuggest(p))
        return
      const pre = new AbortController()
      pre.abort()
      await expectAbort(p.suggest(sq, { signal: pre.signal }), 'suggest.abort', 'suggest with an aborted signal')
    })
    add('suggest.empty', 'answers an empty query with []', async () => {
      const p = make()
      if (!hasSuggest(p))
        return
      const blank = await p.suggest('')
      check(Array.isArray(blank) && blank.length === 0, 'suggest.empty', `suggest("") gave ${JSON.stringify(blank)?.slice(0, 80)}; want []`)
    })
    if (fixtures.requests) {
      const requests = fixtures.requests
      add('suggest.session', 'sends the session token with suggest and retrieve', async () => {
        const p = make()
        if (!hasSuggest(p))
          return
        const token = `contract-${Math.random().toString(36).slice(2, 10)}`
        const suggestions = await p.suggest(sq, { sessionToken: token })
        const asked = requests().at(-1)
        check(!!asked && carried(asked, token), 'suggest.session', `the session token did not reach the suggest request${asked ? ` ${asked.url}` : ''}`)
        check(suggestions.length > 0, 'suggest.results', `suggest("${sq}") gave nothing`)
        await p.retrieve(suggestions[0]!.id, { sessionToken: token })
        const retrieved = requests().at(-1)
        check(!!retrieved && retrieved !== asked && carried(retrieved, token), 'suggest.session', `the session token did not reach the retrieve request${retrieved ? ` ${retrieved.url}` : ''}`)
      })
    }
    if (fixtures.failing) {
      const failing = fixtures.failing
      add('suggest.error', 'suggest rejects when the backend fails', async () => {
        const p = failing()
        if (hasSuggest(p))
          await expectFailure(p.suggest(sq), 'suggest.error', 'suggest against a failing backend')
      })
    }
  }

  return cases
}

/**
 * Register the provider contract with a test runner: `bun:test` (or the
 * runner's globals) by default.
 *
 * ```ts
 * import { geocoderProviderContract, mockFetch } from 'ts-maps/testing'
 * geocoderProviderContract(() => new MyGeocoder({ fetch }), { query: 'Portland', reverse: { lat: 45.5, lng: -122.7 } })
 * ```
 */
export function geocoderProviderContract(make: () => GeocoderProvider, fixtures: GeocoderContractFixtures, runner?: Partial<ContractRunner>): void {
  register(`geocoder provider contract: ${make().name}`, geocoderProviderCases(make, fixtures), runner)
}
