// Nominatim — OSM-powered geocoder. Default provider (keyless).
//
// Usage policy: https://operations.osmfoundation.org/policies/nominatim/
// The default public instance asks for a meaningful User-Agent header and a
// maximum of 1 request per second, and forbids autocomplete (search as you
// type). We send a polite default UA, space requests to the public server a
// second apart, in order, and say it's not for autocomplete.
// A Nominatim of your own (`baseUrl`) has no such limits unless you set them.

import type {
  GeocoderOptions,
  GeocoderProvider,
  GeocodingResult,
  LatLngLike,
} from '../types'
import type { RateLimitOptions } from '../rate-limit'
import { RateLimiter } from '../rate-limit'

export interface NominatimOptions {
  baseUrl?: string
  userAgent?: string
  /** How a 429 is retried and backed off from. See `RateLimiter`. */
  rateLimit?: RateLimitOptions
  /**
   * Milliseconds between requests, which go out in the order asked. Default
   * 1000 for the public server (its policy: one a second), 0 for your own.
   */
  interval?: number
  /** Whether it may be searched as you type. Default false for the public server, true for your own. */
  autocomplete?: boolean
  /** Injectable for tests. */
  fetch?: typeof fetch
}

interface NominatimAddress {
  country?: string
  country_code?: string
  state?: string
  city?: string
  town?: string
  village?: string
  road?: string
  postcode?: string
  [key: string]: string | undefined
}

interface NominatimRaw {
  place_id?: number
  licence?: string
  osm_type?: string
  osm_id?: number
  lat: string
  lon: string
  display_name: string
  class?: string
  type?: string
  importance?: number
  boundingbox?: [string, string, string, string] // [south, north, west, east]
  address?: NominatimAddress
}

function mapPlaceType(klass?: string, type?: string): GeocodingResult['placeType'] {
  if (klass === 'boundary' && type === 'administrative')
    return 'region'
  if (type === 'country')
    return 'country'
  if (type === 'state' || type === 'province')
    return 'region'
  if (type === 'city' || type === 'town' || type === 'village')
    return 'place'
  if (type === 'postcode')
    return 'postcode'
  if (type === 'administrative')
    return 'district'
  if (klass === 'highway' || klass === 'place' && type === 'house')
    return 'address'
  if (klass === 'amenity' || klass === 'shop' || klass === 'tourism')
    return 'poi'
  return undefined
}

function parseRaw(raw: NominatimRaw): GeocodingResult {
  const lat = Number.parseFloat(raw.lat)
  const lng = Number.parseFloat(raw.lon)
  const result: GeocodingResult = {
    text: raw.display_name,
    center: { lat, lng },
    properties: { ...raw.address, osm_id: raw.osm_id, osm_type: raw.osm_type, class: raw.class, type: raw.type },
  }
  if (raw.boundingbox) {
    const [south, north, west, east] = raw.boundingbox.map(Number.parseFloat)
    result.bbox = [west, south, east, north]
  }
  const placeType = mapPlaceType(raw.class, raw.type)
  if (placeType)
    result.placeType = placeType
  if (typeof raw.importance === 'number')
    result.relevance = Math.max(0, Math.min(1, raw.importance))
  return result
}

function makeAbortError(signal?: AbortSignal): Error {
  const reason = signal?.reason
  if (reason instanceof Error)
    return reason
  const err = new Error('The operation was aborted.')
  err.name = 'AbortError'
  return err
}

interface SpacedEntry {
  run: () => void
  onAbort?: () => void
  signal?: AbortSignal
}

/**
 * Runs each request at least `gap` ms after the previous non-aborted request,
 * in FIFO order. Aborted waiters cancel their timer when no waiters remain and
 * never consume a future slot.
 */
