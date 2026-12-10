import type { Bounds } from './Bounds'
import * as LineUtil from './LineUtil'
import { LatLng } from '../geo/LatLng'
import { LatLngBounds } from '../geo/LatLngBounds'
import { Point } from './Point'

const CLIP_EDGES = [1, 4, 2, 8] as const

export function clipPolygon(points: Array<Point & { _code?: number }>, bounds: Bounds, round?: boolean): Point[] {
  const initLen = points.length
  if (initLen === 0)
    return []

  const minX = bounds.min.x
  const minY = bounds.min.y
  const maxX = bounds.max.x
  const maxY = bounds.max.y
  let orCode = 0
  let andCode = 15

  for (let i = 0; i < initLen; i++) {
    const p = points[i]!
    let code = 0
    if (p.x < minX) code = 1
    else if (p.x > maxX) code = 2
    if (p.y < minY) code |= 4
    else if (p.y > maxY) code |= 8
    p._code = code
    orCode |= code
    andCode &= code
  }

  // Trivial accept: every vertex lies inside bounds.
  if (orCode === 0)
    return points.slice()
  // Trivial reject: every vertex lies outside the same edge.
  if (andCode !== 0)
    return []

  let clippedPoints: Array<Point & { _code?: number }>
  for (let k = 0; k < 4; k++) {
    const edge = CLIP_EDGES[k]!
    if ((orCode & edge) === 0)
      continue
    clippedPoints = []

    for (let i = 0, len = points.length, j = len - 1; i < len; j = i++) {
      const a = points[i]!
      const b = points[j]!

      if (!((a._code as number) & edge)) {
        if ((b._code as number) & edge) {
          const p = LineUtil._getEdgeIntersection(b, a, edge, bounds, round) as Point & { _code?: number }
          p._code = LineUtil._getBitCode(p, bounds)
          clippedPoints.push(p)
        }
        clippedPoints.push(a)
      }
      else if (!((b._code as number) & edge)) {
        const p = LineUtil._getEdgeIntersection(b, a, edge, bounds, round) as Point & { _code?: number }
        p._code = LineUtil._getBitCode(p, bounds)
        clippedPoints.push(p)
      }
    }
    points = clippedPoints
    if (points.length === 0)
      return []
  }

  return points
}

export function polygonCenter(latlngs: any[], crs: any): LatLng {
  if (!latlngs || latlngs.length === 0)
  throw new Error('latlngs not passed')

  if (!LineUtil.isFlat(latlngs)) {
    // eslint-disable-next-line no-console
    console.warn('latlngs are not flat! Only the first ring will be used')
    latlngs = latlngs[0]
  }

  let centroidLatLng = new LatLng(0, 0)

  const bounds = new LatLngBounds(latlngs)
  const areaBounds = bounds.getNorthWest().distanceTo(bounds.getSouthWest())
  * bounds.getNorthEast().distanceTo(bounds.getNorthWest())
  if (areaBounds < 1700) {
    centroidLatLng = centroid(latlngs)
  }

  const len = latlngs.length
  const points: Point[] = []
  for (let i = 0; i < len; i++) {
    const latlng = new LatLng(latlngs[i])
    points.push(crs.project(new LatLng(latlng.lat - centroidLatLng.lat, latlng.lng - centroidLatLng.lng)))
  }

  let area = 0, x = 0, y = 0
  let center: Point | [number, number]

  for (let i = 0, j = len - 1; i < len; j = i++) {
    const p1 = points[i]
    const p2 = points[j]
    const f = p1.y * p2.x - p2.y * p1.x
    x += (p1.x + p2.x) * f
    y += (p1.y + p2.y) * f
    area += f * 3
  }

  if (area === 0) {
    center = points[0]
  }
  else {
    center = [x / area, y / area]
  }

  const latlngCenter = crs.unproject(new Point(center as any))
  return new LatLng(latlngCenter.lat + centroidLatLng.lat, latlngCenter.lng + centroidLatLng.lng)
}

export function centroid(coords: any[]): LatLng {
  let latSum = 0
  let lngSum = 0
  let len = 0
  for (const coord of coords) {
    const latlng = new LatLng(coord)
    latSum += latlng.lat
    lngSum += latlng.lng
    len++
  }
  return new LatLng(latSum / len, lngSum / len)
}
