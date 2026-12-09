// MapsHQ — a hosted geocoder with session-billed typeahead.
//
// Docs: https://api.mapshq.org
//   GET  /v1/suggest?q=&limit=&lat=&lng=&bbox=&countries=&language=&session_token=
//   GET  /v1/retrieve/{id}?session_token=&language=
//   GET  /v1/search?q=&limit=&lat=&lng=&bbox=&countries=&language=
//   GET  /v1/reverse?lat=&lng=&limit=&language=
//   POST /v1/directions  { waypoints, profile, alternatives, language, departAt }
//   POST /v1/matrix      { origins, destinations, profile, metric }
//   GET  /v1/isochrone?center=&profile=&contours=&contourMetric=&denoise=&generalize=
//   POST /v1/elevation   { points }
//
// Every answer is `{ results: GeocodingResult[], attribution }`: `/v1/search`
// and `/v1/reverse` follow the Gazetteer wire contract, so `GazetteerGeocoder`
// with a `baseUrl` and the key header also reaches them. This provider adds
// the suggest/retrieve pair, sessions, the key header and typed errors.
//
// The key goes in the `X-MapsHQ-Key` header, never in the URL. Errors are
// problem-style JSON (`{ code, message, param? }`) with an `X-Request-Id`.

import type {
  DirectionsOptions,
  DirectionsProvider,
  ElevationOptions,
  ElevationProvider,
  GeocoderOptions,
  GeocoderProvider,
  GeocoderRetrieveOptions,
  GeocoderSuggestOptions,
  GeocodingResult,
  GeocodingSuggestion,
  IsochroneOptions,
  IsochronePolygon,
  IsochroneProvider,
  LatLngLike,
  MatrixOptions,
  MatrixProvider,
  MatrixResult,
  Route,
  RouteStep,
} from '../types'
import type { AddressVerificationOptions, AddressVerificationProvider, StructuredAddressInput, VerifiedAddress } from './AddressVerifier'
import { RateLimitError, retryAfterMs } from '../rate-limit'
import { streetProfile } from '../transit'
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

/** A MapsHQ error answer: `status` is the HTTP status, `code` MapsHQ's stable code (`invalid_parameter`, `unavailable`, …). */
export class MapsHQError extends Error {
  status: number
  code: string
  /** The `X-Request-Id` to quote to support. */
  requestId?: string
  /** The parameter a validation error names. */
  param?: string
  /** Milliseconds before retrying, when the server sends `Retry-After` (e.g. 503 `unavailable`). */
  retryAfter?: number

  constructor(message: string, details: { status: number, code: string, requestId?: string, param?: string, retryAfter?: number }) {
    super(message)
    this.name = 'MapsHQError'
    this.status = details.status
    this.code = details.code
    this.requestId = details.requestId
    this.param = details.param
    this.retryAfter = details.retryAfter
  }
}

/** 401 (`missing_key`, `invalid_key`) or 403 (`origin_not_allowed`, `scope_not_allowed`): the key will not work until it is changed. */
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
  /** When the quota resets, parsed from `reset_at` when present. */
  resetAt?: Date

  constructor(message: string, details: { code: string, requestId?: string, upgradeUrl?: string, retryAfter?: number, resetAt?: Date }) {
    super(message, { status: 429, ...details })
    this.name = 'MapsHQQuotaError'
    this.upgradeUrl = details.upgradeUrl
    this.retryAfter = details.retryAfter
    this.resetAt = details.resetAt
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
  detail?: string

  constructor(retryAfter: number, details: { code: string, requestId?: string, detail?: string }) {
    super('mapshq', retryAfter)
    this.name = 'MapsHQRateLimitError'
    this.code = details.code
    this.requestId = details.requestId
    this.detail = details.detail
  }
}

