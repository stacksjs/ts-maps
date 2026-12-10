/**
 * Which labels a 3D building stands in front of.
 *
 * Apple Maps hides a street name when the street is behind a tower, rather
 * than painting it across the tower's face. The test here is the one the eye
 * makes: follow the line of sight from the label's spot on the ground back to
 * the camera, and see whether it passes through a building on the way — below
 * its roof and above its base.
 *
 * It runs on the CPU, against the same footprints the building renderer
 * meshes, so there is nothing to read back from the GPU. Each source tile's
 * buildings are bucketed into a coarse grid, and a sight line only visits the
 * cells it crosses, and only as far as the tallest building in the tile could
 * still reach it.
 */

export type RingCoords = Float32Array | Float64Array

export interface Occluder {
  /** Outer ring, flat [x0, y0, x1, y1, …], in the source tile's pixels. */
  ring: RingCoords
  minX: number
  minY: number
  maxX: number
  maxY: number
  /** Metres. */
  top: number
  base: number
  /** Courtyards, as `ring` is. Seen through when picking; not by labels. */
  holes?: RingCoords[]
  /** The style layer that drew it, and the feature's place in its tile layer. */
  layer?: string
  feature?: number
  id?: number | string
}

/** A prism a sight line passes through, and how far along it. */
export interface PrismHit {
  /** Index into the tile's `buildings`. */
  index: number
  /**
   * Where the line leaves the prism on its way up to the camera, as a
   * fraction of its length from the ground: the larger, the nearer the eye.
   */
  t: number
}

const CELL = 64
/** Cells of margin around the tile, for buildings in its buffer. */
const MARGIN = 2

/** A source tile's buildings, bucketed for sight-line queries. */
export class OccluderIndex {
  buildings: Occluder[]
  cells: number[][]
  cols: number
  maxTop: number
  size: number
  /** Per building, the query that last looked at it — cheaper than a set. */
  stamps: Uint32Array
  query = 0

