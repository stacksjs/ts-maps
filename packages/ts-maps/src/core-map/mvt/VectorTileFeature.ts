// Mapbox Vector Tile (v2) feature — in-house, zero-dep.
// Inspired by mapbox/vector-tile-js (BSD-3-Clause) and the MVT spec.
// Independent TypeScript implementation.

import type { Pbf } from '../proto/Pbf'
import { Point } from '../geometry/Point'

// MVT GeomType enum values (tile.proto).
export const MVT_GEOM_UNKNOWN: number = 0
export const MVT_GEOM_POINT: number = 1
export const MVT_GEOM_LINESTRING: number = 2
export const MVT_GEOM_POLYGON: number = 3

// Geometry command ids (MVT spec, section 4.3).
const CMD_MOVE_TO = 1
const CMD_LINE_TO = 2
const CMD_CLOSE_PATH = 7

export type GeomType = 'Unknown' | 'Point' | 'LineString' | 'Polygon'
export type VectorTileValue = string | number | boolean | null
export type VectorTileProperties = Record<string, VectorTileValue>

// Human-readable name table indexed by MVT GeomType enum value.
export const GEOM_TYPE_NAMES: GeomType[] = ['Unknown', 'Point', 'LineString', 'Polygon']

// GeoJSON output types (structural; we don't depend on @types/geojson to stay dep-free).
export interface GeoJSONPoint {
  type: 'Point'
  coordinates: [number, number]
}
export interface GeoJSONMultiPoint {
  type: 'MultiPoint'
  coordinates: [number, number][]
}
export interface GeoJSONLineString {
  type: 'LineString'
  coordinates: [number, number][]
}
export interface GeoJSONMultiLineString {
  type: 'MultiLineString'
  coordinates: [number, number][][]
}
export interface GeoJSONPolygon {
  type: 'Polygon'
  coordinates: [number, number][][]
}
export interface GeoJSONMultiPolygon {
  type: 'MultiPolygon'
  coordinates: [number, number][][][]
}

export type GeoJSONGeometry =
  | GeoJSONPoint
  | GeoJSONMultiPoint
  | GeoJSONLineString
  | GeoJSONMultiLineString
  | GeoJSONPolygon
  | GeoJSONMultiPolygon

export interface GeoJSONFeature {
  type: 'Feature'
  id?: number
  geometry: GeoJSONGeometry
  properties: VectorTileProperties
}

export class VectorTileFeature {
  id?: number
  type: 1 | 2 | 3
  extent: number
  properties: VectorTileProperties

  // Reference to the underlying Pbf buffer and the byte range occupied by
  // this feature's `geometry` (tag 4) field. Populated during construction.
  private _pbf: Pbf
  private _geometry: number
  private _geometryEnd: number
  private _keys: string[]
  private _values: VectorTileValue[]

