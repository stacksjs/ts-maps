/**
 * Search as Apple Maps does it: one box for places, addresses and kinds of
 * place, answering from three places at once.
 *
 * - **The map itself.** The vector tiles on screen already carry the name,
 *   kind and position of every café, park, street and neighbourhood in view,
 *   so those answers are instant and need no network.
 * - **Downloaded offline maps**, for the same with no connection.
 * - **An online geocoder**, for everything else: addresses, and places far
 *   from the view. Photon by default, which is built for search-as-you-type;
 *   Nominatim's usage policy forbids autocomplete.
 *
 * Results are merged — the same café from the map and from Photon is one
 * result, with Photon's address — and ranked by how well the name matches,
 * how prominent the place is, and how near.
 *
 * A provider with `suggest`/`retrieve` is asked for light suggestions as the
 * query is typed, under one session token, and only the suggestion chosen is
 * retrieved in full (`retrieve`). A full search, for a results list with
 * pins, still asks `search`.
 */

import type { OfflineMaps } from '../offline/OfflineMaps'
import type { TileSchema } from '../offline/schema'
import type { SearchCategory } from './categories'
import type { GeocoderProvider, GeocodingResult, GeocodingSuggestion, LatLngLike } from '../services/types'
import { activeOfflineMaps, offlineMapsNow } from '../offline/OfflineMaps'
import { unitToLat, unitToLng } from '../offline/plan'
import { detectSchema } from '../offline/schema'
import { matchScore } from '../offline/search'
import { PhotonGeocoder } from '../services/providers/Photon'
import { GeocoderSession, hasSuggest } from '../services/session'
import { iconForKind, kindLabel } from './categories'

export interface SearchPlace {
  /** Stable for the same place from the same source. */
  id: string
  name: string
  center: LatLngLike
  /** OpenMapTiles `subclass` or `class` — `cafe`, `restaurant`, `city`, `street` — or the provider's own. */
  kind: string
  /** The badge it wears: a `POI_CATEGORIES` name. */
  icon: string
  /** Street address, or the town it is in, where known. */
  address?: string
  bbox?: [number, number, number, number]
  /** Metres from where the search was made from. */
  distance?: number
  source: 'map' | 'offline' | 'online'
  /** Lower is more prominent. */
  rank: number
  properties?: Record<string, unknown>
  /**
   * An online suggestion not yet retrieved: pass the place to
   * `SearchEngine.retrieve` for its full result.
   */
  suggestionId?: string
  /** The suggestion said nothing of where it is; `center` is a stand-in until it is retrieved. */
  centerUnknown?: boolean
}

export interface SearchQueryOptions {
  /** Where "near" is: the device, or the middle of the map. */
  near?: LatLngLike
  /** The area in view, `[west, south, east, north]`. */
  bounds?: [number, number, number, number]
  limit?: number
  signal?: AbortSignal
  /** Ask the online provider too. Default true. */
  online?: boolean
}

/**
 * Places search can find that are not in the tiles: the shops and gates of
 * an indoor map, a page's own points. Asked on every query; return those
 * whose names might match, and search scores them like the map's own.
 */
export interface LocalPlaceSource {
  places: (query: string) => Array<Omit<SearchPlace, 'source' | 'distance'>>
}

export interface SearchEngineOptions {
  /** The map whose tiles are searched. */
  map?: any
  /** Online geocoder. Default Photon; `null` for none. */
  provider?: GeocoderProvider | null
  /** Downloaded maps to search. Default: the page's, when it has any. */
  offline?: OfflineMaps | null
  language?: string
  /**
   * The schema of the map's vector tiles. Default: found from each source's
   * layer names — OpenMapTiles, Protomaps, Shortbread or Mapbox Streets.
   */
  schema?: TileSchema
  /**
   * Milliseconds without a suggestion after which a suggest/retrieve
   * provider's session token is renewed. Default 120000.
   */
  sessionTimeout?: number
}

