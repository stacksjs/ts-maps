// A GeoJSON source that answers in tiles.
//
// The renderer, the filter evaluator, the expression machinery and the query
// index all speak one language: MVT tiles. Rather than teach any of them about
// GeoJSON, this cuts a FeatureCollection into the same shape a decoded vector
// tile has — `{ layers: { name: { length, feature(i) } } }` — so a `geojson`
// style source renders through exactly the same path as a remote vector
// source, with the same paint properties, filters and `queryRenderedFeatures`.
//
// This is the geojson-vt job, in the small: index once, clip per tile. There is
// no simplification pass — the datasets a style feeds through here are point
// and small-polygon overlays, where simplification would cost more than it
// saves. Large line datasets belong in real vector tiles.

import { RTree } from '../geometry/RTree'

const EXTENT = 4096
const RTREE_THRESHOLD = 64

export interface GeoJSONTileSourceOptions {
  /**
   * The layer name tiles are published under, which style layers reference as
   * `source-layer`. Mapbox uses the source id here for geojson sources, and a
   * plain default keeps hand-written styles short.
   */
  layerName?: string
  /** Extra room around the tile, in extent units, so wide strokes and labels
   * near an edge are not cut off mid-symbol. */
  buffer?: number
  maxZoom?: number
  /**
   * A property to use as each feature's id — a county's FIPS code, say —
   * where the data carries its identity in `properties` rather than in `id`.
   * Feature state, and telling a feature cut across tiles from two features,
   * both go by id. A feature without the property keeps its own id.
   */
  promoteId?: string
  /**
   * Give every feature its place in the data as its id, over any it has.
   * For data with no ids at all. The ids last only until the data is
   * replaced by data in another order.
   */
  generateId?: boolean
}

type Ring = Array<{ x: number, y: number }>

interface IndexedFeature {
  /** MVT geometry type: 1 Point, 2 LineString, 3 Polygon. */
  type: 1 | 2 | 3
  id?: number | string
  properties: Record<string, unknown>
  /** Rings in world mercator space, [0, 1] on both axes. */
  rings: Ring[]
  bbox: [number, number, number, number]
}

/** A decoded-tile-shaped feature, duck-typed to `VectorTileFeature`. */
class LocalFeature {
  declare type: 1 | 2 | 3
  declare id?: number | string
  declare properties: Record<string, unknown>
  declare extent: number
  declare _rings: Ring[]

  constructor(source: IndexedFeature, rings: Ring[]) {
    this.type = source.type
    this.id = source.id
    this.properties = source.properties
    this.extent = EXTENT
    this._rings = rings
  }

  loadGeometry(): Ring[] {
    return this._rings
  }

  bbox(): [number, number, number, number] {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const ring of this._rings) {
      for (const point of ring) {
        if (point.x < minX) minX = point.x
        if (point.y < minY) minY = point.y
        if (point.x > maxX) maxX = point.x
        if (point.y > maxY) maxY = point.y
      }
    }
    if (minX === Infinity)
      return [0, 0, 0, 0]
    return [minX, minY, maxX, maxY]
  }
}

class LocalLayer {
  declare name: string
  declare extent: number
  declare length: number
  declare _features: LocalFeature[]

  constructor(name: string, features: LocalFeature[]) {
    this.name = name
    this.extent = EXTENT
    this.length = features.length
    this._features = features
  }

  feature(index: number): LocalFeature {
    return this._features[index]!
  }
}

const GEOMETRY_TYPES: Record<string, 1 | 2 | 3> = {
  Point: 1,
  MultiPoint: 1,
  LineString: 2,
  MultiLineString: 2,
  Polygon: 3,
  MultiPolygon: 3,
}

const DEG_TO_RAD = Math.PI / 180
const INV_4PI = 0.25 / Math.PI

/** Longitude/latitude to world mercator, both axes in [0, 1]. */
function project(lng: number, lat: number): { x: number, y: number } {
  const x = lng / 360 + 0.5
  const sin = Math.sin(lat * DEG_TO_RAD)
  // Clamped rather than allowed to run to infinity at the poles: a stray
  // 90-degree latitude in real data would otherwise poison every bbox it
  // touches with NaN.
  const y = 0.5 - Math.log((1 + sin) / (1 - sin)) * INV_4PI
  return { x, y: y < 0 ? 0 : y > 1 ? 1 : y }
}

function ringsOf(geometry: any): Ring[] {
  const type = geometry?.type
  const coords = geometry?.coordinates
  if (!type || !coords)
    return []

  switch (type) {
    case 'Point':
      return [[project(coords[0], coords[1])]]
    case 'MultiPoint':
      return coords.map((c: number[]) => [project(c[0]!, c[1]!)])
    case 'LineString':
      return [coords.map((c: number[]) => project(c[0]!, c[1]!))]
    case 'MultiLineString':
    case 'Polygon':
      return coords.map((line: number[][]) => line.map(c => project(c[0]!, c[1]!)))
    case 'MultiPolygon':
      return coords.flatMap((polygon: number[][][]) =>
        polygon.map(ring => ring.map(c => project(c[0]!, c[1]!))))
    default:
      return []
  }
}