  constructor(buildings: Occluder[], size: number) {
    this.buildings = buildings
    this.size = size
    this.cols = Math.ceil(size / CELL) + MARGIN * 2
    this.cells = Array.from({ length: this.cols * this.cols }, () => [])
    this.maxTop = 0
    this.stamps = new Uint32Array(buildings.length)
    buildings.forEach((b, i) => {
      this.maxTop = Math.max(this.maxTop, b.top)
      const x0 = this._cell(b.minX)
      const x1 = this._cell(b.maxX)
      const y0 = this._cell(b.minY)
      const y1 = this._cell(b.maxY)
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++)
          this.cells[y * this.cols + x]!.push(i)
      }
    })
  }

  _cell(v: number): number {
    return Math.max(0, Math.min(this.cols - 1, Math.floor(v / CELL) + MARGIN))
  }

  /**
   * Does the sight line from (ax, ay) on the ground to (bx, by) at height
   * `rise` pass through a building? Everything in this tile's pixels, with
   * heights converted by `pxPerMetre`.
   */
  blocks(ax: number, ay: number, bx: number, by: number, rise: number, pxPerMetre: number): boolean {
    if (!this.buildings.length || rise <= 0)
      return false

    // Beyond the point where the line has climbed past the tallest roof here,
    // nothing in this tile can be in the way.
    const reach = Math.min(1, (this.maxTop * pxPerMetre) / rise)
    const ex = ax + (bx - ax) * reach
    const ey = ay + (by - ay) * reach
    const lo = -MARGIN * CELL
    const hi = this.size + MARGIN * CELL
    const minX = ax < ex ? ax : ex
    const maxX = ax > ex ? ax : ex
    const minY = ay < ey ? ay : ey
    const maxY = ay > ey ? ay : ey
    if (maxX < lo || minX > hi || maxY < lo || minY > hi)
      return false

    const length = Math.hypot(ex - ax, ey - ay)
    const steps = Math.max(1, Math.ceil(length / (CELL / 2)))
    const invSteps = 1 / steps
    const stepDx = (ex - ax) * invSteps
    const stepDy = (ey - ay) * invSteps
    const stamp = ++this.query
    const stamps = this.stamps
    const buildings = this.buildings
    const cells = this.cells
    const cols = this.cols
    const maxCol = cols - 1
    let lastCellIdx = -1
    for (let s = 0; s <= steps; s++) {
      const x = ax + stepDx * s
      const y = ay + stepDy * s
      if (x < lo || x > hi || y < lo || y > hi)
        continue
      let cx = Math.floor(x / CELL) + MARGIN
      if (cx < 0) cx = 0
      else if (cx > maxCol) cx = maxCol
      let cy = Math.floor(y / CELL) + MARGIN
      if (cy < 0) cy = 0
      else if (cy > maxCol) cy = maxCol
      const cellIdx = cy * cols + cx
      if (cellIdx === lastCellIdx)
        continue
      lastCellIdx = cellIdx
      const bucket = cells[cellIdx]!
      for (let bi = 0; bi < bucket.length; bi++) {
        const i = bucket[bi]!
        if (stamps[i] === stamp)
          continue
        stamps[i] = stamp
        const b = buildings[i]!
        if (maxX < b.minX || minX > b.maxX || maxY < b.minY || minY > b.maxY)
          continue
        const entry = segmentEntry(b.ring, ax, ay, bx, by)
        // A label on the building itself — its name, say — is not hidden by
        // it.
        if (entry === null || entry <= 0)
          continue
        const height = entry * rise
        if (height < b.top * pxPerMetre && height >= b.base * pxPerMetre)
          return true
      }
    }
    return false
  }

  /**
   * Every prism the sight line passes through, from (ax, ay) on the ground up
   * to (bx, by) at height `rise` — the line of a pointer on screen, which is
   * how a prism is picked by the face it shows rather than by the ground
   * under the cursor. Units as `blocks`.
   *
   * Unordered. A caller wanting what the pointer is on takes the largest `t`:
   * the prism the line is last inside before it reaches the eye.
   */
  pick(ax: number, ay: number, bx: number, by: number, rise: number, pxPerMetre: number): PrismHit[] {
    const hits: PrismHit[] = []
    if (!this.buildings.length || rise <= 0)
      return hits

    // Past the height of the tallest roof here the line is over everything.
    const reach = Math.min(1, (this.maxTop * pxPerMetre) / rise)
    const ex = ax + (bx - ax) * reach
    const ey = ay + (by - ay) * reach
    const lo = -MARGIN * CELL
    const hi = this.size + MARGIN * CELL
    const minX = Math.min(ax, ex)
    const maxX = Math.max(ax, ex)
    const minY = Math.min(ay, ey)
    const maxY = Math.max(ay, ey)
    if (maxX < lo || minX > hi || maxY < lo || minY > hi)
      return hits

    // Every cell the line's box covers, less those the line itself misses.
    // Sampling along it, as `blocks` does, can step over the corner of a
    // cell — harmless for a label, which is tested again next frame, but a
    // pick is asked once.
    const stamp = ++this.query
    const stamps = this.stamps
    const buildings = this.buildings
    const cells = this.cells
    const cols = this.cols
    const invRise = pxPerMetre / rise
    const x0 = this._cell(minX)
    const x1 = this._cell(maxX)
    const y0 = this._cell(minY)
    const y1 = this._cell(maxY)
    const last = cols - 1
    for (let cy = y0; cy <= y1; cy++) {
      const rowOff = cy * cols
      const cyLo = (cy - MARGIN) * CELL
      const cyHi = cyLo + CELL
      const edgeY = cy === 0 || cy === last
      for (let cx = x0; cx <= x1; cx++) {
        // An edge cell stands for everything beyond it too.
        if (!edgeY && cx !== 0 && cx !== last) {
          const cxLo = (cx - MARGIN) * CELL
          if (!segmentTouchesBox(ax, ay, ex, ey, cxLo, cyLo, cxLo + CELL, cyHi))
            continue
        }
        const bucket = cells[rowOff + cx]!
        for (let bi = 0; bi < bucket.length; bi++) {
          const i = bucket[bi]!
          if (stamps[i] === stamp)
            continue
          stamps[i] = stamp
          const b = buildings[i]!
          if (maxX < b.minX || minX > b.maxX || maxY < b.minY || minY > b.maxY)
            continue
          const t = prismExit(b, ax, ay, bx, by, b.base * invRise, b.top * invRise)
          if (t !== null)
            hits.push({ index: i, t })
        }
      }
    }
    return hits
  }
}