function spaced(gap: number): (run: () => void, onAbortReject: (err: Error) => void, signal?: AbortSignal) => void {
  let lastDispatched = -Infinity
  let timer: ReturnType<typeof setTimeout> | null = null
  const queue: SpacedEntry[] = []

  const pump = (): void => {
    if (timer !== null)
      return
    while (queue.length > 0) {
      const wait = gap > 0 ? Math.max(0, lastDispatched + gap - Date.now()) : 0
      if (wait > 0) {
        timer = setTimeout(() => {
          timer = null
          pump()
        }, wait)
        return
      }
      const head = queue.shift()!
      if (head.signal && head.onAbort)
        head.signal.removeEventListener('abort', head.onAbort)
      lastDispatched = Date.now()
      head.run()
      if (gap > 0 && queue.length > 0) {
        timer = setTimeout(() => {
          timer = null
          pump()
        }, gap)
        return
      }
    }
  }

  return (run, onAbortReject, signal) => {
    if (signal?.aborted) {
      onAbortReject(makeAbortError(signal))
      return
    }
    const entry: SpacedEntry = { run, signal }
    if (signal) {
      const onAbort = (): void => {
        const idx = queue.indexOf(entry)
        if (idx >= 0)
          queue.splice(idx, 1)
        signal.removeEventListener('abort', onAbort)
        if (queue.length === 0 && timer !== null) {
          clearTimeout(timer)
          timer = null
        }
        onAbortReject(makeAbortError(signal))
        if (queue.length > 0 && timer === null)
          pump()
      }
      entry.onAbort = onAbort
      signal.addEventListener('abort', onAbort, { once: true })
    }
    queue.push(entry)
    pump()
  }
}

export class NominatimGeocoder implements GeocoderProvider {
  name: string = 'nominatim'
  autocomplete: boolean
  private baseUrl: string
  private userAgent: string
  private scheduleRequest: (run: () => void, onAbortReject: (err: Error) => void, signal?: AbortSignal) => void
  private limiter: RateLimiter
  private fetcher?: typeof fetch

  constructor(opts: NominatimOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? 'https://nominatim.openstreetmap.org').replace(/\/$/, '')
    this.userAgent = opts.userAgent ?? 'ts-maps'
    this.limiter = new RateLimiter(this.name, opts.rateLimit)
    this.fetcher = opts.fetch
    const own = this.baseUrl !== 'https://nominatim.openstreetmap.org'
    this.autocomplete = opts.autocomplete ?? own
    this.scheduleRequest = spaced(opts.interval ?? (own ? 0 : 1000))
  }

  private gate<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.scheduleRequest(
        () => {
          work().then(resolve, reject)
        },
        reject,
        signal,
      )
    })
  }

  private buildSearchUrl(query: string, opts?: GeocoderOptions): string {
    const params = new URLSearchParams()
    params.set('q', query)
    params.set('format', 'json')
    params.set('addressdetails', '1')
    params.set('limit', String(opts?.limit ?? 5))
    if (opts?.language)
      params.set('accept-language', opts.language)
    if (opts?.countries && opts.countries.length > 0)
      params.set('countrycodes', opts.countries.join(','))
    if (opts?.bbox) {
      const [w, s, e, n] = opts.bbox
      params.set('viewbox', `${w},${n},${e},${s}`)
      params.set('bounded', '1')
    }
    return `${this.baseUrl}/search?${params.toString()}`
  }

  private buildReverseUrl(center: LatLngLike, opts?: GeocoderOptions): string {
    const params = new URLSearchParams()
    params.set('lat', String(center.lat))
    params.set('lon', String(center.lng))
    params.set('format', 'json')
    params.set('addressdetails', '1')
    if (opts?.language)
      params.set('accept-language', opts.language)
    return `${this.baseUrl}/reverse?${params.toString()}`
  }

  private async fetch(url: string, signal?: AbortSignal): Promise<unknown> {
    const res = await this.limiter.fetch(url, {
      headers: { 'User-Agent': this.userAgent, 'Accept': 'application/json' },
      signal,
    }, this.fetcher ?? fetch)
    if (!res.ok)
      throw new Error(`Nominatim request failed: ${res.status} ${res.statusText}`)
    return res.json()
  }

  async search(query: string, opts?: GeocoderOptions): Promise<GeocodingResult[]> {
    if (!query)
      return []
    const url = this.buildSearchUrl(query, opts)
    return this.gate(async () => {
      const raw = (await this.fetch(url, opts?.signal)) as NominatimRaw[]
      return Array.isArray(raw) ? raw.map(parseRaw) : []
    }, opts?.signal)
  }

  async reverse(center: LatLngLike, opts?: GeocoderOptions): Promise<GeocodingResult[]> {
    const url = this.buildReverseUrl(center, opts)
    return this.gate(async () => {
      const raw = (await this.fetch(url, opts?.signal)) as NominatimRaw | { error?: string }
      if (!raw || (raw as { error?: string }).error)
        return []
      return [parseRaw(raw as NominatimRaw)]
    }, opts?.signal)
  }
}
