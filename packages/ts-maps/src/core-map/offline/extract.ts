/**
 * What search and routing need from a downloaded map, read out of its vector
 * tiles: the names of places, and the road network.
 *
 * The schema is found from the tile's layer names — OpenMapTiles, Protomaps,
 * Shortbread or Mapbox Streets — or passed in. See `schema.ts`.
 */

import type { OfflineIndex, OfflinePlace, OfflineRoad } from './OfflineStore'
import type { TileSchema } from './schema'
import { VectorTile } from '../mvt/VectorTile'
import { Pbf } from '../proto/Pbf'
import { unitToLat, unitToLng } from './plan'
import { detectSchema, renamedOpenMapTiles } from './schema'

export interface ExtractLayers {
  place: string
  poi: string
  waterName: string
  transportation: string
  transportationName: string
  park: string
  mountainPeak: string
  aerodrome: string
}


/** How prominent each kind of place is, when the tile does not say. */
const PLACE_RANK: Record<string, number> = {
  continent: 0,
  country: 1,
  state: 2,
  province: 2,
  city: 3,
  town: 4,
  village: 6,
  suburb: 6,
  quarter: 7,
  neighbourhood: 8,
  hamlet: 8,
  island: 5,
  islet: 8,
  locality: 9,
  isolated_dwelling: 10,
}

interface PtLike { x: number, y: number }

