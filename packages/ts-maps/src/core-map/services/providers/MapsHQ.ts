// MapsHQ — a hosted geocoder with session-billed typeahead.
//
// Docs: https://api.mapshq.org
//   GET  /v1/suggest?q=&limit=&lat=&lng=&bbox=&countries=&language=&session_token=
//   GET  /v1/retrieve/{id}?session_token=&language=
//   GET  /v1/search?q=&limit=&lat=&lng=&bbox=&countries=&language=
//   GET  /v1/reverse?lat=&lng=&limit=&language=
//
// Every answer is `{ results: GeocodingResult[], attribution }`: `/v1/search`
// and `/v1/reverse` follow the Gazetteer wire contract, so `GazetteerGeocoder`
// with a `baseUrl` and the key header also reaches them. This provider adds
// the suggest/retrieve pair, sessions, the key header and typed errors.
//
// The key goes in the `X-MapsHQ-Key` header, never in the URL. Errors are
// problem-style JSON (`{ code, message, param? }`) with an `X-Request-Id`.

import type {
  GeocoderOptions,
  GeocoderProvider,
  GeocoderRetrieveOptions,
  GeocoderSuggestOptions,
  GeocodingResult,
  GeocodingSuggestion,
  LatLngLike,
} from '../types'
import type { AddressVerificationOptions, AddressVerificationProvider, StructuredAddressInput, VerifiedAddress } from './AddressVerifier'
import { RateLimitError, retryAfterMs } from '../rate-limit'
import { isAddressConfidence, validAddressCoordinates } from './AddressVerifier'

export const MAPSHQ_API_URL = 'https://api.mapshq.org'

/** The header MapsHQ reads its key from. */
export const MAPSHQ_KEY_HEADER = 'X-MapsHQ-Key'

/** What MapsHQ clients take: `MapsHQGeocoder` and `MapsHQAddressVerifier`. */
export interface MapsHQClientOptions {
  /** A publishable (`mapshq_pk_…`) or secret (`mapshq_sk_…`) key. Sent as the `X-MapsHQ-Key` header. */
  apiKey: string
  /** Default `https://api.mapshq.org`; a staging or self-hosted deployment otherwise. */
  baseUrl?: string
  /** Injectable for tests and for runtimes with their own. */
  fetch?: typeof fetch
  /** Milliseconds before a request is given up. Default 10000. */
  timeoutMs?: number
  /** Extra request headers. */
  headers?: Record<string, string>
}

export type MapsHQGeocoderOptions = MapsHQClientOptions

/** A MapsHQ error answer: `status` is the HTTP status, `code` MapsHQ's stable code (`invalid_parameter`, `engine_unavailable`, …). */
export class MapsHQError extends Error {
  status: number
  code: string
  /** The `X-Request-Id` to quote to support. */
  requestId?: string
  /** The parameter a validation error names. */
  param?: string

  constructor(message: string, details: { status: number, code: string, requestId?: string, param?: string }) {
    super(message)
    this.name = 'MapsHQError'
    this.status = details.status
    this.code = details.code
    this.requestId = details.requestId
    this.param = details.param
  }
}

/** 401 (`missing_key`, `invalid_key`) or 403 (`origin_not_allowed`, `insufficient_scope`): the key will not work until it is changed. */
export class MapsHQAuthError extends MapsHQError {
  constructor(message: string, details: { status: number, code: string, requestId?: string }) {
    super(message, details)
    this.name = 'MapsHQAuthError'
  }
}

/** 429 `quota_exceeded`: the plan's quota is used up. `upgradeUrl` is where to raise it. */
export class MapsHQQuotaError extends MapsHQError {
  upgradeUrl?: string
  /** Milliseconds until the quota resets, where the answer says. */
  retryAfter?: number

  constructor(message: string, details: { code: string, requestId?: string, upgradeUrl?: string, retryAfter?: number }) {
    super(message, { status: 429, ...details })
    this.name = 'MapsHQQuotaError'
    this.upgradeUrl = details.upgradeUrl
    this.retryAfter = details.retryAfter
  }
}