  constructor(pbf: Pbf, end: number, extent: number, keys: string[], values: VectorTileValue[]) {
    this.id = undefined
    this.type = MVT_GEOM_UNKNOWN as 1 | 2 | 3
    this.extent = extent
    this.properties = {}
    this._pbf = pbf
    this._geometry = -1
    this._geometryEnd = -1
    this._keys = keys
    this._values = values

    // Walk the feature message, materializing properties directly when packed
    // tags are seen (avoiding intermediate `tags: number[]` allocation).
    let pendingKeyIdx = -1
    const buf = pbf.buf
    const props = this.properties
    if (end > pbf.length)
      throw new RangeError('Truncated vector tile feature')
    while (pbf.pos < end) {
      const val = pbf.readVarint()
      const tag = val >> 3
      const wire = val & 0x7
      pbf.type = wire
      if (tag === 1) {
        this.id = pbf.readVarint()
      }
      else if (tag === 2) {
        if (wire === 2) {
          const tagsLen = pbf.readVarint()
          const tagsEnd = pbf.pos + tagsLen
          if (tagsLen < 0 || tagsEnd > end)
            throw new RangeError('Truncated vector tile feature tags')
          let pos = pbf.pos
          while (pos < tagsEnd) {
            let b = buf[pos++]!
            let kIdx = b & 0x7F
            if (b >= 0x80) {
              if (pos >= tagsEnd)
                throw new RangeError('Truncated feature tag key varint')
              b = buf[pos++]!
              kIdx |= (b & 0x7F) << 7
              if (b >= 0x80) {
                pbf.pos = pos - 2
                kIdx = pbf.readVarint()
                pos = pbf.pos
                if (pos > tagsEnd)
                  throw new RangeError('Truncated feature tag key varint')
              }
            }
            if (pos >= tagsEnd) {
              pendingKeyIdx = kIdx
              break
            }
            b = buf[pos++]!
            let vIdx = b & 0x7F
            if (b >= 0x80) {
              if (pos >= tagsEnd)
                throw new RangeError('Truncated feature tag value varint')
              b = buf[pos++]!
              vIdx |= (b & 0x7F) << 7
              if (b >= 0x80) {
                pbf.pos = pos - 2
                vIdx = pbf.readVarint()
                pos = pbf.pos
                if (pos > tagsEnd)
                  throw new RangeError('Truncated feature tag value varint')
              }
            }
            const key = keys[kIdx]
            if (key !== undefined)
              props[key] = values[vIdx] ?? null
          }
          pbf.pos = pos
        }
        else {
          const idx = pbf.readVarint()
          if (pendingKeyIdx < 0) {
            pendingKeyIdx = idx
          }
          else {
            const key = keys[pendingKeyIdx]
            if (key !== undefined)
              props[key] = values[idx] ?? null
            pendingKeyIdx = -1
          }
        }
      }
      else if (tag === 3) {
        this.type = pbf.readVarint() as 1 | 2 | 3
      }
      else if (tag === 4) {
        // Geometry is a packed repeated uint32. Record the data range directly;
        // we only decode it when loadGeometry() is called.
        const geomLen = pbf.readVarint()
        this._geometry = pbf.pos
        const geomEnd = this._geometry + geomLen
        if (geomLen < 0 || geomEnd > end)
          throw new RangeError('Truncated vector tile feature geometry')
        this._geometryEnd = geomEnd
        pbf.pos = geomEnd
      }
      else {
        pbf.skip(val)
      }
    }
  }

  loadGeometry(): Point[][] {
    if (this._geometry < 0)
      return []

    const pbf = this._pbf
    const buf = pbf.buf
    let pos = this._geometry
    const end = this._geometryEnd

    let cmd = 1
    let length = 0
    let x = 0
    let y = 0
    const lines: Point[][] = []
    let line: Point[] | null = null

    while (pos < end) {
      if (length <= 0) {
        let b = buf[pos++]!
        let cmdLen = b & 0x7F
        if (b >= 0x80) {
          if (pos >= end)
            throw new RangeError('Truncated geometry command varint')
          b = buf[pos++]!
          cmdLen |= (b & 0x7F) << 7
          if (b >= 0x80) {
            const saved = pbf.pos
            pbf.pos = pos - 2
            cmdLen = pbf.readVarint()
            pos = pbf.pos
            pbf.pos = saved
            if (pos > end)
              throw new RangeError('Truncated geometry command varint')
          }
        }
        cmd = cmdLen & 0x7
        length = cmdLen >>> 3
        if (cmd === CMD_CLOSE_PATH && length !== 1)
          throw new Error(`Invalid ClosePath count: ${length}`)
        if (length === 0)
          continue
      }

      length--

      if (cmd === CMD_MOVE_TO || cmd === CMD_LINE_TO) {
        if (pos >= end)
          throw new RangeError('Truncated geometry x coordinate')
        let b = buf[pos++]!
        let zx = b & 0x7F
        if (b >= 0x80) {
          if (pos >= end)
            throw new RangeError('Truncated geometry x coordinate')
          b = buf[pos++]!
          zx |= (b & 0x7F) << 7
          if (b >= 0x80) {
            const saved = pbf.pos
            pbf.pos = pos - 2
            zx = pbf.readVarint()
            pos = pbf.pos
            pbf.pos = saved
            if (pos > end)
              throw new RangeError('Truncated geometry x coordinate')
          }
        }
        if (pos >= end)
          throw new RangeError('Truncated geometry y coordinate')
        b = buf[pos++]!
        let zy = b & 0x7F
        if (b >= 0x80) {
          if (pos >= end)
            throw new RangeError('Truncated geometry y coordinate')
          b = buf[pos++]!
          zy |= (b & 0x7F) << 7
          if (b >= 0x80) {
            const saved = pbf.pos
            pbf.pos = pos - 2
            zy = pbf.readVarint()
            pos = pbf.pos
            pbf.pos = saved
            if (pos > end)
              throw new RangeError('Truncated geometry y coordinate')
          }
        }
        // Zigzag decode: (n >>> 1) ^ (-(n & 1)).
        x += (zx >>> 1) ^ (-(zx & 1))
        y += (zy >>> 1) ^ (-(zy & 1))

        if (cmd === CMD_MOVE_TO) {
          if (line !== null)
            lines.push(line)
          line = []
        }
        if (line === null) {
          // LineTo without a preceding MoveTo — malformed but tolerate by
          // starting a fresh line so we don't NPE downstream.
          line = []
        }
        line.push(new Point(x, y))
      }
      else if (cmd === CMD_CLOSE_PATH) {
        if (line !== null && line.length > 0) {
          // Close the ring by repeating the first point.
          line.push(new Point(line[0]!.x, line[0]!.y))
        }
      }
      else {
        throw new Error(`Unknown geometry command id: ${cmd}`)
      }
    }

    if (line !== null)
      lines.push(line)

    // A well-formed geometry stream ends with its command counter exhausted.
    // A non-zero leftover means the stream claimed more coordinates than the
    // packed region actually contained — treat that as a decode error.
    if (length > 0)
      throw new Error(`Truncated geometry: ${length} coordinate pair(s) missing`)

    return lines
  }