/** What a named feature is to search, whichever layer of whichever schema it came from. */
type Role = 'poi' | 'place' | 'street' | 'water' | 'park' | 'airport' | 'peak'

/** The schema's layers for each role, POIs first. */
function roleLayers(schema: TileSchema): Array<[Role, string[]]> {
  return [['poi', schema.pois], ['place', schema.places], ['street', schema.streetNames], ['water', schema.waters], ['park', schema.parks], ['airport', schema.airports], ['peak', schema.peaks]]
}

/** The layer names in a source's loaded tiles, to tell its schema by. */
function loadedLayerNames(host: any): string[] {
  for (const entry of host._decodedTiles?.values?.() ?? []) {
    if (entry?.tile?.layers)
      return Object.keys(entry.tile.layers)
  }
  return []
}

const PLACE_RANK: Record<string, number> = {
  country: 1,
  state: 2,
  city: 3,
  town: 5,
  village: 7,
  suburb: 7,
  quarter: 8,
  neighbourhood: 8,
  hamlet: 9,
}

const M = 111_320

export function distanceMeters(a: LatLngLike, b: LatLngLike): number {
  const kx = Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180)
  return Math.hypot((a.lng - b.lng) * kx, a.lat - b.lat) * M
}

const SEARCH_DIACRITICS_RE = /[\u0300-\u036F]/g

function fold(s: string): string {
  const len = s.length
  if (len === 0)
    return ''
  let isAscii = true
  let clean = true
  for (let i = 0; i < len; i++) {
    const c = s.charCodeAt(i)
    if (c >= 0x80) {
      isAscii = false
      break
    }
    if ((c >= 65 && c <= 90) || (i === 0 && c <= 32) || (i === len - 1 && c <= 32))
      clean = false
  }
  if (isAscii)
    return clean ? s : s.trim().toLowerCase()
  return s.normalize('NFKD').replace(SEARCH_DIACRITICS_RE, '').toLowerCase().trim()
}

function inBounds(p: LatLngLike, b: [number, number, number, number] | undefined): boolean {
  return !b || (p.lng >= b[0] && p.lng <= b[2] && p.lat >= b[1] && p.lat <= b[3])
}

interface MapFeature {
  name: string
  kind: string
  cls: string
  layer: Role
  rank: number
  /** Only decoded for features that are wanted. */
  center: () => LatLngLike | undefined
  lines: () => LatLngLike[][]
}

/**
 * Every named feature in the vector tiles the map has loaded, with its
 * position worked out only when asked for.
 */
function* mapFeatures(map: any, given?: TileSchema): Generator<MapFeature> {
  for (const host of map?._style?.sourceLayers?.values?.() ?? []) {
    if (typeof host.querySourceFeatures !== 'function' || typeof host._subTile !== 'function')
      continue
    const schema = given ?? detectSchema(loadedLayerNames(host))
    for (const [role, sourceLayers] of roleLayers(schema)) {
      for (const { feature, tile } of sourceLayers.flatMap(sourceLayer => host.querySourceFeatures({ sourceLayer }))) {
        const props = feature.properties ?? {}
        const name = props['name:latin'] ?? props.name ?? (role === 'street' ? props.ref : undefined)
        if (typeof name !== 'string' || !name.trim())
          continue
        // A road layer doubling as the street names: only roads are streets.
        if (role === 'street' && schema.namedRoads && schema.roadKind(props) === undefined)
          continue
        const kind = role === 'street'
          ? 'street'
          : role === 'place'
            ? schema.placeKind(props)
            : role === 'poi'
              ? schema.poiKind(props)
              : role === 'water' ? schema.waterKind(props) : role
        const cls = String(props.class ?? kind)
        const rank = (role === 'place' ? schema.placeRank(props) : role === 'poi' ? schema.poiRank(props) : undefined) ?? 10
        let geometry: LatLngLike[][] | undefined
        const lines = (): LatLngLike[][] => {
          if (geometry)
            return geometry
          const sub = host._subTile(tile)
          const z = host._getZoomForUrl(sub.z)
          const n = 2 ** z
          geometry = (feature.loadGeometry() as Array<Array<{ x: number, y: number }>>).map(ring => ring.map(p => ({
            lat: unitToLat((sub.y + p.y / feature.extent) / n),
            lng: unitToLng((sub.x + p.x / feature.extent) / n),
          })))
          return geometry
        }
        const center = (): LatLngLike | undefined => {
          const ring = lines()[0]
          if (!ring?.length)
            return undefined
          if (feature.type === 3) {
            let lat = 0
            let lng = 0
            for (const p of ring) {
              lat += p.lat
              lng += p.lng
            }
            return { lat: lat / ring.length, lng: lng / ring.length }
          }
          return ring[Math.floor(ring.length / 2)]
        }
        yield { name: name.trim(), kind, cls, layer: role, rank, center, lines }
      }
    }
  }
}