/**
 * 429 `rate_limited`: too many requests a second. A `RateLimitError`, so a
 * `GeocoderChain` skips the provider for `retryAfter` milliseconds.
 */
export class MapsHQRateLimitError extends RateLimitError {
  status: number = 429
  code: string
  requestId?: string

  constructor(retryAfter: number, details: { code: string, requestId?: string }) {
    super('mapshq', retryAfter)
    this.name = 'MapsHQRateLimitError'
    this.code = details.code
    this.requestId = details.requestId
  }
}

interface ProblemBody {
  code?: string
  error?: string
  message?: string
  title?: string
  detail?: string
  param?: string
  upgrade_url?: string
}

interface Envelope {
  results?: GeocodingResult[]
  result?: GeocodingResult | null
  attribution?: string
}

/** The error a failed MapsHQ response stands for. */
export async function mapsHQError(response: Response): Promise<Error> {
  let body: ProblemBody = {}
  try {
    body = await response.json() as ProblemBody
  }
  catch {}
  const requestId = response.headers.get('X-Request-Id') ?? undefined
  const code = body.code ?? body.error ?? `http_${response.status}`
  const message = `MapsHQ ${response.status} ${code}: ${body.message ?? body.detail ?? body.title ?? response.statusText}`
  if (response.status === 401 || response.status === 403)
    return new MapsHQAuthError(message, { status: response.status, code, requestId })
  if (response.status === 429) {
    const retryAfter = retryAfterMs(response)
    if (code === 'quota_exceeded')
      return new MapsHQQuotaError(message, { code, requestId, upgradeUrl: body.upgrade_url, retryAfter })
    return new MapsHQRateLimitError(retryAfter ?? 1000, { code, requestId })
  }
  return new MapsHQError(message, { status: response.status, code, requestId, param: body.param })
}

/**
 * The HTTP side every MapsHQ client shares: the key header, the timeout,
 * and errors made typed. Aborts by the caller's signal reject as aborts.
 */
export class MapsHQClient {
  readonly baseUrl: string
  private apiKey: string
  private fetcher?: typeof fetch
  private timeoutMs: number
  private headers: Record<string, string>

  constructor(opts: MapsHQClientOptions) {
    if (!opts?.apiKey)
      throw new Error('MapsHQ requires an apiKey')
    this.apiKey = opts.apiKey
    this.baseUrl = (opts.baseUrl ?? MAPSHQ_API_URL).replace(/\/$/, '')
    this.fetcher = opts.fetch
    this.timeoutMs = opts.timeoutMs ?? 10_000
    this.headers = opts.headers ?? {}
  }

  /** Send a request to `path` (under `/v1`). Resolves with the response when it is OK, or null on 404 and 410 when `missingIsNull`. */
  async request(path: string, init: { method?: string, params?: URLSearchParams, body?: unknown, signal?: AbortSignal, timeoutMs?: number, missingIsNull?: boolean } = {}): Promise<Response | null> {
    const signal = init.signal
    if (signal?.aborted)
      throw signal.reason instanceof Error ? signal.reason : new DOMException('The operation was aborted.', 'AbortError')
    const controller = new AbortController()
    let timedOut = false
    const onAbort = (): void => controller.abort(signal?.reason)
    signal?.addEventListener('abort', onAbort, { once: true })
    const timeoutMs = init.timeoutMs ?? this.timeoutMs
    const timer = timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true
          controller.abort()
        }, timeoutMs)
      : undefined
    const qs = init.params?.toString()
    const url = `${this.baseUrl}/v1/${path}${qs ? `?${qs}` : ''}`
    const headers: Record<string, string> = { Accept: 'application/json', ...this.headers, [MAPSHQ_KEY_HEADER]: this.apiKey }
    if (init.body !== undefined)
      headers['Content-Type'] = 'application/json'
    try {
      const response = await (this.fetcher ?? fetch)(url, {
        method: init.method ?? 'GET',
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: controller.signal,
      })
      if (init.missingIsNull && (response.status === 404 || response.status === 410))
        return null
      if (!response.ok)
        throw await mapsHQError(response)
      return response
    }
    catch (err) {
      if (timedOut && !signal?.aborted)
        throw new MapsHQError(`MapsHQ ${path} timed out after ${timeoutMs} ms`, { status: 0, code: 'timeout' })
      throw err
    }
    finally {
      if (timer !== undefined)
        clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  }
}