function nameOf(props: Record<string, unknown>): string | undefined {
  const name = props['name:latin'] ?? props.name ?? props['name:en'] ?? props.name_en
  if (typeof name !== 'string' || name.length === 0)
    return undefined
  const trimmed = name.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

/** Clip a polyline to the tile's own square, dropping the buffer beyond it. */
function clipLine(line: PtLike[], extent: number): PtLike[][] {
  const len = line.length
  if (len < 2)
    return []
  // Fast accept: whole polyline already inside [0, extent]^2.
  let allInside = true
  for (let i = 0; i < len; i++) {
    const p = line[i]!
    if (p.x < 0 || p.x > extent || p.y < 0 || p.y > extent) {
      allInside = false
      break
    }
  }
  if (allInside)
    return [line]

  const out: PtLike[][] = []
  let current: PtLike[] = []

  for (let i = 0; i < len - 1; i++) {
    const a = line[i]!
    const b = line[i + 1]!
    const dx = b.x - a.x
    const dy = b.y - a.y
    let t0 = 0
    let t1 = 1

    // Unrolled Liang–Barsky against [0, extent]^2 (zero tuple allocations).
    if (dx === 0) {
      if (a.x < 0 || a.x > extent) {
        if (current.length > 1) out.push(current)
        current = []
        continue
      }
    }
    else {
      const invDx = 1 / dx
      let r1 = -a.x * invDx
      let r2 = (extent - a.x) * invDx
      if (r1 > r2) {
        const tmp = r1
        r1 = r2
        r2 = tmp
      }
      if (r1 > t0) t0 = r1
      if (r2 < t1) t1 = r2
      if (t0 > t1) {
        if (current.length > 1) out.push(current)
        current = []
        continue
      }
    }

    if (dy === 0) {
      if (a.y < 0 || a.y > extent) {
        if (current.length > 1) out.push(current)
        current = []
        continue
      }
    }
    else {
      const invDy = 1 / dy
      let r1 = -a.y * invDy
      let r2 = (extent - a.y) * invDy
      if (r1 > r2) {
        const tmp = r1
        r1 = r2
        r2 = tmp
      }
      if (r1 > t0) t0 = r1
      if (r2 < t1) t1 = r2
      if (t0 > t1) {
        if (current.length > 1) out.push(current)
        current = []
        continue
      }
    }

    const start: PtLike = t0 > 0 ? { x: a.x + dx * t0, y: a.y + dy * t0 } : a
    const end: PtLike = t1 < 1 ? { x: a.x + dx * t1, y: a.y + dy * t1 } : b
    if (!current.length)
      current.push(start)
    current.push(end)
    if (t1 < 1 || b.x < 0 || b.x > extent || b.y < 0 || b.y > extent) {
      if (current.length > 1) out.push(current)
      current = []
    }
  }
  if (current.length > 1)
    out.push(current)
  return out
}

/**
 * Read one tile. `x`, `y`, `z` are the tile's own coordinates, which place its
 * features on the globe.
 */
export function extractTile(bytes: Uint8Array, x: number, y: number, z: number, schemaOrLayers?: TileSchema | Partial<ExtractLayers>): OfflineIndex {
  const places: OfflinePlace[] = []
  const roads: OfflineRoad[] = []
  if (!bytes.length)
    return { places, roads }

  let tile: VectorTile
  try {
    tile = new VectorTile(new Pbf(bytes))
  }
  catch {
    return { places, roads }
  }
  // Layer names alone are OpenMapTiles renamed, which is how the styles'
  // `sourceLayers` describe a source.
  const schema: TileSchema = !schemaOrLayers
    ? detectSchema(Object.keys(tile.layers))
    : 'roads' in schemaOrLayers && Array.isArray(schemaOrLayers.roads)
      ? schemaOrLayers as TileSchema
      : renamedOpenMapTiles(schemaOrLayers as Partial<ExtractLayers>)
  const invN = 1 / (2 ** z)

  /** A point for a feature: itself, the middle of a line, or a polygon's centroid. */
  const anchor = (geometry: PtLike[][], type: number, extent: number): PtLike | undefined => {
    const ring = geometry[0]
    if (!ring?.length)
      return undefined
    let px: number
    let py: number
    if (type === 1) {
      px = ring[0]!.x
      py = ring[0]!.y
    }
    else if (type === 2) {
      let total = 0
      for (let i = 1; i < ring.length; i++) {
        const dx = ring[i]!.x - ring[i - 1]!.x
        const dy = ring[i]!.y - ring[i - 1]!.y
        total += Math.sqrt(dx * dx + dy * dy)
      }
      let left = total * 0.5
      px = ring[0]!.x
      py = ring[0]!.y
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1]!
        const b = ring[i]!
        const dx = b.x - a.x
        const dy = b.y - a.y
        const d = Math.sqrt(dx * dx + dy * dy)
        if (d >= left) {
          const t = d ? left / d : 0
          px = a.x + dx * t
          py = a.y + dy * t
          break
        }
        left -= d
      }
    }
    else {
      let sx = 0
      let sy = 0
      for (let i = 0; i < ring.length; i++) {
        sx += ring[i]!.x
        sy += ring[i]!.y
      }
      px = sx / ring.length
      py = sy / ring.length
    }
    // Points in the buffer belong to the neighbouring tile.
    return px >= 0 && px < extent && py >= 0 && py < extent ? { x: px, y: py } : undefined
  }

  const pushPlace = (name: string, geometry: PtLike[][], type: number, extent: number, kind: string, rank: number): void => {
    const p = anchor(geometry, type, extent)
    if (!p)
      return
    const invExt = 1 / extent
    places.push({
      name,
      lat: unitToLat((y + p.y * invExt) * invN),
      lng: unitToLng((x + p.x * invExt) * invN),
      kind,
      rank,
    })
  }

  // Decode geometry lazily: skip unnamed places before touching PBF geometry bytes!
  const scanPlaceLayers = (layerNames: readonly string[], onNamed: (props: Record<string, unknown>, name: string, geometry: PtLike[][], type: number, extent: number) => void): void => {
    for (let li = 0; li < layerNames.length; li++) {
      const layer = tile.layers[layerNames[li]!]
      if (!layer)
        continue
      const ext = layer.extent
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i)
        const props = feature.properties as Record<string, unknown>
        const name = nameOf(props)
        if (!name)
          continue
        onNamed(props, name, feature.loadGeometry(), feature.type, ext)
      }
    }
  }

  scanPlaceLayers(schema.places, (props, name, g, type, extent) => {
    const kind = schema.placeKind(props)
    const rank = schema.placeRank(props) ?? PLACE_RANK[kind] ?? 9
    pushPlace(name, g, type, extent, kind, Math.min(rank, PLACE_RANK[kind] ?? rank))
  })
  scanPlaceLayers(schema.pois, (props, name, g, type, extent) => {
    const rank = schema.poiRank(props)
    pushPlace(name, g, type, extent, schema.poiKind(props), 12 + (rank !== undefined ? Math.min(rank, 60) / 10 : 3))
  })
  scanPlaceLayers(schema.waters, (props, name, g, type, extent) => pushPlace(name, g, type, extent, schema.waterKind(props), 10))
  scanPlaceLayers(schema.parks, (_props, name, g, type, extent) => pushPlace(name, g, type, extent, 'park', 11))
  scanPlaceLayers(schema.peaks, (_props, name, g, type, extent) => pushPlace(name, g, type, extent, 'peak', 11))
  scanPlaceLayers(schema.airports, (_props, name, g, type, extent) => pushPlace(name, g, type, extent, 'airport', 9))

  // Street names are drawn from their own layer, whose lines are merged for
  // labelling and do not match the road lines one for one. Each road takes
  // the name of the named line lying along it.
  interface NamedSeg {
    name: string
    kind: string
    ax: number
    ay: number
    bx: number
    by: number
    sx: number
    sy: number
    lenSq: number
    invLen: number
  }
  const CELL = 128
  const INV_CELL = 1 / CELL
  const buckets = new Map<number, NamedSeg[]>()
  for (let li = 0; li < schema.streetNames.length; li++) {
    const layer = tile.layers[schema.streetNames[li]!]
    if (!layer)
      continue
    const ext = layer.extent
    for (let fi = 0; fi < layer.length; fi++) {
      const feature = layer.feature(fi)
      const props = feature.properties as Record<string, unknown>
      const name = nameOf(props) ?? (typeof props.ref === 'string' ? props.ref : undefined)
      if (!name)
        continue
      const roadKind = schema.namedRoads ? schema.roadKind(props) : String(props.class ?? '')
      if (roadKind === undefined)
        continue
      const colon = roadKind.indexOf(':')
      const baseKind = colon >= 0 ? roadKind.slice(0, colon) : roadKind
      const g = feature.loadGeometry()
      for (let gi = 0; gi < g.length; gi++) {
        const line = g[gi]!
        for (let i = 0; i < line.length - 1; i++) {
          const a = line[i]!
          const b = line[i + 1]!
          const sx = b.x - a.x
          const sy = b.y - a.y
          const lenSq = sx * sx + sy * sy
          const invLen = lenSq > 0 ? 1 / Math.sqrt(lenSq) : 1
          const segment: NamedSeg = { name, kind: baseKind, ax: a.x, ay: a.y, bx: b.x, by: b.y, sx, sy, lenSq, invLen }
          const x0 = Math.floor((a.x < b.x ? a.x : b.x) * INV_CELL)
          const x1 = Math.floor((a.x > b.x ? a.x : b.x) * INV_CELL)
          const y0 = Math.floor((a.y < b.y ? a.y : b.y) * INV_CELL)
          const y1 = Math.floor((a.y > b.y ? a.y : b.y) * INV_CELL)
          for (let cx = x0; cx <= x1; cx++) {
            for (let cy = y0; cy <= y1; cy++) {
              const key = (cx + 64) * 4096 + (cy + 64)
              const list = buckets.get(key)
              if (list)
                list.push(segment)
              else
                buckets.set(key, [segment])
            }
          }
        }
      }
      // One entry per street per tile, for search.
      if (feature.type === 2)
        pushPlace(name, g, 2, ext, 'street', 13)
    }
  }

  /** The name of the street segment `a`–`b` lies along, probed at its middle. */
  const hasBuckets = buckets.size > 0
  const nameFor = (a: PtLike, b: PtLike, kind: string, extent: number): string | undefined => {
    if (!hasBuckets)
      return undefined
    const sidewalk = kind === 'path'
    const tolerance = (extent / 4096) * (sidewalk ? 40 : 24)
    const px = (a.x + b.x) * 0.5
    const py = (a.y + b.y) * 0.5
    const rx = b.x - a.x
    const ry = b.y - a.y
    const dirInv = 1 / (Math.sqrt(rx * rx + ry * ry) || 1)
    let best: string | undefined
    let bestD = tolerance * tolerance
    const cx = Math.floor(px * INV_CELL)
    const cy = Math.floor(py * INV_CELL)
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = buckets.get((cx + dx + 64) * 4096 + (cy + dy + 64))
        if (!list)
          continue
        for (let si = 0; si < list.length; si++) {
          const seg = list[si]!
          if (!sidewalk && seg.kind && kind && seg.kind !== kind && !kind.startsWith(seg.kind))
            continue
          const cos = Math.abs((rx * seg.sx + ry * seg.sy) * dirInv * seg.invLen)
          if (cos < 0.8)
            continue
          const lenSq = seg.lenSq
          let t = lenSq ? ((px - seg.ax) * seg.sx + (py - seg.ay) * seg.sy) / lenSq : 0
          if (t < 0) t = 0
          else if (t > 1) t = 1
          const ex = seg.ax + seg.sx * t - px
          const ey = seg.ay + seg.sy * t - py
          const d = ex * ex + ey * ey
          if (d < bestD) {
            bestD = d
            best = seg.name
          }
        }
      }
    }
    return best
  }

  for (let li = 0; li < schema.roads.length; li++) {
    const layer = tile.layers[schema.roads[li]!]
    if (!layer)
      continue
    const extent = layer.extent
    const invExt = 1 / extent
    for (let fi = 0; fi < layer.length; fi++) {
      const feature = layer.feature(fi)
      if (feature.type !== 2)
        continue
      const props = feature.properties as Record<string, unknown>
      const roadKind = schema.roadKind(props)
      if (roadKind === undefined)
        continue
      const colon = roadKind.indexOf(':')
      const kind = colon >= 0 ? roadKind.slice(0, colon) : roadKind
      const oneway = schema.oneway(props)
      const ramp = schema.ramp(props)
      const level = schema.level(props)
      const access = schema.access(props)
      const service = schema.service(props)
      const own = schema.namedRoads ? nameOf(props) : undefined
      const g = feature.loadGeometry()

      for (let gi = 0; gi < g.length; gi++) {
        const pieces = clipLine(g[gi]!, extent)
        for (let pi = 0; pi < pieces.length; pi++) {
          const piece = pieces[pi]!
          const segCount = piece.length - 1
          if (own !== undefined) {
            const coords: number[] = new Array(piece.length * 2)
            for (let k = 0; k < piece.length; k++) {
              const pt = piece[k]!
              coords[k * 2] = unitToLat((y + pt.y * invExt) * invN)
              coords[k * 2 + 1] = unitToLng((x + pt.x * invExt) * invN)
            }
            const road: OfflineRoad = { coords, kind: roadKind, oneway }
            if (ramp) road.ramp = true
            if (level) road.level = level
            if (own) road.name = own
            if (!access.car) road.noCar = true
            if (!access.foot) road.noFoot = true
            if (!access.bicycle) road.noBike = true
            if (service) road.service = service
            roads.push(road)
            continue
          }

          const names: Array<string | undefined> = new Array(segCount)
          for (let i = 0; i < segCount; i++)
            names[i] = nameFor(piece[i]!, piece[i + 1]!, kind, extent)
          for (let i = 1; i < segCount - 1; i++) {
            const prevName = names[i - 1]
            if (names[i] === undefined && prevName !== undefined) {
              for (let j = i + 1; j < segCount; j++) {
                if (names[j] !== undefined) {
                  if (names[j] === prevName)
                    names[i] = prevName
                  break
                }
              }
            }
          }
          let start = 0
          for (let i = 1; i <= segCount; i++) {
            if (i < segCount && names[i] === names[start])
              continue
            const ptCount = i - start + 1
            const coords: number[] = new Array(ptCount * 2)
            for (let k = 0; k < ptCount; k++) {
              const pt = piece[start + k]!
              coords[k * 2] = unitToLat((y + pt.y * invExt) * invN)
              coords[k * 2 + 1] = unitToLng((x + pt.x * invExt) * invN)
            }
            const road: OfflineRoad = { coords, kind: roadKind, oneway }
            if (ramp) road.ramp = true
            if (level) road.level = level
            if (names[start]) road.name = names[start]
            if (!access.car) road.noCar = true
            if (!access.foot) road.noFoot = true
            if (!access.bicycle) road.noBike = true
            if (service) road.service = service
            roads.push(road)
            start = i
          }
        }
      }
    }
  }

  return { places, roads }
}