/** Unrolled Sutherland–Hodgman against all 4 axis-aligned tile edges in world space. */
function clipPolygonRing(ring: Ring, minX: number, minY: number, maxX: number, maxY: number): Ring {
  let len = ring.length
  if (len === 0)
    return []

  // Fast bounds pass: trivial accept (wholly inside) or trivial reject (wholly outside one edge).
  let rMinX = Infinity
  let rMinY = Infinity
  let rMaxX = -Infinity
  let rMaxY = -Infinity
  for (let i = 0; i < len; i++) {
    const p = ring[i]!
    if (p.x < rMinX) rMinX = p.x
    if (p.x > rMaxX) rMaxX = p.x
    if (p.y < rMinY) rMinY = p.y
    if (p.y > rMaxY) rMaxY = p.y
  }
  if (rMaxX < minX || rMinX > maxX || rMaxY < minY || rMinY > maxY)
    return []
  if (rMinX >= minX && rMaxX <= maxX && rMinY >= minY && rMaxY <= maxY)
    return ring

  let src = ring
  let dst: Ring

  // Left edge: x >= minX
  if (rMinX < minX) {
    dst = []
    let prev = src[len - 1]!
    let prevIn = prev.x >= minX
    for (let i = 0; i < len; i++) {
      const curr = src[i]!
      const currIn = curr.x >= minX
      if (currIn) {
        if (!prevIn) {
          const t = (minX - prev.x) / (curr.x - prev.x)
          dst.push({ x: minX, y: prev.y + (curr.y - prev.y) * t })
        }
        dst.push(curr)
      }
      else if (prevIn) {
        const t = (minX - prev.x) / (curr.x - prev.x)
        dst.push({ x: minX, y: prev.y + (curr.y - prev.y) * t })
      }
      prev = curr
      prevIn = currIn
    }
    len = dst.length
    if (len === 0) return dst
    src = dst
  }

  // Right edge: x <= maxX
  if (rMaxX > maxX) {
    dst = []
    let prev = src[len - 1]!
    let prevIn = prev.x <= maxX
    for (let i = 0; i < len; i++) {
      const curr = src[i]!
      const currIn = curr.x <= maxX
      if (currIn) {
        if (!prevIn) {
          const t = (maxX - prev.x) / (curr.x - prev.x)
          dst.push({ x: maxX, y: prev.y + (curr.y - prev.y) * t })
        }
        dst.push(curr)
      }
      else if (prevIn) {
        const t = (maxX - prev.x) / (curr.x - prev.x)
        dst.push({ x: maxX, y: prev.y + (curr.y - prev.y) * t })
      }
      prev = curr
      prevIn = currIn
    }
    len = dst.length
    if (len === 0) return dst
    src = dst
  }

  // Top edge: y >= minY
  if (rMinY < minY) {
    dst = []
    let prev = src[len - 1]!
    let prevIn = prev.y >= minY
    for (let i = 0; i < len; i++) {
      const curr = src[i]!
      const currIn = curr.y >= minY
      if (currIn) {
        if (!prevIn) {
          const t = (minY - prev.y) / (curr.y - prev.y)
          dst.push({ x: prev.x + (curr.x - prev.x) * t, y: minY })
        }
        dst.push(curr)
      }
      else if (prevIn) {
        const t = (minY - prev.y) / (curr.y - prev.y)
        dst.push({ x: prev.x + (curr.x - prev.x) * t, y: minY })
      }
      prev = curr
      prevIn = currIn
    }
    len = dst.length
    if (len === 0) return dst
    src = dst
  }

  // Bottom edge: y <= maxY
  if (rMaxY > maxY) {
    dst = []
    let prev = src[len - 1]!
    let prevIn = prev.y <= maxY
    for (let i = 0; i < len; i++) {
      const curr = src[i]!
      const currIn = curr.y <= maxY
      if (currIn) {
        if (!prevIn) {
          const t = (maxY - prev.y) / (curr.y - prev.y)
          dst.push({ x: prev.x + (curr.x - prev.x) * t, y: maxY })
        }
        dst.push(curr)
      }
      else if (prevIn) {
        const t = (maxY - prev.y) / (curr.y - prev.y)
        dst.push({ x: prev.x + (curr.x - prev.x) * t, y: maxY })
      }
      prev = curr
      prevIn = currIn
    }
    src = dst
  }

  return src
}