  bbox(): [number, number, number, number] {
    if (this._geometry < 0)
      return [0, 0, 0, 0]

    const pbf = this._pbf
    const buf = pbf.buf
    let pos = this._geometry
    const end = this._geometryEnd

    let cmd = 1
    let length = 0
    let x = 0
    let y = 0
    let x1 = Infinity
    let x2 = -Infinity
    let y1 = Infinity
    let y2 = -Infinity

    while (pos < end) {
      if (length <= 0) {
        let b = buf[pos++]!
        let cmdLen = b & 0x7F
        if (b >= 0x80) {
          const saved = pbf.pos
          pbf.pos = pos - 1
          cmdLen = pbf.readVarint()
          pos = pbf.pos
          pbf.pos = saved
          if (pos > end)
            throw new RangeError('Truncated geometry command varint')
        }
        cmd = cmdLen & 0x7
        length = cmdLen >>> 3
        if (cmd === CMD_CLOSE_PATH && length !== 1)
          throw new Error(`Invalid ClosePath count: ${length}`)
        if (length === 0)
          continue
      }
      length--

      if (cmd === CMD_MOVE_TO || cmd === CMD_LINE_TO) {
        if (pos >= end)
          throw new RangeError('Truncated geometry x coordinate')
        let b = buf[pos++]!
        let zx = b & 0x7F
        if (b >= 0x80) {
          if (pos >= end)
            throw new RangeError('Truncated geometry x coordinate')
          b = buf[pos++]!
          zx |= (b & 0x7F) << 7
          if (b >= 0x80) {
            const saved = pbf.pos
            pbf.pos = pos - 2
            zx = pbf.readVarint()
            pos = pbf.pos
            pbf.pos = saved
            if (pos > end)
              throw new RangeError('Truncated geometry x coordinate')
          }
        }
        if (pos >= end)
          throw new RangeError('Truncated geometry y coordinate')
        b = buf[pos++]!
        let zy = b & 0x7F
        if (b >= 0x80) {
          if (pos >= end)
            throw new RangeError('Truncated geometry y coordinate')
          b = buf[pos++]!
          zy |= (b & 0x7F) << 7
          if (b >= 0x80) {
            const saved = pbf.pos
            pbf.pos = pos - 2
            zy = pbf.readVarint()
            pos = pbf.pos
            pbf.pos = saved
            if (pos > end)
              throw new RangeError('Truncated geometry y coordinate')
          }
        }
        x += (zx >>> 1) ^ (-(zx & 1))
        y += (zy >>> 1) ^ (-(zy & 1))
        if (x < x1)
          x1 = x
        if (x > x2)
          x2 = x
        if (y < y1)
          y1 = y
        if (y > y2)
          y2 = y
      }
      else if (cmd !== CMD_CLOSE_PATH) {
        throw new Error(`Unknown geometry command id: ${cmd}`)
      }
    }

    if (length > 0)
      throw new Error(`Truncated geometry: ${length} coordinate pair(s) missing`)

    return [x1, y1, x2, y2]
  }