interface ProblemBody {
  code?: string
  error?: string
  message?: string
  title?: string
  detail?: string
  param?: string
  request_id?: string
  reset_at?: string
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
  const requestId = response.headers.get('X-Request-Id') ?? body.request_id ?? undefined
  const code = body.code ?? body.error ?? `http_${response.status}`
  const detail = body.message ?? body.detail ?? body.title ?? response.statusText
  const message = `MapsHQ ${response.status} ${code}: ${detail}`
  if (response.status === 401 || response.status === 403)
    return new MapsHQAuthError(message, { status: response.status, code, requestId })
  if (response.status === 429) {
    const parsedReset = body.reset_at ? new Date(body.reset_at) : undefined
    const resetAt = parsedReset && !Number.isNaN(parsedReset.getTime()) ? parsedReset : undefined
    const retryAfter = retryAfterMs(response) ?? (resetAt ? Math.max(0, resetAt.getTime() - Date.now()) : undefined)
    if (code === 'quota_exceeded')
      return new MapsHQQuotaError(message, { code, requestId, upgradeUrl: body.upgrade_url, retryAfter, resetAt })
    return new MapsHQRateLimitError(retryAfter ?? 1000, { code, requestId, detail })
  }
  const retryAfter = response.status === 503 ? retryAfterMs(response) : undefined
  return new MapsHQError(message, { status: response.status, code, requestId, param: body.param, retryAfter })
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
  async request(path: string, init: { method?: string, params?: URLSearchParams, body?: unknown, signal?: AbortSignal, timeoutMs?: number, missingIsNull?: boolean, accept?: string } = {}): Promise<Response | null> {
    return this.send(`${this.baseUrl}/v1/${path}`, path, init)
  }

  /**
   * Fetch an absolute URL MapsHQ handed out, such as a batch `result_url`.
   * The key header goes only to MapsHQ's own origin: a result link usually
   * points at storage, which must never see a secret key. The timeout covers
   * the response headers, not the body, so a large file can stream.
   */
  async fetchUrl(url: string, init: { signal?: AbortSignal, timeoutMs?: number, accept?: string } = {}): Promise<Response> {
    const sameOrigin = new URL(url, this.baseUrl).origin === new URL(this.baseUrl).origin
    return (await this.send(new URL(url, this.baseUrl).toString(), 'download', { ...init, withKey: sameOrigin, streamBody: true }))!
  }

  /**
   * `label` names the request in a timeout error. With `streamBody`, the
   * caller's signal stays wired to the request after the headers arrive, so
   * aborting it also stops a body that is still being read.
   */
  private async send(target: string, label: string, init: { method?: string, params?: URLSearchParams, body?: unknown, signal?: AbortSignal, timeoutMs?: number, missingIsNull?: boolean, accept?: string, withKey?: boolean, streamBody?: boolean }): Promise<Response | null> {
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
    const url = qs ? `${target}?${qs}` : target
    const headers: Record<string, string> = { Accept: init.accept ?? 'application/json' }
    if (init.withKey !== false) {
      Object.assign(headers, this.headers)
      headers[MAPSHQ_KEY_HEADER] = this.apiKey
    }
    if (init.body !== undefined)
      headers['Content-Type'] = 'application/json'
    let detachAbort = true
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
      if (init.streamBody && response.body)
        detachAbort = false
      return response
    }
    catch (err) {
      if (timedOut && !signal?.aborted)
        throw new MapsHQError(`MapsHQ ${label} timed out after ${timeoutMs} ms`, { status: 0, code: 'timeout' })
      throw err
    }
    finally {
      if (timer !== undefined)
        clearTimeout(timer)
      if (detachAbort)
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
  const id = props.id ?? (result as GeocodingResult & { id?: string | number }).id
  if (typeof id !== 'string' && typeof id !== 'number')
    return undefined
  // Keep unit + street together when a UK-style label starts with `Unit, 10 Street, City`.
  const unit = typeof props.unit === 'string' && props.unit ? props.unit : ''
  const searchFrom = unit && result.text.startsWith(`${unit},`) ? unit.length + 1 : 0
  const comma = result.text.indexOf(',', searchFrom)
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
  if (opts?.types?.length)
    params.set('types', opts.types.join(','))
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
    const response = await this.client.request('verify', { method: 'POST', body, signal: opts?.signal, timeoutMs: opts?.timeoutMs })
    if (!response)
      return null
    const raw = await response.json() as VerifiedAddress | { result?: VerifiedAddress | null } | null
    const address = raw && 'result' in raw ? raw.result : raw as VerifiedAddress | null
    if (!address || !validAddressCoordinates(address) || !isAddressConfidence(address.confidence))
      return null
    return { ...address, source: address.source || this.name }
  }
}