function prominence(kind: string, rank: number, layer: Role): number {
  if (layer === 'place')
    return PLACE_RANK[kind] ?? 9
  if (layer === 'poi')
    return 11 + Math.min(rank, 60) / 12
  if (layer === 'street')
    return 12
  return 10
}

/**
 * Street names on the map, to give a place from the tiles — which carry no
 * address — the street it is on.
 */
export class StreetIndex {
  _cells: Map<string, Array<{ name: string, a: LatLngLike, b: LatLngLike }>> = new Map()

  constructor(map: any, bounds?: [number, number, number, number], schema?: TileSchema) {
    for (const feature of mapFeatures(map, schema)) {
      if (feature.layer !== 'street')
        continue
      for (const line of feature.lines()) {
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1]!
          const b = line[i]!
          if (bounds && !inBounds(a, bounds) && !inBounds(b, bounds))
            continue
          // Every cell the segment's box touches: a long straight street is
          // one long segment.
          const segment = { name: feature.name, a, b }
          for (let cx = Math.floor(Math.min(a.lat, b.lat) * 500); cx <= Math.floor(Math.max(a.lat, b.lat) * 500); cx++) {
            for (let cy = Math.floor(Math.min(a.lng, b.lng) * 500); cy <= Math.floor(Math.max(a.lng, b.lng) * 500); cy++) {
              const key = `${cx},${cy}`
              const list = this._cells.get(key)
              if (list)
                list.push(segment)
              else
                this._cells.set(key, [segment])
            }
          }
        }
      }
    }
  }

  /** The named street within `radius` metres, nearest first. */
  nearest(p: LatLngLike, radius: number = 60): string | undefined {
    const cx = Math.floor(p.lat * 500)
    const cy = Math.floor(p.lng * 500)
    const kx = Math.cos((p.lat * Math.PI) / 180)
    let best: string | undefined
    let bestD = radius
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const { name, a, b } of this._cells.get(`${cx + dx},${cy + dy}`) ?? []) {
          const ax = (a.lng - p.lng) * kx * M
          const ay = (a.lat - p.lat) * M
          const vx = (b.lng - a.lng) * kx * M
          const vy = (b.lat - a.lat) * M
          const len = vx * vx + vy * vy
          const t = len ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / len)) : 0
          const d = Math.hypot(ax + vx * t, ay + vy * t)
          if (d < bestD) {
            bestD = d
            best = name
          }
        }
      }
    }
    return best
  }
}