  toGeoJSON(x: number, y: number, z: number): GeoJSONFeature {
    return geometryToGeoJSON(this.type, this.loadGeometry(), this.extent, x, y, z, this.properties, this.id)
  }
}

/**
 * Project tile-local rings to WGS84 and wrap them as a GeoJSON feature.
 *
 * Shared rather than duplicated: tiles decoded in a worker arrive as flat
 * typed arrays and are wrapped by `FlatTile`, which has the same job to do
 * here and must produce byte-identical output.
 */
const TWO_RAD_TO_DEG = 360 / Math.PI
const TWO_PI = Math.PI * 2

export function geometryToGeoJSON(
  type: number,
  rings: Point[][],
  extent: number,
  x: number,
  y: number,
  z: number,
  properties: VectorTileProperties,
  id?: number,
): GeoJSONFeature {
  const size = extent * (2 ** z)
  const x0 = extent * x
  const y0 = extent * y
  const scaleLng = 360 / size
  const scaleLat = TWO_PI / size

  // Convert tile-local coordinates to WGS84 lat/lng without per-vertex constants.
  const project = (pts: Point[]): [number, number][] => {
    const len = pts.length
    const out: [number, number][] = new Array(len)
    for (let i = 0; i < len; i++) {
      const p = pts[i]!
      const lng = (p.x + x0) * scaleLng - 180
      const lat = TWO_RAD_TO_DEG * Math.atan(Math.exp(Math.PI - (p.y + y0) * scaleLat)) - 90
      out[i] = [lng, lat]
    }
    return out
  }

  let geometry: GeoJSONGeometry

  if (type === MVT_GEOM_POINT) {
    if (rings.length === 1 && rings[0]!.length === 1) {
      const p = rings[0]![0]!
      geometry = {
        type: 'Point',
        coordinates: [
          (p.x + x0) * scaleLng - 180,
          TWO_RAD_TO_DEG * Math.atan(Math.exp(Math.PI - (p.y + y0) * scaleLat)) - 90,
        ],
      }
    }
    else {
      const coords: [number, number][] = []
      for (let i = 0; i < rings.length; i++) {
        const ring = rings[i]!
        for (let j = 0; j < ring.length; j++) {
          const p = ring[j]!
          coords.push([
            (p.x + x0) * scaleLng - 180,
            TWO_RAD_TO_DEG * Math.atan(Math.exp(Math.PI - (p.y + y0) * scaleLat)) - 90,
          ])
        }
      }
      geometry = coords.length === 1
        ? { type: 'Point', coordinates: coords[0]! }
        : { type: 'MultiPoint', coordinates: coords }
    }
  }
  else if (type === MVT_GEOM_LINESTRING) {
    if (rings.length === 1) {
      geometry = { type: 'LineString', coordinates: project(rings[0]!) }
    }
    else {
      const lines: [number, number][][] = new Array(rings.length)
      for (let i = 0; i < rings.length; i++)
        lines[i] = project(rings[i]!)
      geometry = { type: 'MultiLineString', coordinates: lines }
    }
  }
  else if (type === MVT_GEOM_POLYGON) {
    const polygons: [number, number][][][] = []
    let current: [number, number][][] | null = null
    for (let i = 0; i < rings.length; i++) {
      const ring = rings[i]!
      const area = signedArea(ring)
      if (area === 0)
        continue
      const projected = project(ring)
      if (area > 0) {
        current = [projected]
        polygons.push(current)
      }
      else if (current !== null) {
        current.push(projected)
      }
    }
    geometry = polygons.length === 1
      ? { type: 'Polygon', coordinates: polygons[0]! }
      : { type: 'MultiPolygon', coordinates: polygons }
  }
  else {
    geometry = { type: 'Point', coordinates: [0, 0] }
  }

  const feature: GeoJSONFeature = {
    type: 'Feature',
    geometry,
    properties,
  }
  if (id !== undefined)
    feature.id = id
  return feature
}

// Signed area of a ring using the shoelace formula. Negative means
// clockwise in tile coordinates (y-down), which MVT uses for outer rings.
function signedArea(ring: Point[]): number {
  let sum = 0
  for (let i = 0, len = ring.length, j = len - 1; i < len; j = i++) {
    const p1 = ring[i]
    const p2 = ring[j]
    sum += (p2.x - p1.x) * (p1.y + p2.y)
  }
  return sum
}