/**
 * Fold many tiles' places into one list: a street crossing twenty tiles is
 * one result, not twenty.
 */
export function mergePlaces(places: OfflinePlace[]): OfflinePlace[] {
  const out: OfflinePlace[] = []
  const byName = new Map<string, OfflinePlace[]>()
  for (let i = 0; i < places.length; i++) {
    const place = places[i]!
    const key = (place.kind === 'street' ? 's|' : 'p|') + place.name.toLowerCase()
    const same = byName.get(key)
    if (same) {
      let merged = false
      const lat = place.lat
      const lng = place.lng
      for (let j = 0; j < same.length; j++) {
        const p = same[j]!
        const dLat = p.lat - lat
        const dLng = p.lng - lng
        if ((dLat < 0 ? -dLat : dLat) < 0.014 && (dLng < 0 ? -dLng : dLng) < 0.018) {
          if (place.rank < p.rank)
            p.rank = place.rank
          merged = true
          break
        }
      }
      if (merged)
        continue
      same.push(place)
      out.push(place)
    }
    else {
      byName.set(key, [place])
      out.push(place)
    }
  }
  return out
}

/**
 * The 256-code-point glyph ranges a tile's labels need: every block a
 * character of `keys` (the properties labels are drawn from) falls in, added
 * to `into`. Whitespace and the Latin blocks are skipped, since every
 * download keeps those.
 */