/** A provider's result as a place: name split from address, and a kind to wear an icon for. */
export function placeFromResult(result: GeocodingResult, index: number): SearchPlace {
  const props = (result.properties ?? {}) as Record<string, any>
  const [first, ...rest] = result.text.split(',').map(s => s.trim())
  const name = (typeof props.name === 'string' && props.name) || first || result.text
  const street = props.street ? [props.housenumber, props.street].filter(Boolean).join(' ') : undefined
  const address = street
    ? [street, props.city].filter(Boolean).join(', ')
    : rest.filter(part => part !== name).slice(0, 2).join(', ')
      || [props.city, props.state].filter(v => typeof v === 'string' && v !== name).join(', ')
      || undefined
  const kind = typeof props.osm_value === 'string'
    ? props.osm_value
    : typeof props.type === 'string' ? props.type : (result.placeType ?? 'place')
  return {
    id: `online:${props.osm_type ?? ''}${props.osm_id ?? `${result.center.lat.toFixed(5)},${result.center.lng.toFixed(5)}:${index}`}`,
    name,
    center: result.center,
    kind: kind === 'house' ? 'address' : kind,
    icon: iconForKind(kind, props.osm_key),
    address,
    bbox: result.bbox,
    source: 'online',
    rank: result.placeType === 'country' ? 1 : result.placeType === 'region' ? 2 : result.placeType === 'place' ? 4 : 11,
    properties: props,
  }
}

/**
 * A suggestion as a place. Its id is the suggestion's, so the same
 * suggestion is the same row as the list refreshes; it is retrieved in full
 * when chosen.
 */
export function placeFromSuggestion(suggestion: GeocodingSuggestion, near?: LatLngLike): SearchPlace {
  const props = (suggestion.properties ?? {}) as Record<string, any>
  const kind = typeof props.osm_value === 'string'
    ? props.osm_value
    : typeof props.type === 'string' ? props.type : (suggestion.placeType ?? 'place')
  const place: SearchPlace = {
    id: `suggestion:${suggestion.id}`,
    name: suggestion.text,
    center: suggestion.center ?? near ?? { lat: 0, lng: 0 },
    kind: kind === 'house' ? 'address' : kind,
    icon: iconForKind(kind, props.osm_key),
    address: suggestion.secondaryText,
    source: 'online',
    rank: suggestion.placeType === 'country' ? 1 : suggestion.placeType === 'region' ? 2 : suggestion.placeType === 'place' ? 4 : 11,
    properties: props,
    suggestionId: suggestion.id,
  }
  if (!suggestion.center)
    place.centerUnknown = true
  return place
}

export class SearchEngine {
  map?: any
  provider: GeocoderProvider | null
  offline?: OfflineMaps | null
  language?: string
  schema?: TileSchema
  /** Places from elsewhere, searched with the map's. See `addSource`. */
  sources: LocalPlaceSource[] = []
  /** The typing session a suggest/retrieve provider is asked under. */
  session: GeocoderSession

  constructor(options: SearchEngineOptions = {}) {
    this.map = options.map
    this.provider = options.provider === undefined ? new PhotonGeocoder() : options.provider
    this.offline = options.offline
    this.language = options.language
    this.schema = options.schema
    this.session = new GeocoderSession({ idleTimeout: options.sessionTimeout })
  }

  /**
   * The full place for a suggestion, from the provider's `retrieve`, which
   * ends the session. Any other place is returned as it is. Null when the
   * provider no longer knows the suggestion.
   */
  async retrieve(place: SearchPlace, options: { signal?: AbortSignal } = {}): Promise<SearchPlace | null> {
    const provider = this.provider
    if (!place.suggestionId || !hasSuggest(provider))
      return place
    const sessionToken = this.session.token()
    this.session.end()
    const result = await provider.retrieve(place.suggestionId, { sessionToken, signal: options.signal, language: this.language })
    if (!result)
      return null
    const near = this._near({})
    const full = placeFromResult(result, 0)
    return { ...full, distance: near ? distanceMeters(near, full.center) : undefined }
  }

  /** End the typing session, as clearing the box does: the next suggestion starts a new one. */
  endSession(): void {
    this.session.end()
  }

  /** Where "near" is when the caller does not say: the middle of the map. */
  _near(options: SearchQueryOptions): LatLngLike | undefined {
    if (options.near)
      return options.near
    const c = this.map?.getCenter?.()
    return c ? { lat: c.lat, lng: c.lng } : undefined
  }