/** Whether the segment a–b touches the axis-aligned box. */
function segmentTouchesBox(ax: number, ay: number, bx: number, by: number, x0: number, y0: number, x1: number, y1: number): boolean {
  // Liang–Barsky: clip the segment's parameter against each side in turn (zero allocations).
  let from = 0
  let to = 1
  const dx = bx - ax
  const dy = by - ay

  // Left: p = -dx, q = ax - x0
  if (dx === 0) {
    if (ax < x0 || ax > x1) return false
  }
  else {
    let r = (x0 - ax) / dx
    if (dx > 0) {
      if (r > from) from = r
    }
    else {
      if (r < to) to = r
    }
    if (from > to) return false
    r = (x1 - ax) / dx
    if (dx < 0) {
      if (r > from) from = r
    }
    else {
      if (r < to) to = r
    }
    if (from > to) return false
  }

  // Bottom/Top: p = -dy, q = ay - y0; p = dy, q = y1 - ay
  if (dy === 0) {
    if (ay < y0 || ay > y1) return false
  }
  else {
    let r = (y0 - ay) / dy
    if (dy > 0) {
      if (r > from) from = r
    }
    else {
      if (r < to) to = r
    }
    if (from > to) return false
    r = (y1 - ay) / dy
    if (dy < 0) {
      if (r > from) from = r
    }
    else {
      if (r < to) to = r
    }
    if (from > to) return false
  }
  return true
}

/**
 * Where the sight line from a (on the ground) to b (the eye) is last inside
 * the prism, as a fraction of its length, or null if it never is.
 *
 * The line is inside the footprint over some stretches of its length —
 * between crossings of the outer ring and of any courtyard — and at the
 * prism's height over one: between `low` and `high`, the fractions at which
 * it has climbed to the base and to the roof. Where a stretch of each
 * overlap, the line is in the prism; the top of the overlap is where it
 * comes out, through a wall or through the roof.
 */
// Reusable scratch array for ray-ring crossings inside `prismExit`.
const PRISM_CROSSINGS: number[] = []

function scanRingCrossings(ring: RingCoords, ax: number, ay: number, dx: number, dy: number, inside: boolean): boolean {
  const n = ring.length >> 1
  let j = n - 1
  for (let i = 0; i < n; j = i++) {
    const px = ring[j * 2]!
    const py = ring[j * 2 + 1]!
    const qx = ring[i * 2]!
    const qy = ring[i * 2 + 1]!
    // Even–odd over every ring: inside the outline and in no courtyard.
    if ((qy > ay) !== (py > ay) && ax < ((px - qx) * (ay - qy)) / (py - qy) + qx)
      inside = !inside
    const ex = qx - px
    const ey = qy - py
    const denom = dx * ey - dy * ex
    if (denom === 0)
      continue
    const invDenom = 1 / denom
    const apx = px - ax
    const apy = py - ay
    const t = (apx * ey - apy * ex) * invDenom
    if (t > 0 && t <= 1) {
      const u = (apx * dy - apy * dx) * invDenom
      // Half-open along the edge, so a crossing at a shared corner counts once.
      if (u >= 0 && u < 1)
        PRISM_CROSSINGS.push(t)
    }
  }
  return inside
}