/** What a result's place type means in OpenStreetMap's words, for the icons search shows. */
const OSM_FOR_TYPE: Record<string, [string, string]> = {
  country: ['place', 'country'],
  region: ['place', 'state'],
  district: ['place', 'suburb'],
  place: ['place', 'city'],
  postcode: ['place', 'postcode'],
  address: ['place', 'house'],
}

/**
 * A MapsHQ result with the property names ts-maps reads filled in under
 * both spellings (`housenumber` and `house_number`, `street` and `road`), and
 * `osm_key`/`osm_value` from its place type where it has none.
 */
export function normalizeMapsHQResult(result: GeocodingResult): GeocodingResult {
  const props: Record<string, unknown> = { ...result.properties }
  props.housenumber ??= props.house_number
  props.house_number ??= props.housenumber
  props.street ??= props.road
  props.road ??= props.street
  const osm = result.placeType ? OSM_FOR_TYPE[result.placeType] : undefined
  if (osm && props.osm_key === undefined && props.osm_value === undefined) {
    props.osm_key = osm[0]
    props.osm_value = props.street && !props.housenumber && result.placeType === 'address' ? 'street' : osm[1]
  }
  for (const key of Object.keys(props)) {
    if (props[key] === undefined)
      delete props[key]
  }
  return { ...result, properties: props }
}

/** A MapsHQ result as a suggestion: its stable id, the label split at the first comma. */
function toSuggestion(result: GeocodingResult): GeocodingSuggestion | undefined {
  const props = result.properties ?? {}
  const id = props.id
  if (typeof id !== 'string' && typeof id !== 'number')
    return undefined
  const comma = result.text.indexOf(',')
  return {
    id: String(id),
    text: comma > 0 ? result.text.slice(0, comma).trim() : result.text,
    secondaryText: comma > 0 ? result.text.slice(comma + 1).trim() || undefined : undefined,
    placeType: result.placeType,
    center: result.center,
    properties: props,
  }
}

function geocoderParams(opts: GeocoderOptions | undefined, params: URLSearchParams = new URLSearchParams()): URLSearchParams {
  if (opts?.limit !== undefined)
    params.set('limit', String(opts.limit))
  if (opts?.proximity) {
    params.set('lat', String(opts.proximity.lat))
    params.set('lng', String(opts.proximity.lng))
  }
  if (opts?.bbox)
    params.set('bbox', opts.bbox.join(','))
  if (opts?.countries?.length)
    params.set('countries', opts.countries.map(c => c.toLowerCase()).join(','))
  if (opts?.language)
    params.set('language', opts.language)
  return params
}

export class MapsHQGeocoder implements GeocoderProvider {
  name: string = 'mapshq'
  autocomplete: boolean = true
  /** The data credit of the latest answer, for the map's attribution. */
  attribution?: string
  private client: MapsHQClient

  constructor(opts: MapsHQGeocoderOptions) {
    this.client = new MapsHQClient(opts)
  }

  get baseUrl(): string {
    return this.client.baseUrl
  }

  async search(query: string, opts?: GeocoderOptions): Promise<GeocodingResult[]> {
    const q = query.trim()
    if (!q)
      return []
    const params = new URLSearchParams({ q })
    return this.results('search', geocoderParams({ limit: 5, ...opts }, params), opts?.signal)
  }

