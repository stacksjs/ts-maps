import type { Bounds } from './Bounds'
import { LatLng } from '../geo/LatLng'
import { LatLngBounds } from '../geo/LatLngBounds'
import { Point } from './Point'
import { centroid } from './PolyUtil'

export function simplify(points: Point[], tolerance: number): Point[] {
  if (!tolerance || !points.length)
  return points.slice()

  const sqTolerance = tolerance * tolerance

  points = _reducePoints(points, sqTolerance)
  points = _simplifyDP(points, sqTolerance)

  return points
}

export function pointToSegmentDistance(p: Point, p1: Point, p2: Point): number {
  return Math.sqrt(_sqClosestPointOnSegment(p, p1, p2, true) as number)
}

export function closestPointOnSegment(p: Point, p1: Point, p2: Point): Point {
  return _sqClosestPointOnSegment(p, p1, p2) as Point
}

let _dpMarkers = new Uint8Array(256)

function _simplifyDP(points: Point[], sqTolerance: number): Point[] {
  const len = points.length
  if (len > _dpMarkers.length) {
    let cap = _dpMarkers.length
    while (cap < len)
      cap *= 2
    _dpMarkers = new Uint8Array(cap)
  }
  else {
    _dpMarkers.fill(0, 0, len)
  }
  const markers = _dpMarkers
  markers[0] = markers[len - 1] = 1

  _simplifyDPStep(points, markers, sqTolerance, 0, len - 1)

  const newPoints: Point[] = []
  for (let i = 0; i < len; i++) {
    if (markers[i])
      newPoints.push(points[i]!)
  }
  return newPoints
}

function _simplifyDPStep(points: Point[], markers: Uint8Array, sqTolerance: number, first: number, last: number): void {
  const p1 = points[first]!
  const p2 = points[last]!
  const p1x = p1.x
  const p1y = p1.y
  const p2x = p2.x
  const p2y = p2.y
  const dx = p2x - p1x
  const dy = p2y - p1y
  const dot = dx * dx + dy * dy
  const invDot = dot > 0 ? 1 / dot : 0

  let maxSqDist = sqTolerance
  let index = -1
  for (let i = first + 1; i < last; i++) {
    const p = points[i]!
    const px = p.x
    const py = p.y
    let x = p1x
    let y = p1y
    if (invDot > 0) {
      const t = ((px - p1x) * dx + (py - p1y) * dy) * invDot
      if (t > 1) {
        x = p2x
        y = p2y
      }
      else if (t > 0) {
        x += dx * t
        y += dy * t
      }
    }
    const ddx = px - x
    const ddy = py - y
    const sqDist = ddx * ddx + ddy * ddy
    if (sqDist > maxSqDist) {
      index = i
      maxSqDist = sqDist
    }
  }

  if (index >= 0) {
    markers[index] = 1
    if (index - first > 1)
      _simplifyDPStep(points, markers, sqTolerance, first, index)
    if (last - index > 1)
      _simplifyDPStep(points, markers, sqTolerance, index, last)
  }
}

function _reducePoints(points: Point[], sqTolerance: number): Point[] {
  const reducedPoints: Point[] = [points[0]]
  let prev = 0

  for (let i = 1; i < points.length; i++) {
    if (_sqDist(points[i], points[prev]) > sqTolerance) {
      reducedPoints.push(points[i])
      prev = i
    }
  }
  if (prev < points.length - 1)
  reducedPoints.push(points[points.length - 1])

  return reducedPoints
}

let _lastCode: number