function prismExit(b: Occluder, ax: number, ay: number, bx: number, by: number, low: number, high: number): number | null {
  PRISM_CROSSINGS.length = 0
  const dx = bx - ax
  const dy = by - ay
  let inside = scanRingCrossings(b.ring, ax, ay, dx, dy, false)
  const holes = b.holes
  if (holes) {
    for (let hi = 0; hi < holes.length; hi++)
      inside = scanRingCrossings(holes[hi]!, ax, ay, dx, dy, inside)
  }

  const cLen = PRISM_CROSSINGS.length
  if (cLen === 0 && !inside)
    return null
  if (cLen === 2) {
    if (PRISM_CROSSINGS[0]! > PRISM_CROSSINGS[1]!) {
      const tmp = PRISM_CROSSINGS[0]!
      PRISM_CROSSINGS[0] = PRISM_CROSSINGS[1]!
      PRISM_CROSSINGS[1] = tmp
    }
  }
  else if (cLen > 2) {
    // Insertion sort is faster than Array.prototype.sort for tiny crossing counts.
    for (let i = 1; i < cLen; i++) {
      const key = PRISM_CROSSINGS[i]!
      let j = i - 1
      while (j >= 0 && PRISM_CROSSINGS[j]! > key) {
        PRISM_CROSSINGS[j + 1] = PRISM_CROSSINGS[j]!
        j--
      }
      PRISM_CROSSINGS[j + 1] = key
    }
  }

  let exit: number | null = null
  let entered: number | null = inside ? 0 : null
  for (let i = 0; i < cLen; i++) {
    const t = PRISM_CROSSINGS[i]!
    if (entered === null) {
      entered = t
    }
    else {
      const top = t < high ? t : high
      const bot = entered > low ? entered : low
      if (bot <= top && (exit === null || top > exit))
        exit = top
      entered = null
    }
  }
  if (entered !== null) {
    const top = high < 1 ? high : 1
    const bot = entered > low ? entered : low
    if (bot <= top && (exit === null || top > exit))
      exit = top
  }
  return exit
}

/**
 * Where the segment from a to b first enters the polygon, as a fraction of
 * its length: 0 if a is inside, null if it never enters.
 */
export function segmentEntry(ring: RingCoords, ax: number, ay: number, bx: number, by: number): number | null {
  const n = ring.length / 2
  if (n < 3)
    return null
  let inside = false
  let first = Infinity
  const dx = bx - ax
  const dy = by - ay
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const px = ring[j * 2]!
    const py = ring[j * 2 + 1]!
    const qx = ring[i * 2]!
    const qy = ring[i * 2 + 1]!
    // Point in polygon, for a itself.
    if ((qy > ay) !== (py > ay) && ax < ((px - qx) * (ay - qy)) / (py - qy) + qx)
      inside = !inside
    // Segment against this edge.
    const ex = qx - px
    const ey = qy - py
    const denom = dx * ey - dy * ex
    if (denom === 0)
      continue
    const t = ((px - ax) * ey - (py - ay) * ex) / denom
    const u = ((px - ax) * dy - (py - ay) * dx) / denom
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && t < first)
      first = t
  }
  if (inside)
    return 0
  return Number.isFinite(first) ? first : null
}

export interface OcclusionSource {
  index: OccluderIndex
  /** Tile pixels to layer pixels: layer = tile·scale + origin. */
  scale: number
  origin: [number, number]
  /** Pixels per metre, at the map's zoom and this tile's latitude. */
  pxPerMetre: number
}

/**
 * Whether a point on the ground, in layer pixels, is hidden from a camera
 * standing at `camera` (ground position, layer pixels) and `rise` pixels up.
 */
export function occluded(sources: OcclusionSource[], point: { x: number, y: number }, camera: { x: number, y: number }, rise: number): boolean {
  for (let i = 0; i < sources.length; i++) {
    const source = sources[i]!
    const invScale = 1 / source.scale
    const ox = source.origin[0]
    const oy = source.origin[1]
    const ax = (point.x - ox) * invScale
    const ay = (point.y - oy) * invScale
    const bx = (camera.x - ox) * invScale
    const by = (camera.y - oy) * invScale
    // Heights in tile pixels, which run `scale` times smaller than layer ones.
    if (source.index.blocks(ax, ay, bx, by, rise * invScale, source.pxPerMetre * invScale))
      return true
  }
  return false
}