// ---------------------------------------------------------------------------
// Batch geocoding
//
// MapsHQ ADR 0004 and its OpenAPI skeleton plan:
//   POST   /v1/batch          { rows, countries?, language? } -> 202 BatchJob
//   GET    /v1/batch/{id}     -> BatchJob { id, status, rows, processed, result_url }
//   GET    /v1/batch/{id}/results  (M142) the result file, when `result_url` is absent
//   DELETE /v1/batch/{id}     (M142) cancel and delete
//
// `status` is `queued`, `running`, `completed` or `failed`; at most 100,000
// rows go in one job. The result file is newline-delimited JSON, one line per
// row: `{ row, status: 'matched' | 'unmatched' | 'failed', result, reason?,
// input? }`, `row` the 0-based position in the job's rows.
//
// MapsHQ calls no per-job URL back: a `webhook_url` is refused with 400. A
// job's end reaches the team's registered webhook endpoints as `batch.completed`
// or `batch.failed` (dashboard, or `POST /api/webhooks`), signed and retried.
//
// Inputs over the row limit are split into several jobs. The id `submit`
// answers then joins the job ids with commas, in input order, so it stays one
// opaque string a caller can store and hand back later; the row offset of
// each job is its predecessors' `rows`, read from the jobs themselves.
// ---------------------------------------------------------------------------

/** The most rows MapsHQ accepts in one batch job. */
export const MAPSHQ_BATCH_MAX_ROWS = 100_000

/** A batch row: a free-form address or the structured fields `/v1/verify` takes. */
export type MapsHQBatchRow = string | StructuredAddressInput

export type MapsHQBatchState = 'queued' | 'running' | 'completed' | 'failed'

export interface MapsHQBatchGeocoderOptions extends MapsHQClientOptions {
  /** Rows per job before the input is split. Default and maximum `MAPSHQ_BATCH_MAX_ROWS`. */
  maxRowsPerJob?: number
}

export interface MapsHQBatchSubmitOptions {
  /** ISO 3166-1 alpha-2 codes results are limited to. */
  countries?: string[]
  /** BCP 47 language for result labels. */
  language?: string
  signal?: AbortSignal
}

/** One server job of a submission. */
export interface MapsHQBatchJobStatus {
  id: string
  state: MapsHQBatchState
  /** Rows in this job. */
  total: number
  /** Rows processed so far. */
  processed: number
  /** Where the result file can be downloaded once the job completed. */
  resultUrl: string | null
}

export interface MapsHQBatchStatus {
  /** The id `submit` answered. */
  id: string
  /** `failed` if any job failed, `completed` when all did, `queued` while none started, `running` otherwise. */
  state: MapsHQBatchState
  total: number
  processed: number
  /** Each server job, in input order. */
  jobs: MapsHQBatchJobStatus[]
}

export interface MapsHQBatchResult {
  /** Position of the row in the input given to `submit`. */
  index: number
  /** The row as the result file echoes it, or null when it does not. */
  input: Record<string, unknown> | null
  /** `matched` with a result, `unmatched` with none, `failed` with an error. */
  status: 'matched' | 'unmatched' | 'failed'
  result: GeocodingResult | null
  /** Why the row failed. */
  error?: string
}

export interface MapsHQBatchWaitOptions {
  /** First delay between polls. Default 1000 ms. */
  intervalMs?: number
  /** Ceiling the delay backs off to, growing by half each poll. Default 30000 ms. */
  maxIntervalMs?: number
  /** Called with each status polled. */
  onProgress?: (status: MapsHQBatchStatus) => void
  signal?: AbortSignal
}

/** A batch job MapsHQ reported as failed. */
export class MapsHQBatchFailedError extends MapsHQError {
  /** The status that showed the failure. */
  batch: MapsHQBatchStatus

  constructor(batch: MapsHQBatchStatus) {
    const failed = batch.jobs.filter(job => job.state === 'failed').map(job => job.id)
    super(`MapsHQ batch ${batch.id} failed (job ${failed.join(', ')})`, { status: 0, code: 'batch_failed' })
    this.name = 'MapsHQBatchFailedError'
    this.batch = batch
  }
}

interface BatchJobBody {
  id?: string
  status?: string
  rows?: number
  processed?: number
  result_url?: string | null
}

interface BatchResultLine {
  row?: number
  status?: string
  result?: GeocodingResult | null
  reason?: string
  error?: string
  input?: Record<string, unknown> | null
}

const BATCH_STATES: readonly MapsHQBatchState[] = ['queued', 'running', 'completed', 'failed']

function abortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new DOMException('The operation was aborted.', 'AbortError')
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted)
      return reject(abortError(signal))
    let timer: ReturnType<typeof setTimeout> | undefined
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(abortError(signal!))
    }
    timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function batchRow(row: MapsHQBatchRow): Record<string, string> {
  if (typeof row === 'string')
    return { q: row.trim() }
  const out: Record<string, string> = { line: row.line.trim(), city: row.city.trim(), postalCode: row.postalCode.trim() }
  if (row.region?.trim())
    out.region = row.region.trim()
  if (row.country?.trim())
    out.country = row.country.trim()
  return out
}

function jobIds(id: string): string[] {
  const ids = id.split(',').map(part => part.trim()).filter(Boolean)
  if (!ids.length)
    throw new Error('A MapsHQ batch id is required')
  return ids
}

function combinedState(jobs: MapsHQBatchJobStatus[]): MapsHQBatchState {
  if (jobs.some(job => job.state === 'failed'))
    return 'failed'
  if (jobs.every(job => job.state === 'completed'))
    return 'completed'
  if (jobs.every(job => job.state === 'queued'))
    return 'queued'
  return 'running'
}

/**
 * Asynchronous batch geocoding on MapsHQ: submit rows, poll or wait for the
 * job, then iterate the results in input order. Needs a secret key, so it
 * belongs on a server.
 *
 * ```ts
 * const batch = new MapsHQBatchGeocoder({ apiKey: process.env.MAPSHQ_SECRET_KEY! })
 * const { id } = await batch.submit(['1600 Pennsylvania Ave NW, Washington', '10 Downing St, London'])
 * await batch.wait(id)
 * for await (const row of batch.results(id))
 *   console.log(row.index, row.result?.center ?? row.error)
 * ```
 */
export class MapsHQBatchGeocoder {
  name: string = 'mapshq'
  private client: MapsHQClient
  private maxRowsPerJob: number

  constructor(opts: MapsHQBatchGeocoderOptions) {
    this.client = new MapsHQClient(opts)
    const max = opts.maxRowsPerJob ?? MAPSHQ_BATCH_MAX_ROWS
    if (!Number.isInteger(max) || max < 1 || max > MAPSHQ_BATCH_MAX_ROWS)
      throw new Error(`maxRowsPerJob must be an integer from 1 to ${MAPSHQ_BATCH_MAX_ROWS}`)
    this.maxRowsPerJob = max
  }

  get baseUrl(): string {
    return this.client.baseUrl
  }

  /**
   * Start a batch job for `rows`. Inputs over the row limit become several
   * jobs; if one of them is refused, the ones already accepted are cancelled
   * before the error is rethrown, so nothing is left running unseen.
   */
  async submit(rows: MapsHQBatchRow[], opts: MapsHQBatchSubmitOptions = {}): Promise<{ id: string }> {
    if (!rows.length)
      throw new Error('A MapsHQ batch needs at least one row')
    const options: Record<string, unknown> = {}
    if (opts.countries?.length)
      options.countries = opts.countries.map(c => c.toLowerCase())
    if (opts.language)
      options.language = opts.language
    const ids: string[] = []
    try {
      for (let start = 0; start < rows.length; start += this.maxRowsPerJob) {
        const chunk = rows.slice(start, start + this.maxRowsPerJob).map(batchRow)
        const response = (await this.client.request('batch', { method: 'POST', body: { rows: chunk, ...options }, signal: opts.signal }))!
        const job = await response.json() as BatchJobBody
        if (!job.id)
          throw new MapsHQError('MapsHQ accepted a batch without an id', { status: response.status, code: 'invalid_response', requestId: response.headers.get('X-Request-Id') ?? undefined })
        ids.push(job.id)
      }
    }
    catch (err) {
      await Promise.allSettled(ids.map(id => this.client.request(`batch/${encodeURIComponent(id)}`, { method: 'DELETE', missingIsNull: true })))
      throw err
    }
    return { id: ids.join(',') }
  }

  /** The progress of a submission, summed over its jobs. */
  async status(id: string, opts: { signal?: AbortSignal } = {}): Promise<MapsHQBatchStatus> {
    const jobs: MapsHQBatchJobStatus[] = []
    for (const jobId of jobIds(id))
      jobs.push(await this.job(jobId, opts.signal))
    return {
      id,
      state: combinedState(jobs),
      total: jobs.reduce((sum, job) => sum + job.total, 0),
      processed: jobs.reduce((sum, job) => sum + job.processed, 0),
      jobs,
    }
  }