  async _offline(): Promise<OfflineMaps | undefined> {
    if (this.offline === null)
      return undefined
    const maps = this.offline ?? await activeOfflineMaps()
    if (!maps)
      return undefined
    await maps.ready()
    return maps.hasRegions ? maps : undefined
  }

  _online(options: SearchQueryOptions): boolean {
    if (!this.provider || options.online === false)
      return false
    if (typeof navigator !== 'undefined' && navigator.onLine === false)
      return false
    // "Only Use Offline Maps" keeps search off the network too.
    const shared = offlineMapsNow()
    const maps = this.offline ?? (typeof shared === 'object' ? shared : undefined)
    return !maps?.onlyOffline
  }

  /** Search these places too. Returns the way to stop. */
  addSource(source: LocalPlaceSource): () => void {
    this.sources.push(source)
    return () => {
      this.sources = this.sources.filter(s => s !== source)
    }
  }

  /** Places on the map and in downloaded maps whose names match: instant, no network. */
  async local(query: string, options: SearchQueryOptions = {}): Promise<SearchPlace[]> {
    const near = this._near(options)
    const out: SearchPlace[] = []
    const q = fold(query)
    if (!q)
      return out
    for (const f of mapFeatures(this.map, this.schema)) {
      const match = matchScore(f.name, query)
      if (match <= 0)
        continue
      const center = f.center()
      if (!center)
        continue
      out.push(this._score({
        id: `map:${f.layer}:${fold(f.name)}:${center.lat.toFixed(4)},${center.lng.toFixed(4)}`,
        name: f.name,
        center,
        kind: f.kind,
        icon: f.layer === 'place' || f.layer === 'street' ? 'place' : iconForKind(f.kind, f.cls),
        source: 'map',
        rank: prominence(f.kind, f.rank, f.layer),
      }, match, near))
    }
    for (const source of this.sources) {
      for (const place of source.places(query)) {
        const match = matchScore(place.name, query)
        if (match > 0)
          out.push(this._score({ ...place, source: 'map' }, match, near))
      }
    }
    const maps = await this._offline()
    for (const p of (await maps?.places()) ?? []) {
      const match = matchScore(p.name, query)
      if (match <= 0)
        continue
      out.push(this._score({
        id: `offline:${fold(p.name)}:${p.lat.toFixed(4)},${p.lng.toFixed(4)}`,
        name: p.name,
        center: { lat: p.lat, lng: p.lng },
        kind: p.kind,
        icon: PLACE_RANK[p.kind] || p.kind === 'street' ? 'place' : iconForKind(p.kind),
        source: 'offline',
        rank: p.rank,
      }, match, near))
    }
    return out
  }

  /** How well a place answers the query here: the name, its prominence, and how near. */
  _score(place: SearchPlace, match: number, near: LatLngLike | undefined): SearchPlace & { score: number } {
    const distance = near && !place.centerUnknown ? distanceMeters(near, place.center) : undefined
    let score = match * 10 - place.rank * 0.3
    if (distance !== undefined)
      score -= Math.log10(1 + distance / 400) * 1.6
    return { ...place, distance, score }
  }

  /**
   * Suggestions as the query is typed: what is on the map straight away, and
   * the online geocoder's answers merged in when they arrive. `onLocal`, if
   * given, hears the instant answers before the network's.
   */
  suggest(query: string, options: SearchQueryOptions & { onLocal?: (places: SearchPlace[]) => void } = {}): Promise<SearchPlace[]> {
    return this._query(query, options, true)
  }