/**
 * Liang–Barsky, emitting every surviving run as its own line. A line that
 * leaves the tile and comes back must not be rejoined by a straight segment
 * across the gap.
 */
function clipLine(line: Ring, minX: number, minY: number, maxX: number, maxY: number): Ring[] {
  const parts: Ring[] = []
  let current: Ring = []

  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]!
    const b = line[i + 1]!
    const dx = b.x - a.x
    const dy = b.y - a.y
    let t0 = 0
    let t1 = 1

    // Unrolled Liang-Barsky against all 4 tile edges (zero tuple array allocs).
    if (dx === 0) {
      if (a.x < minX || a.x > maxX) {
        if (current.length > 1) parts.push(current)
        current = []
        continue
      }
    }
    else {
      const invDx = 1 / dx
      let r1 = (minX - a.x) * invDx
      let r2 = (maxX - a.x) * invDx
      if (r1 > r2) {
        const tmp = r1
        r1 = r2
        r2 = tmp
      }
      if (r1 > t0) t0 = r1
      if (r2 < t1) t1 = r2
      if (t0 > t1) {
        if (current.length > 1) parts.push(current)
        current = []
        continue
      }
    }

    if (dy === 0) {
      if (a.y < minY || a.y > maxY) {
        if (current.length > 1) parts.push(current)
        current = []
        continue
      }
    }
    else {
      const invDy = 1 / dy
      let r1 = (minY - a.y) * invDy
      let r2 = (maxY - a.y) * invDy
      if (r1 > r2) {
        const tmp = r1
        r1 = r2
        r2 = tmp
      }
      if (r1 > t0) t0 = r1
      if (r2 < t1) t1 = r2
      if (t0 > t1) {
        if (current.length > 1) parts.push(current)
        current = []
        continue
      }
    }

    const start = { x: a.x + dx * t0, y: a.y + dy * t0 }
    const end = { x: a.x + dx * t1, y: a.y + dy * t1 }

    if (!current.length) {
      current.push(start)
    }
    else if (t0 > 0) {
      // The previous segment was clipped short — this is a new run, not a
      // continuation, so the gap is never bridged by a straight segment.
      if (current.length > 1) parts.push(current)
      current = [start]
    }

    current.push(end)

    if (t1 < 1) {
      if (current.length > 1) parts.push(current)
      current = []
    }
  }

  if (current.length > 1)
    parts.push(current)
  return parts
}

export class GeoJSONTileSource {
  declare _features: IndexedFeature[]
  declare _tree: RTree<IndexedFeature> | null
  declare _layerName: string
  declare _buffer: number
  declare _promoteId?: string
  declare _generateId: boolean

  constructor(data?: unknown, options: GeoJSONTileSourceOptions = {}) {
    this._layerName = options.layerName ?? 'geojson'
    // In extent units of a tile; 64/4096 is the usual 1/64th margin.
    this._buffer = options.buffer ?? 64
    this._promoteId = options.promoteId
    this._generateId = !!options.generateId
    this._features = []
    this._tree = null
    if (data)
      this.setData(data)
  }

  /** Replace the whole dataset. Cheap enough to call on every feed update. */
  setData(data: unknown): this {
    this._features = []
    this._tree = null
    const collection = data as any
    const features: any[] = collection?.type === 'FeatureCollection'
      ? (collection.features ?? [])
      : collection?.type === 'Feature'
        ? [collection]
        : Array.isArray(collection)
          ? collection
          : []

    for (let index = 0; index < features.length; index++) {
      const feature = features[index]
      const geometry = feature?.geometry ?? feature
      const type = GEOMETRY_TYPES[geometry?.type]
      if (!type)
        continue

      const rings = ringsOf(geometry)
      if (!rings.length)
        continue

      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const ring of rings) {
        for (const point of ring) {
          if (point.x < minX) minX = point.x
          if (point.y < minY) minY = point.y
          if (point.x > maxX) maxX = point.x
          if (point.y > maxY) maxY = point.y
        }
      }

      this._features.push({
        type,
        id: this._idOf(feature, index),
        properties: feature?.properties ?? {},
        rings,
        bbox: [minX, minY, maxX, maxY],
      })
    }