  /**
   * Poll until every job completed, backing off from `intervalMs` to
   * `maxIntervalMs`. Rejects with `MapsHQBatchFailedError` when a job fails,
   * and with the abort reason when `signal` aborts, without another request.
   */
  async wait(id: string, opts: MapsHQBatchWaitOptions = {}): Promise<MapsHQBatchStatus> {
    let delay = Math.max(0, opts.intervalMs ?? 1000)
    const ceiling = Math.max(delay, opts.maxIntervalMs ?? 30_000)
    for (;;) {
      const status = await this.status(id, { signal: opts.signal })
      opts.onProgress?.(status)
      if (status.state === 'completed')
        return status
      if (status.state === 'failed')
        throw new MapsHQBatchFailedError(status)
      await sleep(delay, opts.signal)
      delay = Math.min(ceiling, Math.max(1, delay * 1.5))
    }
  }

  /**
   * The rows of a completed submission, in input order, read from the result
   * files as they stream in. A failed row carries `error` and iteration goes
   * on; aborting `signal` cancels the download in flight.
   */
  async* results(id: string, opts: { signal?: AbortSignal } = {}): AsyncGenerator<MapsHQBatchResult> {
    const status = await this.status(id, opts)
    const pending = status.jobs.find(job => job.state !== 'completed')
    if (pending) {
      if (pending.state === 'failed')
        throw new MapsHQBatchFailedError(status)
      throw new MapsHQError(`MapsHQ batch job ${pending.id} is ${pending.state}, not completed`, { status: 0, code: 'batch_not_ready' })
    }
    let offset = 0
    for (const job of status.jobs) {
      const response = job.resultUrl
        ? await this.client.fetchUrl(job.resultUrl, { signal: opts.signal, accept: 'application/x-ndjson' })
        : (await this.client.request(`batch/${encodeURIComponent(job.id)}/results`, { signal: opts.signal, accept: 'application/x-ndjson' }))!
      for await (const line of ndjsonLines(response, opts.signal))
        yield resultRow(line, offset)
      offset += job.total
    }
  }

  /** Cancel a submission's jobs. Jobs MapsHQ no longer knows are skipped. */
  async cancel(id: string, opts: { signal?: AbortSignal } = {}): Promise<void> {
    for (const jobId of jobIds(id))
      await this.client.request(`batch/${encodeURIComponent(jobId)}`, { method: 'DELETE', signal: opts.signal, missingIsNull: true })
  }

  private async job(id: string, signal?: AbortSignal): Promise<MapsHQBatchJobStatus> {
    const response = (await this.client.request(`batch/${encodeURIComponent(id)}`, { signal }))!
    const body = await response.json() as BatchJobBody
    const state = BATCH_STATES.includes(body.status as MapsHQBatchState) ? body.status as MapsHQBatchState : undefined
    if (!state)
      throw new MapsHQError(`MapsHQ batch job ${id} has an unknown status ${JSON.stringify(body.status)}`, { status: response.status, code: 'invalid_response', requestId: response.headers.get('X-Request-Id') ?? undefined })
    return {
      id: body.id ?? id,
      state,
      total: body.rows ?? 0,
      processed: body.processed ?? 0,
      resultUrl: body.result_url ?? null,
    }
  }
}

function resultRow(line: BatchResultLine, offset: number): MapsHQBatchResult {
  if (typeof line.row !== 'number')
    throw new MapsHQError('A MapsHQ batch result line has no row number', { status: 0, code: 'invalid_response' })
  const result = line.result ? normalizeMapsHQResult(line.result) : null
  const status = line.status === 'failed' || line.status === 'unmatched' || line.status === 'matched'
    ? line.status
    : result ? 'matched' : 'unmatched'
  const row: MapsHQBatchResult = { index: offset + line.row, input: line.input ?? null, status, result: status === 'failed' ? null : result }
  if (status === 'failed')
    row.error = line.reason ?? line.error ?? 'failed'
  return row
}