  async _query(query: string, options: SearchQueryOptions & { onLocal?: (places: SearchPlace[]) => void }, typeahead: boolean): Promise<SearchPlace[]> {
    const limit = options.limit ?? 8
    const local = await this.local(query, options)
    const ranked = merge(local).slice(0, limit)
    options.onLocal?.(ranked)
    if (!this._online(options) || query.trim().length < 2)
      return ranked
    const near = this._near(options)
    let online: SearchPlace[] = []
    const provider = this.provider!
    try {
      if (typeahead && hasSuggest(provider)) {
        const suggestions = await provider.suggest(query, { limit: Math.max(5, limit), proximity: near, signal: options.signal, language: this.language, sessionToken: this.session.token() })
        online = suggestions.map((s) => {
          const place = placeFromSuggestion(s, near)
          return this._score(place, Math.max(matchScore(place.name, query), 0.5), near)
        })
        return merge([...local, ...online]).slice(0, limit)
      }
      const results = await provider.search(query, { limit: Math.max(5, limit), proximity: near, signal: options.signal, language: this.language })
      online = results.map((r, i) => {
        const place = placeFromResult(r, i)
        // The provider found it for a reason, even where the name alone
        // does not say why — an address, a postcode.
        return this._score(place, Math.max(matchScore(place.name, query), 0.5), near)
      })
    }
    catch (err) {
      if ((err as Error)?.name === 'AbortError')
        throw err
      // Offline, or the service is down: what the map knows still stands.
    }
    return merge([...local, ...online]).slice(0, limit)
  }

  /**
   * Everything matching a query, for a results list with pins. Asks the
   * provider's full `search` even where it has `suggest`, since pins need
   * places that say where they are.
   */
  search(query: string, options: SearchQueryOptions = {}): Promise<SearchPlace[]> {
    return this._query(query, { ...options, limit: options.limit ?? 25 }, false)
  }

  /**
   * Places of a kind in an area — "Coffee" near here — read from the map's
   * tiles and downloaded maps, and from the online geocoder when those have
   * little to offer (zoomed out, where tiles carry only the best-known places).
   */
  async nearby(category: SearchCategory, options: SearchQueryOptions = {}): Promise<SearchPlace[]> {
    const near = this._near(options)
    const bounds = options.bounds ?? this._viewBounds()
    const limit = options.limit ?? 25
    const kinds = new Set(category.kinds)
    const out: SearchPlace[] = []
    for (const f of mapFeatures(this.map, this.schema)) {
      if (f.layer !== 'poi' || !(kinds.has(f.kind) || kinds.has(f.cls)))
        continue
      const center = f.center()
      if (!center || !inBounds(center, bounds))
        continue
      out.push(this._score({
        id: `map:${f.layer}:${fold(f.name)}:${center.lat.toFixed(4)},${center.lng.toFixed(4)}`,
        name: f.name,
        center,
        kind: f.kind,
        icon: iconForKind(f.kind, f.cls),
        source: 'map',
        rank: prominence(f.kind, f.rank, f.layer),
      }, 1, near))
    }
    const maps = await this._offline()
    for (const p of (await maps?.places()) ?? []) {
      if (!kinds.has(p.kind) || !inBounds({ lat: p.lat, lng: p.lng }, bounds))
        continue
      out.push(this._score({
        id: `offline:${fold(p.name)}:${p.lat.toFixed(4)},${p.lng.toFixed(4)}`,
        name: p.name,
        center: { lat: p.lat, lng: p.lng },
        kind: p.kind,
        icon: category.icon,
        source: 'offline',
        rank: p.rank,
      }, 1, near))
    }
    if (out.length < 3 && this._online(options)) {
      try {
        const results = await this.provider!.search(category.label, { limit, proximity: near, bbox: bounds, signal: options.signal, language: this.language })
        results.forEach((r, i) => {
          const place = placeFromResult(r, i)
          if (inBounds(place.center, bounds))
            out.push(this._score({ ...place, icon: category.icon }, 1, near))
        })
      }
      catch (err) {
        if ((err as Error)?.name === 'AbortError')
          throw err
      }
    }
    // Nearest first, as Apple lists them.
    return merge(out).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)).slice(0, limit)
  }

  _viewBounds(): [number, number, number, number] | undefined {
    const b = this.map?.getBounds?.()
    return b ? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] : undefined
  }

  _streets?: { key: string, index: StreetIndex }

  /** Give places from the tiles, which carry no address, the street they are on. */
  addStreets(places: SearchPlace[]): SearchPlace[] {
    const needs = places.filter(p => !p.address && p.source !== 'online' && p.kind !== 'street' && !PLACE_RANK[p.kind])
    if (!needs.length || !this.map)
      return places
    // Built once per view: typing a query asks many times over the same map.
    const c = this.map.getCenter?.()
    const key = `${c?.lat.toFixed(3)},${c?.lng.toFixed(3)},${this.map.getZoom?.()?.toFixed(1)}`
    if (this._streets?.key !== key)
      this._streets = { key, index: new StreetIndex(this.map, undefined, this.schema) }
    const index = this._streets.index
    for (const place of needs) {
      const street = index.nearest(place.center)
      if (street)
        place.address = street
    }
    return places
  }
}