    if (this._features.length > RTREE_THRESHOLD) {
      const tree = new RTree<IndexedFeature>()
      tree.load(this._features.map(f => ({ bbox: f.bbox, data: f })))
      this._tree = tree
    }
    return this
  }

  /** A feature's id: the promoted property, else its place, else its own. */
  _idOf(feature: any, index: number): number | string | undefined {
    const promoted = this._promoteId === undefined ? undefined : feature?.properties?.[this._promoteId]
    if (typeof promoted === 'number' || typeof promoted === 'string')
      return promoted
    return this._generateId ? index : feature?.id
  }

  /** How many features the source holds. */
  get length(): number {
    return this._features.length
  }

  /**
   * The tile at z/x/y, in the shape a decoded `VectorTile` has, or `null` when
   * nothing falls inside it — the caller then leaves the tile blank rather
   * than drawing an empty canvas.
   */
  getTile(z: number, x: number, y: number): { layers: Record<string, LocalLayer> } | null {
    const scale = 2 ** z
    const margin = this._buffer / EXTENT
    const minX = (x - margin) / scale
    const maxX = (x + 1 + margin) / scale
    const minY = (y - margin) / scale
    const maxY = (y + 1 + margin) / scale

    const scaleExt = scale * EXTENT
    const offX = x * EXTENT
    const offY = y * EXTENT

    const kept: LocalFeature[] = []
    const hits = this._tree ? this._tree.search([minX, minY, maxX, maxY]) : null
    const count = hits ? hits.length : this._features.length

    for (let fi = 0; fi < count; fi++) {
      const feature = hits ? hits[fi]!.data : this._features[fi]!
      const bbox = feature.bbox
      const fMinX = bbox[0]
      const fMinY = bbox[1]
      const fMaxX = bbox[2]
      const fMaxY = bbox[3]
      if (fMaxX < minX || fMinX > maxX || fMaxY < minY || fMinY > maxY)
        continue

      let rings: Ring[]

      // Wholly inside the buffered tile bounds: skip clipping completely.
      if (fMinX >= minX && fMaxX <= maxX && fMinY >= minY && fMaxY <= maxY) {
        rings = feature.rings
      }
      else if (feature.type === 1) {
        rings = []
        const srcRings = feature.rings
        for (let r = 0; r < srcRings.length; r++) {
          const srcRing = srcRings[r]!
          let outRing: Ring | null = null
          for (let i = 0; i < srcRing.length; i++) {
            const p = srcRing[i]!
            if (p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY) {
              if (!outRing) outRing = []
              outRing.push(p)
            }
          }
          if (outRing) rings.push(outRing)
        }
      }
      else if (feature.type === 2) {
        rings = []
        const srcRings = feature.rings
        for (let r = 0; r < srcRings.length; r++) {
          const clipped = clipLine(srcRings[r]!, minX, minY, maxX, maxY)
          for (let c = 0; c < clipped.length; c++)
            rings.push(clipped[c]!)
        }
      }
      else {
        rings = []
        const srcRings = feature.rings
        for (let r = 0; r < srcRings.length; r++) {
          const clipped = clipPolygonRing(srcRings[r]!, minX, minY, maxX, maxY)
          if (clipped.length >= 3)
            rings.push(clipped)
        }
      }

      if (!rings.length)
        continue

      const tileRings: Ring[] = new Array(rings.length)
      for (let r = 0; r < rings.length; r++) {
        const srcRing = rings[r]!
        const rLen = srcRing.length
        const dstRing: Ring = new Array(rLen)
        for (let i = 0; i < rLen; i++) {
          const p = srcRing[i]!
          dstRing[i] = {
            x: Math.round(p.x * scaleExt - offX),
            y: Math.round(p.y * scaleExt - offY),
          }
        }
        tileRings[r] = dstRing
      }
      kept.push(new LocalFeature(feature, tileRings))
    }

    if (!kept.length)
      return null

    return { layers: { [this._layerName]: new LocalLayer(this._layerName, kept) } }
  }
}

/**
 * Adapts a `GeoJSONClusterSource` to the same tile shape.
 *
 * The cluster source already answers per tile, but in GeoJSON coordinates — it
 * was built to feed markers, not a renderer. This projects its points into
 * tile-local extent space so clustered data can be painted by ordinary style
 * layers, with `point_count` available to expressions exactly as in Mapbox.
 */
export function clusterTileSource(
  cluster: { getTile: (z: number, x: number, y: number) => { features: Array<{ geometry: { coordinates: [number, number] }, properties: Record<string, unknown>, id?: number }> } | null },
  layerName = 'geojson',
): { getTile: (z: number, x: number, y: number) => { layers: Record<string, LocalLayer> } | null } {
  return {
    getTile(z: number, x: number, y: number) {
      const tile = cluster.getTile(z, x, y)
      if (!tile?.features?.length)
        return null

      const scale = 2 ** z
      const features = tile.features.map((feature) => {
        const [lng, lat] = feature.geometry.coordinates
        const world = project(lng, lat)
        const point = {
          x: Math.round((world.x * scale - x) * EXTENT),
          y: Math.round((world.y * scale - y) * EXTENT),
        }
        return new LocalFeature(
          { type: 1, id: feature.id, properties: feature.properties, rings: [], bbox: [0, 0, 0, 0] },
          [[point]],
        )
      })

      return { layers: { [layerName]: new LocalLayer(layerName, features) } }
    },
  }
}