// Cohen-Sutherland segment clipping.
export function clipSegment(a: Point, b: Point, bounds: Bounds, useLastCode?: boolean, round?: boolean): [Point, Point] | false {
  const minX = bounds.min.x
  const minY = bounds.min.y
  const maxX = bounds.max.x
  const maxY = bounds.max.y

  let ax = a.x
  let ay = a.y
  let bx = b.x
  let by = b.y

  let codeA: number
  if (useLastCode) {
    codeA = _lastCode
  }
  else {
    codeA = 0
    if (ax < minX)
      codeA |= 1
    else if (ax > maxX)
      codeA |= 2
    if (ay < minY)
      codeA |= 4
    else if (ay > maxY)
      codeA |= 8
  }

  let codeB = 0
  if (bx < minX)
    codeB |= 1
  else if (bx > maxX)
    codeB |= 2
  if (by < minY)
    codeB |= 4
  else if (by > maxY)
    codeB |= 8

  _lastCode = codeB

  let aChanged = false
  let bChanged = false

  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (!(codeA | codeB)) {
      return [
        aChanged ? new Point(ax, ay) : a,
        bChanged ? new Point(bx, by) : b,
      ]
    }

    if (codeA & codeB)
      return false

    const codeOut = codeA || codeB
    const dx = bx - ax
    const dy = by - ay
    let x = 0
    let y = 0

    if (codeOut & 8) {
      x = ax + dx * (maxY - ay) / dy
      y = maxY
    }
    else if (codeOut & 4) {
      x = ax + dx * (minY - ay) / dy
      y = minY
    }
    else if (codeOut & 2) {
      x = maxX
      y = ay + dy * (maxX - ax) / dx
    }
    else if (codeOut & 1) {
      x = minX
      y = ay + dy * (minX - ax) / dx
    }

    if (round) {
      x = Math.round(x)
      y = Math.round(y)
    }

    let newCode = 0
    if (x < minX)
      newCode |= 1
    else if (x > maxX)
      newCode |= 2
    if (y < minY)
      newCode |= 4
    else if (y > maxY)
      newCode |= 8

    if (codeOut === codeA) {
      ax = x
      ay = y
      codeA = newCode
      aChanged = true
    }
    else {
      bx = x
      by = y
      codeB = newCode
      bChanged = true
    }
  }
}

export function _getEdgeIntersection(a: Point, b: Point, code: number, bounds: Bounds, round?: boolean): Point {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const min = bounds.min
  const max = bounds.max
  let x = 0, y = 0

  if (code & 8) {
    x = a.x + dx * (max.y - a.y) / dy
    y = max.y
  }
  else if (code & 4) {
    x = a.x + dx * (min.y - a.y) / dy
    y = min.y
  }
  else if (code & 2) {
    x = max.x
    y = a.y + dy * (max.x - a.x) / dx
  }
  else if (code & 1) {
    x = min.x
    y = a.y + dy * (min.x - a.x) / dx
  }

  return new Point(x, y, round)
}

export function _getBitCode(p: Point, bounds: Bounds): number {
  let code = 0
  if (p.x < bounds.min.x)
  code |= 1
  else if (p.x > bounds.max.x)
  code |= 2
  if (p.y < bounds.min.y)
  code |= 4
  else if (p.y > bounds.max.y)
  code |= 8
  return code
}

function _sqDist(p1: Point, p2: Point): number {
  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  return dx * dx + dy * dy
}

export function _sqClosestPointOnSegment(p: Point, p1: Point, p2: Point, sqDist?: boolean): Point | number {
  let x = p1.x, y = p1.y
  let dx = p2.x - x, dy = p2.y - y
  const dot = dx * dx + dy * dy
  let t: number

  if (dot > 0) {
    t = ((p.x - x) * dx + (p.y - y) * dy) / dot
    if (t > 1) {
      x = p2.x
      y = p2.y
    }
    else if (t > 0) {
      x += dx * t
      y += dy * t
    }
  }

  dx = p.x - x
  dy = p.y - y

  return sqDist ? dx * dx + dy * dy : new Point(x, y)
}

export function isFlat(latlngs: any[]): boolean {
  return !Array.isArray(latlngs[0]) || (typeof latlngs[0][0] !== 'object' && typeof latlngs[0][0] !== 'undefined')
}

export function polylineCenter(latlngs: any[], crs: any): LatLng {
  if (!latlngs || latlngs.length === 0)
  throw new Error('latlngs not passed')

  if (!isFlat(latlngs)) {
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

  let halfDist = 0
  for (let i = 0; i < len - 1; i++) {
    halfDist += points[i].distanceTo(points[i + 1]) / 2
  }

  let center: Point | [number, number]
  if (halfDist === 0) {
    center = points[0]
  }
  else {
    let dist = 0
    center = points[0]
    for (let i = 0; i < len - 1; i++) {
      const p1 = points[i]
      const p2 = points[i + 1]
      const segDist = p1.distanceTo(p2)
      dist += segDist
      if (dist > halfDist) {
        const ratio = (dist - halfDist) / segDist
        center = [p2.x - ratio * (p2.x - p1.x), p2.y - ratio * (p2.y - p1.y)]
        break
      }
    }
  }

  const latlngCenter = crs.unproject(new Point(center as any))
  return new LatLng(latlngCenter.lat + centroidLatLng.lat, latlngCenter.lng + centroidLatLng.lng)
}