/**
 * One result per place: the same name within a couple of hundred metres is
 * the same place, and a street the tiles cut into pieces is one street. The
 * best-scored copy stands, with an address from whichever copy had one.
 */
export function merge<T extends SearchPlace & { score?: number }>(places: T[]): T[] {
  const sorted = [...places].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
  const kept: T[] = []
  for (const place of sorted) {
    const name = fold(place.name)
    const reach = place.kind === 'street' || PLACE_RANK[place.kind] ? 2000 : 200
    // A suggestion that has not said where it is cannot be told to be the same as anything.
    const same = place.centerUnknown ? undefined : kept.find(k => !k.centerUnknown && fold(k.name) === name && distanceMeters(k.center, place.center) < reach)
    if (same) {
      same.address ??= place.address
      same.bbox ??= place.bbox
      continue
    }
    kept.push({ ...place })
  }
  return kept
}

/** The second line of a result: "Café · 0.3 mi · Market Street". */
export function describePlace(place: SearchPlace, formatDistance?: (meters: number) => string, locale?: string): string {
  return [
    kindLabel(place.kind, locale),
    place.distance !== undefined && formatDistance ? formatDistance(place.distance) : undefined,
    place.address,
  ].filter(Boolean).join(' · ')
}

export interface SearchHistoryEntry {
  query?: string
  place?: SearchPlace
  time: number
}

/**
 * Recent searches and places, kept in the browser as Apple keeps Recents.
 * Storage that is missing or refuses is not an error: the list just starts
 * empty each time.
 */
export class SearchHistory {
  key: string
  max: number
  _memory: SearchHistoryEntry[] = []

  constructor(key: string = 'ts-maps-search-recents', max: number = 8) {
    this.key = key
    this.max = max
  }

  list(): SearchHistoryEntry[] {
    try {
      const raw = globalThis.localStorage?.getItem(this.key)
      if (raw)
        return JSON.parse(raw) as SearchHistoryEntry[]
    }
    catch {}
    return [...this._memory]
  }

  add(entry: { query?: string, place?: SearchPlace }): void {
    const same = (e: SearchHistoryEntry): boolean => entry.place
      ? !!e.place && e.place.name === entry.place.name && distanceMeters(e.place.center, entry.place.center) < 200
      : !!e.query && fold(e.query) === fold(entry.query ?? '')
    const place = entry.place ? { ...entry.place, distance: undefined } : undefined
    const next = [{ query: entry.query, place, time: Date.now() }, ...this.list().filter(e => !same(e))].slice(0, this.max)
    this._memory = next
    try {
      globalThis.localStorage?.setItem(this.key, JSON.stringify(next))
    }
    catch {}
  }

  clear(): void {
    this._memory = []
    try {
      globalThis.localStorage?.removeItem(this.key)
    }
    catch {}
  }
}
