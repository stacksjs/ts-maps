/**
 * Search, reverse geocoding and directions over downloaded maps, as the same
 * provider interfaces the online services implement — so a geocoder control
 * or turn-by-turn works unchanged, and `withOfflineFallback` can put the
 * offline provider behind an online one.
 */

import type {
  DirectionsOptions,
  DirectionsProvider,
  GeocoderOptions,
  GeocoderProvider,
  GeocodingResult,
  LatLngLike,
  Route,
} from '../services/types'
import type { OfflinePlace } from './OfflineStore'

export interface OfflineData {
  places: () => Promise<OfflinePlace[]>
  /** The named road nearest a point, within `radius` metres. */
  nearestStreet?: (point: LatLngLike, radius: number) => Promise<OfflinePlace & { distance: number } | undefined>
  route: (waypoints: LatLngLike[], options?: DirectionsOptions) => Promise<Route[]>
}

const OFFLINE_DIACRITICS_RE = /[\u0300-\u036F]/g
const OFFLINE_NON_ALNUM_RE = /[^\p{L}\p{N}]+/gu

const OFFLINE_ASCII_FOLD = new Uint8Array(128)
for (let c = 48; c <= 57; c++) OFFLINE_ASCII_FOLD[c] = c
for (let c = 65; c <= 90; c++) OFFLINE_ASCII_FOLD[c] = c + 32
for (let c = 97; c <= 122; c++) OFFLINE_ASCII_FOLD[c] = c

let offlineAsciiBuf = typeof Buffer !== 'undefined' ? Buffer.allocUnsafe(256) : null
const offlineCodeScratch: number[] = []

function fold(s: string): string {
  const len = s.length
  if (len === 0)
    return ''
  let prevSpace = true
  let dirtyAt = -1
  for (let i = 0; i < len; i++) {
    const c = s.charCodeAt(i)
    if (c >= 0x80) {
      dirtyAt = -2
      break
    }
    if ((c >= 97 && c <= 122) || (c >= 48 && c <= 57)) {
      prevSpace = false
    }
    else if (c === 32 && !prevSpace) {
      prevSpace = true
    }
    else {
      dirtyAt = i
      break
    }
  }
  if (dirtyAt === -1)
    return prevSpace ? s.slice(0, len - 1) : s
  if (dirtyAt >= 0) {
    let isAscii = true
    let space = prevSpace
    if (offlineAsciiBuf !== null) {
      if (len > offlineAsciiBuf.length)
        offlineAsciiBuf = Buffer.allocUnsafe(Math.max(len, offlineAsciiBuf.length * 2))
      const buf = offlineAsciiBuf
      let pos = dirtyAt
      for (let j = 0; j < dirtyAt; j++)
        buf[j] = s.charCodeAt(j)
      for (let i = dirtyAt; i < len; i++) {
        const c = s.charCodeAt(i)
        if (c >= 0x80) {
          isAscii = false
          break
        }
        const mapped = OFFLINE_ASCII_FOLD[c]!
        if (mapped !== 0) {
          buf[pos++] = mapped
          space = false
        }
        else if (!space) {
          buf[pos++] = 32
          space = true
        }
      }
      if (isAscii) {
        if (space && pos > 0)
          pos--
        return pos === 0 ? '' : buf.toString('latin1', 0, pos)
      }
    }
    else {
      offlineCodeScratch.length = 0
      for (let j = 0; j < dirtyAt; j++)
        offlineCodeScratch.push(s.charCodeAt(j))
      for (let i = dirtyAt; i < len; i++) {
        const c = s.charCodeAt(i)
        if (c >= 0x80) {
          isAscii = false
          break
        }
        const mapped = OFFLINE_ASCII_FOLD[c]!
        if (mapped !== 0) {
          offlineCodeScratch.push(mapped)
          space = false
        }
        else if (!space) {
          offlineCodeScratch.push(32)
          space = true
        }
      }
      if (isAscii) {
        if (space && offlineCodeScratch.length > 0)
          offlineCodeScratch.pop()
        const out = offlineCodeScratch.length === 0 ? '' : String.fromCharCode(...offlineCodeScratch)
        offlineCodeScratch.length = 0
        return out
      }
      offlineCodeScratch.length = 0
    }
  }
  return s.normalize('NFKD').replace(OFFLINE_DIACRITICS_RE, '').toLowerCase().replace(OFFLINE_NON_ALNUM_RE, ' ').trim()
}

const PLACE_TYPES: Record<string, GeocodingResult['placeType']> = {
  country: 'country',
  state: 'region',
  province: 'region',
  city: 'place',
  town: 'place',
  village: 'place',
  hamlet: 'place',
  suburb: 'district',
  quarter: 'district',
  neighbourhood: 'district',
  street: 'address',
}

function distance(a: LatLngLike, b: LatLngLike): number {
  const kx = Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180)
  const dx = (a.lng - b.lng) * kx
  const dy = a.lat - b.lat
  return Math.sqrt(dx * dx + dy * dy) * 111_320
}

function toResult(place: OfflinePlace, relevance: number): GeocodingResult {
  return {
    text: place.name,
    center: { lat: place.lat, lng: place.lng },
    placeType: PLACE_TYPES[place.kind] ?? 'poi',
    properties: { kind: place.kind, offline: true },
    relevance,
  }
}

