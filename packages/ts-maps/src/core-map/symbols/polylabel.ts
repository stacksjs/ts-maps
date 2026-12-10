/**
 * Where a polygon's label goes: its pole of inaccessibility, the point inside
 * it furthest from any edge — Mapbox's choice, and its algorithm (polylabel).
 * A centroid can fall outside an L-shaped room or a horseshoe of a building;
 * this never does, and sits where the name has the most room.
 */

interface XY {
  x: number
  y: number
}

/** Signed area, positive for a clockwise ring in y-down tile space. */
function area(ring: XY[]): number {
  let sum = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    sum += (ring[j].x - ring[i].x) * (ring[i].y + ring[j].y)
  return sum / 2
}

/** Distance from a point to a polygon's edges: negative outside. */
function signedDistance(x: number, y: number, polygon: XY[][]): number {
  let inside = false
  let best = Infinity
  for (let ri = 0; ri < polygon.length; ri++) {
    const ring = polygon[ri]!
    const len = ring.length
    for (let i = 0, j = len - 1; i < len; j = i++) {
      const a = ring[i]!
      const b = ring[j]!
      const ax = a.x
      const ay = a.y
      const bx = b.x
      const by = b.y
      if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax)
        inside = !inside
      let px = ax
      let py = ay
      let dx = bx - px
      let dy = by - py
      const dot = dx * dx + dy * dy
      if (dot !== 0) {
        const t = ((x - px) * dx + (y - py) * dy) / dot
        if (t > 1) {
          px = bx
          py = by
        }
        else if (t > 0) {
          px += dx * t
          py += dy * t
        }
      }
      dx = x - px
      dy = y - py
      const dSq = dx * dx + dy * dy
      if (dSq < best)
        best = dSq
    }
  }
  return (inside ? 1 : -1) * Math.sqrt(best)
}

interface Cell {
  x: number
  y: number
  h: number
  d: number
  max: number
}

function cell(x: number, y: number, h: number, polygon: XY[][]): Cell {
  const d = signedDistance(x, y, polygon)
  return { x, y, h, d, max: d + h * Math.SQRT2 }
}

function centroidCell(polygon: XY[][]): Cell {
  let areaSum = 0
  let x = 0
  let y = 0
  const ring = polygon[0]!
  const len = ring.length
  for (let i = 0, j = len - 1; i < len; j = i++) {
    const a = ring[i]!
    const b = ring[j]!
    const f = a.x * b.y - b.x * a.y
    x += (a.x + b.x) * f
    y += (a.y + b.y) * f
    areaSum += f * 3
  }
  if (areaSum === 0)
    return cell(ring[0]!.x, ring[0]!.y, 0, polygon)
  return cell(x / areaSum, y / areaSum, 0, polygon)
}

function heapPush(heap: Cell[], item: Cell): void {
  let i = heap.length
  heap.push(item)
  while (i > 0) {
    const parent = (i - 1) >> 1
    if (heap[parent]!.max >= item.max)
      break
    heap[i] = heap[parent]!
    i = parent
  }
  heap[i] = item
}

function heapPop(heap: Cell[]): Cell {
  const top = heap[0]!
  const last = heap.pop()!
  const len = heap.length
  if (len > 0) {
    let i = 0
    while (true) {
      const left = (i << 1) + 1
      if (left >= len)
        break
      const right = left + 1
      let largest = left
      if (right < len && heap[right]!.max > heap[left]!.max)
        largest = right
      if (last.max >= heap[largest]!.max)
        break
      heap[i] = heap[largest]!
      i = largest
    }
    heap[i] = last
  }
  return top
}

/** The pole of inaccessibility of one polygon (outer ring, then holes), to within `precision`. */
export function poleOfInaccessibility(polygon: XY[][], precision: number = 1): XY {
  const outer = polygon[0]!
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < outer.length; i++) {
    const p = outer[i]!
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  const width = maxX - minX
  const height = maxY - minY
  const size = Math.min(width, height)
  if (size === 0)
    return { x: minX, y: minY }

  // Seed with both polygon centroid and bbox center (standard polylabel heuristic).
  let best = centroidCell(polygon)
  const bboxCell = cell(minX + width / 2, minY + height / 2, 0, polygon)
  if (bboxCell.d > best.d)
    best = bboxCell

  // Binary max-heap ordered by cell.max.
  const queue: Cell[] = []
  const h = size / 2
  for (let x = minX; x < maxX; x += size) {
    for (let y = minY; y < maxY; y += size) {
      const c = cell(x + h, y + h, h, polygon)
      if (c.d > best.d)
        best = c
      if (c.max - best.d > precision)
        heapPush(queue, c)
    }
  }

  for (let i = 0; i < 500 && queue.length; i++) {
    const c = heapPop(queue)
    if (c.d > best.d)
      best = c
    // Max-heap: once the top cell cannot improve past precision, no remaining cell can either.
    if (c.max - best.d <= precision)
      break
    const half = c.h / 2
    const c1 = cell(c.x - half, c.y - half, half, polygon)
    if (c1.d > best.d) best = c1
    if (c1.max - best.d > precision) heapPush(queue, c1)
    const c2 = cell(c.x + half, c.y - half, half, polygon)
    if (c2.d > best.d) best = c2
    if (c2.max - best.d > precision) heapPush(queue, c2)
    const c3 = cell(c.x - half, c.y + half, half, polygon)
    if (c3.d > best.d) best = c3
    if (c3.max - best.d > precision) heapPush(queue, c3)
    const c4 = cell(c.x + half, c.y + half, half, polygon)
    if (c4.d > best.d) best = c4
    if (c4.max - best.d > precision) heapPush(queue, c4)
  }
  return { x: best.x, y: best.y }
}

/**
 * One label point per polygon in a tile feature's rings: each outer ring with
 * the holes that follow it, as vector tiles lay them out. Each comes with its
 * polygon's area, so of the pieces a tile edge cuts a polygon into, the
 * biggest can carry the name.
 */
export function polygonLabelPoints(rings: XY[][], precision: number = 1): Array<XY & { area: number }> {
  const polygons: XY[][][] = []
  const areas: number[] = []
  let sign = 0
  for (const ring of rings) {
    const a = area(ring)
    if (a === 0)
      continue
    // The first ring's winding is the outer one's.
    if (!sign)
      sign = Math.sign(a)
    if (Math.sign(a) === sign) {
      polygons.push([ring])
      areas.push(Math.abs(a))
    }
    else {
      polygons[polygons.length - 1]?.push(ring)
    }
  }
  return polygons.map((p, idx) => ({ ...poleOfInaccessibility(p, precision), area: areas[idx]! }))
}