/** The JSON lines of a response body, parsed as they arrive. Aborting `signal` cancels the read. */
async function* ndjsonLines(response: Response, signal?: AbortSignal): AsyncGenerator<BatchResultLine> {
  if (!response.body) {
    for (const line of (await response.text()).split('\n')) {
      if (line.trim())
        yield JSON.parse(line) as BatchResultLine
    }
    return
  }
  const reader = response.body.getReader()
  const onAbort = (): void => {
    reader.cancel(signal?.reason).catch(() => {})
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  const decoder = new TextDecoder()
  let buffer = ''
  let finished = false
  try {
    for (;;) {
      if (signal?.aborted)
        throw abortError(signal)
      const { done, value } = await reader.read()
      if (signal?.aborted)
        throw abortError(signal)
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true })
      let newline = buffer.indexOf('\n')
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (line)
          yield JSON.parse(line) as BatchResultLine
        newline = buffer.indexOf('\n')
      }
      if (done)
        break
    }
    finished = true
    if (buffer.trim())
      yield JSON.parse(buffer) as BatchResultLine
  }
  finally {
    signal?.removeEventListener('abort', onAbort)
    // Stopped early (a `break` in the caller's loop, an abort, a bad line):
    // cancel the body so the download stops instead of running on unread.
    if (!finished)
      await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

/*
 * Routing (#173 to #178 in MapsHQ): directions, matrices, isochrones and
 * elevation on the same key and client as the geocoder. MapsHQ answers in
 * ts-maps' own shapes (`Route`, `RouteStep`, `IsochronePolygon`), so these
 * providers check what came back rather than translate it, and the route
 * layers and turn-by-turn navigation read it as they read any provider's.
 * Each keeps the data credit of its latest answer in `attribution`.
 */

/** A coordinate as MapsHQ's routing parameters take it: `"lat,lng"`. */
function routingPoint(point: LatLngLike): string {
  return `${point.lat},${point.lng}`
}

function isPoint(value: unknown): value is LatLngLike {
  const point = value as LatLngLike | null
  return !!point && Number.isFinite(point.lat) && Number.isFinite(point.lng)
}

function points(value: unknown, what: string): LatLngLike[] {
  if (!Array.isArray(value) || !value.every(isPoint))
    throw new MapsHQError(`MapsHQ answered ${what} that is not a list of coordinates`, { status: 200, code: 'invalid_response' })
  return value.map(point => ({ lat: point.lat, lng: point.lng }))
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function routeStep(raw: RouteStep): RouteStep {
  return {
    ...raw,
    distance: finiteOr(raw.distance, 0),
    duration: finiteOr(raw.duration, 0),
    instruction: typeof raw.instruction === 'string' ? raw.instruction : '',
    geometry: points(raw.geometry ?? [], 'a step geometry'),
  }
}

function route(raw: Route): Route {
  return {
    ...raw,
    distance: finiteOr(raw.distance, 0),
    duration: finiteOr(raw.duration, 0),
    geometry: points(raw.geometry, 'a route geometry'),
    steps: Array.isArray(raw.steps) ? raw.steps.map(routeStep) : [],
    ...(Array.isArray(raw.legs) ? { legs: raw.legs.map(route) } : {}),
  }
}

/** MapsHQ answers `null` for a pair it cannot route; ts-maps reads that as unreachable, as OSRM's does. */
function matrixRows(value: unknown): number[][] | undefined {
  if (!Array.isArray(value))
    return undefined
  return value.map(row => (Array.isArray(row) ? row : []).map(cell => (typeof cell === 'number' && Number.isFinite(cell) ? cell : Number.POSITIVE_INFINITY)))
}

export type MapsHQRoutingOptions = MapsHQClientOptions

/** Driving, walking and cycling routes from `POST /v1/directions`, with up to 25 waypoints. */
export class MapsHQDirections implements DirectionsProvider {
  name: string = 'mapshq'
  attribution?: string
  private client: MapsHQClient

  constructor(opts: MapsHQRoutingOptions) {
    this.client = new MapsHQClient(opts)
  }

  async getDirections(waypoints: LatLngLike[], opts?: DirectionsOptions): Promise<Route[]> {
    if (waypoints.length < 2)
      throw new Error('MapsHQ directions need at least two waypoints')
    const body: Record<string, unknown> = {
      waypoints: waypoints.map(routingPoint),
      profile: streetProfile(opts?.profile, 'MapsHQ'),
    }
    if (opts?.alternatives)
      body.alternatives = true
    if (opts?.language)
      body.language = opts.language
    if (opts?.departAt)
      body.departAt = opts.departAt.toISOString()
    if (opts?.arriveBy)
      throw new Error('MapsHQ directions take a departure time, not an arrival time')
    // One navigation session per trip: the reroutes that share it are not billed again.
    if (opts?.sessionToken)
      body.session_token = opts.sessionToken
    const response = await this.client.request('directions', { method: 'POST', body, signal: opts?.signal })
    const answer = await response!.json() as { routes?: Route[], attribution?: string }
    this.attribution = answer.attribution ?? this.attribution
    return (answer.routes ?? []).map(route)
  }
}

/** Travel times and distances between every origin and destination, from `POST /v1/matrix`. */
export class MapsHQMatrix implements MatrixProvider {
  name: string = 'mapshq'
  attribution?: string
  private client: MapsHQClient

  constructor(opts: MapsHQRoutingOptions) {
    this.client = new MapsHQClient(opts)
  }

  async getMatrix(origins: LatLngLike[], destinations: LatLngLike[], opts?: MatrixOptions): Promise<MatrixResult> {
    if (origins.length === 0 || destinations.length === 0)
      throw new Error('MapsHQ matrix requires at least one origin and one destination')
    const response = await this.client.request('matrix', {
      method: 'POST',
      body: {
        origins: origins.map(routingPoint),
        destinations: destinations.map(routingPoint),
        profile: streetProfile(opts?.profile, 'MapsHQ'),
        metric: opts?.metric ?? 'time',
      },
      signal: opts?.signal,
    })
    const answer = await response!.json() as { durations?: unknown, distances?: unknown, attribution?: string }
    this.attribution = answer.attribution ?? this.attribution
    const result: MatrixResult = {}
    const durations = matrixRows(answer.durations)
    const distances = matrixRows(answer.distances)
    if (durations)
      result.durations = durations
    if (distances)
      result.distances = distances
    return result
  }
}

/** The area reachable within each contour, from `GET /v1/isochrone`, smallest contour first. */
export class MapsHQIsochrone implements IsochroneProvider {
  name: string = 'mapshq'
  attribution?: string
  private client: MapsHQClient

  constructor(opts: MapsHQRoutingOptions) {
    this.client = new MapsHQClient(opts)
  }

  async getIsochrones(center: LatLngLike, opts: IsochroneOptions): Promise<IsochronePolygon[]> {
    if (!opts?.contours?.length)
      throw new Error('MapsHQ isochrones need at least one contour')
    const params = new URLSearchParams({
      center: routingPoint(center),
      profile: streetProfile(opts.profile, 'MapsHQ'),
      contours: opts.contours.join(','),
      contourMetric: opts.contourMetric ?? 'time',
    })
    if (opts.denoise !== undefined)
      params.set('denoise', String(opts.denoise))
    if (opts.generalize !== undefined)
      params.set('generalize', String(opts.generalize))
    const response = await this.client.request('isochrone', { params, signal: opts.signal })
    const answer = await response!.json() as { isochrones?: IsochronePolygon[], attribution?: string }
    this.attribution = answer.attribution ?? this.attribution
    return (answer.isochrones ?? []).map(polygon => ({
      contour: finiteOr(polygon.contour, 0),
      geometry: points(polygon.geometry, 'an isochrone ring'),
      ...(Array.isArray(polygon.holes) ? { holes: polygon.holes.map(hole => points(hole, 'an isochrone hole')) } : {}),
    }))
  }
}

/** Surface height in metres at each point, from `POST /v1/elevation`; `null` outside the elevation model's coverage. */
export class MapsHQElevation implements ElevationProvider {
  name: string = 'mapshq'
  attribution?: string
  private client: MapsHQClient

  constructor(opts: MapsHQRoutingOptions) {
    this.client = new MapsHQClient(opts)
  }

  async getElevations(locations: LatLngLike[], opts?: ElevationOptions): Promise<Array<number | null>> {
    if (locations.length === 0)
      return []
    const response = await this.client.request('elevation', {
      method: 'POST',
      body: { points: locations.map(routingPoint) },
      signal: opts?.signal,
    })
    const answer = await response!.json() as { elevations?: unknown[], attribution?: string }
    this.attribution = answer.attribution ?? this.attribution
    const elevations = Array.isArray(answer.elevations) ? answer.elevations : []
    if (elevations.length !== locations.length)
      throw new MapsHQError(`MapsHQ answered ${elevations.length} elevations for ${locations.length} points`, { status: 200, code: 'invalid_response' })
    return elevations.map(value => (typeof value === 'number' && Number.isFinite(value) ? value : null))
  }
}