  async reverse(center: LatLngLike, opts?: GeocoderOptions): Promise<GeocodingResult[]> {
    const params = new URLSearchParams({ lat: String(center.lat), lng: String(center.lng) })
    if (opts?.limit !== undefined)
      params.set('limit', String(opts.limit))
    if (opts?.language)
      params.set('language', opts.language)
    return this.results('reverse', params, opts?.signal)
  }

  async suggest(query: string, opts?: GeocoderSuggestOptions): Promise<GeocodingSuggestion[]> {
    const q = query.trim()
    if (!q)
      return []
    const params = geocoderParams({ limit: 5, ...opts }, new URLSearchParams({ q }))
    if (opts?.sessionToken)
      params.set('session_token', opts.sessionToken)
    const results = await this.results('suggest', params, opts?.signal)
    return results.map(toSuggestion).filter((s): s is GeocodingSuggestion => !!s)
  }

  async retrieve(id: string, opts?: GeocoderRetrieveOptions): Promise<GeocodingResult | null> {
    const params = new URLSearchParams()
    if (opts?.sessionToken)
      params.set('session_token', opts.sessionToken)
    if (opts?.language)
      params.set('language', opts.language)
    const response = await this.client.request(`retrieve/${encodeURIComponent(id)}`, { params, signal: opts?.signal, missingIsNull: true })
    if (!response)
      return null
    const body = await response.json() as Envelope
    this.noteAttribution(body)
    const result = body.result ?? body.results?.[0]
    return result ? normalizeMapsHQResult(result) : null
  }

  private async results(path: string, params: URLSearchParams, signal?: AbortSignal): Promise<GeocodingResult[]> {
    const response = (await this.client.request(path, { params, signal }))!
    const body = await response.json() as Envelope
    this.noteAttribution(body)
    return Array.isArray(body.results) ? body.results.map(normalizeMapsHQResult) : []
  }

  private noteAttribution(body: Envelope): void {
    if (typeof body.attribution === 'string' && body.attribution)
      this.attribution = body.attribution
  }
}

export type MapsHQAddressVerifierOptions = MapsHQClientOptions

/**
 * Structured address verification on MapsHQ: `POST /v1/verify` with the
 * address fields, answering a `VerifiedAddress` (`rooftop` where MapsHQ has
 * the building) or null. Auth, quota and rate-limit failures reject with the
 * typed MapsHQ errors, so an `AddressVerifierChain` falls through to the next
 * verifier.
 */
export class MapsHQAddressVerifier implements AddressVerificationProvider {
  name: string = 'mapshq'
  private client: MapsHQClient

  constructor(opts: MapsHQAddressVerifierOptions) {
    this.client = new MapsHQClient(opts)
  }

  async verify(input: StructuredAddressInput, opts?: AddressVerificationOptions): Promise<VerifiedAddress | null> {
    if (!input.line.trim())
      return null
    const body: Record<string, unknown> = {
      line: input.line.trim(),
      city: input.city.trim(),
      postalCode: input.postalCode.trim(),
    }
    if (input.region?.trim())
      body.region = input.region.trim()
    if (input.country?.trim())
      body.country = input.country.trim()
    if (opts?.bbox)
      body.bbox = opts.bbox
    if (opts?.countries?.length)
      body.countries = opts.countries.map(c => c.toLowerCase())
    if (opts?.language)
      body.language = opts.language
    const response = await this.client.request('verify', { method: 'POST', body, signal: opts?.signal, timeoutMs: opts?.timeoutMs, missingIsNull: true })
    if (!response)
      return null
    const raw = await response.json() as VerifiedAddress | { result?: VerifiedAddress | null } | null
    const address = raw && 'result' in raw ? raw.result : raw as VerifiedAddress | null
    if (!address || !validAddressCoordinates(address) || !isAddressConfidence(address.confidence))
      return null
    return { ...address, source: address.source || this.name }
  }
}