function scoreFolded(n: string, q: string, terms: readonly string[]): number {
  if (!q)
    return 0
  if (n === q)
    return 1
  if (n.startsWith(q))
    return 0.9 - Math.min(0.2, (n.length - q.length) / 100)
  const words = n.split(' ')
  let score = 0
  for (let ti = 0; ti < terms.length; ti++) {
    const term = terms[ti]!
    let at = -1
    for (let wi = 0; wi < words.length; wi++) {
      if (words[wi]!.startsWith(term)) {
        at = wi
        break
      }
    }
    if (at < 0)
      return n.includes(q) ? 0.3 : 0
    score += at === 0 ? 0.75 : 0.6
  }
  return score / terms.length
}

/**
 * How well `name` answers `query`: 1 for the whole name, less for a prefix,
 * less again for a later word, nothing if a word of the query is missing.
 */
export function matchScore(name: string, query: string): number {
  const q = fold(query)
  if (!q)
    return 0
  const n = fold(name)
  if (n === q)
    return 1
  if (n.startsWith(q))
    return 0.9 - Math.min(0.2, (n.length - q.length) / 100)
  const terms = q.split(' ')
  return scoreFolded(n, q, terms)
}

/** Geocoding over the places named in downloaded maps. */
export class OfflineGeocoder implements GeocoderProvider {
  name: string = 'offline'
  data: OfflineData

  constructor(data: OfflineData) {
    this.data = data
  }

  async search(query: string, opts: GeocoderOptions = {}): Promise<GeocodingResult[]> {
    const q = fold(query)
    if (!q)
      return []
    const terms = q.split(' ')
    const places = await this.data.places()
    const limit = opts.limit ?? 5
    const bbox = opts.bbox
    const proximity = opts.proximity
    const scored: Array<{ place: OfflinePlace, score: number }> = []
    for (let i = 0; i < places.length; i++) {
      const place = places[i]!
      if (bbox) {
        if (place.lng < bbox[0] || place.lng > bbox[2] || place.lat < bbox[1] || place.lat > bbox[3])
          continue
      }
      const match = scoreFolded(fold(place.name), q, terms)
      if (match <= 0)
        continue
      // Prominent places first, then the nearer of two equal matches.
      let score = match * 10 - place.rank * 0.25
      if (proximity)
        score -= Math.log10(1 + distance(proximity, place) / 1000)
      scored.push({ place, score })
    }
    scored.sort((a, b) => b.score - a.score)
    const top = scored[0]?.score ?? 1
    return scored.slice(0, limit).map(({ place, score }) => toResult(place, Math.max(0, Math.min(1, score / Math.max(top, 1e-6)))))
  }

  async reverse(center: LatLngLike, opts: GeocoderOptions = {}): Promise<GeocodingResult[]> {
    const places = await this.data.places()
    const limit = opts.limit ?? 1
    // What is here, then the street you are on, then the place you are in.
    const near = places
      .filter(place => place.kind !== 'street')
      .map(place => ({ place, d: distance(center, place) }))
      .filter(({ place, d }) => d < (PLACE_TYPES[place.kind] ? 5000 : 30))
    const street = await this.data.nearestStreet?.(center, 60)
    if (street)
      near.push({ place: street, d: street.distance })
    // A place's own spot counts for more than the area it names.
    const weight = (p: OfflinePlace, d: number): number => PLACE_TYPES[p.kind] && p.kind !== 'street' ? d + 100 : d
    near.sort((a, b) => weight(a.place, a.d) - weight(b.place, b.d))
    return near.slice(0, limit).map(({ place, d }) => toResult(place, 1 / (1 + d / 100)))
  }
}

/** Directions over the roads in downloaded maps. */
export class OfflineDirections implements DirectionsProvider {
  name: string = 'offline'
  data: OfflineData

  constructor(data: OfflineData) {
    this.data = data
  }

  getDirections(waypoints: LatLngLike[], opts?: DirectionsOptions): Promise<Route[]> {
    return this.data.route(waypoints, opts)
  }
}

function isAbort(err: unknown): boolean {
  return (err as { name?: string })?.name === 'AbortError'
}

function offlineNow(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

/**
 * An online provider that falls back to an offline one: straight away when
 * the browser knows it has no connection, and whenever the online request
 * fails for any reason but being cancelled. An offline search that finds
 * nothing does not hide an online error — the error is rethrown.
 */
export function withOfflineFallback<T extends GeocoderProvider | DirectionsProvider>(online: T, offline: T): T {
  const wrap = <A extends unknown[], R>(primary: (...args: A) => Promise<R>, backup: (...args: A) => Promise<R>, empty: (r: R) => boolean) =>
    async (...args: A): Promise<R> => {
      if (offlineNow())
        return backup(...args)
      try {
        return await primary(...args)
      }
      catch (err) {
        if (isAbort(err))
          throw err
        const result = await backup(...args).catch(() => undefined)
        if (result === undefined || empty(result))
          throw err
        return result
      }
    }

  const isEmpty = (r: unknown[]): boolean => r.length === 0
  if ('getDirections' in online) {
    const on = online as DirectionsProvider
    const off = offline as DirectionsProvider
    return {
      name: `${on.name}+offline`,
      getDirections: wrap(on.getDirections.bind(on), off.getDirections.bind(off), isEmpty),
    } as DirectionsProvider as T
  }
  const on = online as GeocoderProvider
  const off = offline as GeocoderProvider
  return {
    name: `${on.name}+offline`,
    search: wrap(on.search.bind(on), off.search.bind(off), isEmpty),
    reverse: wrap(on.reverse.bind(on), off.reverse.bind(off), isEmpty),
  } as GeocoderProvider as T
}