export function labelGlyphRanges(bytes: Uint8Array, keys: readonly string[], into: Set<number> = new Set()): Set<number> {
  if (!bytes.length)
    return into
  let tile: VectorTile
  try {
    tile = new VectorTile(new Pbf(bytes))
  }
  catch {
    return into
  }
  const keyCount = keys.length
  for (const name of Object.keys(tile.layers)) {
    const layer = tile.layers[name]!
    for (let i = 0; i < layer.length; i++) {
      const props = layer.feature(i).properties as Record<string, unknown>
      for (let ki = 0; ki < keyCount; ki++) {
        const value = props[keys[ki]!]
        if (typeof value !== 'string')
          continue
        const vLen = value.length
        for (let ci = 0; ci < vLen; ci++) {
          let cp = value.charCodeAt(ci)
          // Latin (< 512) and general punctuation (8192..8447) are always downloaded.
          if (cp < 512)
            continue
          if (cp >= 0xD800 && cp <= 0xDBFF && ci + 1 < vLen) {
            const lo = value.charCodeAt(ci + 1)
            if (lo >= 0xDC00 && lo <= 0xDFFF) {
              cp = ((cp - 0xD800) << 10) + (lo - 0xDC00) + 0x10000
              ci++
            }
          }
          else if (cp >= 8192 && cp < 8448) {
            continue
          }
          into.add(cp & ~255)
        }
      }
    }
  }
  return into
}
