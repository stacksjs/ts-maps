// CollisionIndex — sparse spatial hash for symbol placement.
//
// Boxes are bucketed into every cell they overlap; `tryInsert` rejects when a
// colliding neighbour has priority >= the new box's.
//
// The grid is sparse and unbounded rather than a fixed cols×rows array, which
// is what lets one index span the whole viewport instead of a single tile.
// A per-tile index cannot see across a tile seam, so two halves of the same
// street name, or two towns either side of an edge, would each place happily
// and then overlap on screen. Callers now insert in world-pixel coordinates
// and share one index across every tile at a zoom level.
//
// Because tiles are drawn, discarded on pan, and drawn again, every box may
// carry an `owner` — the tile that placed it. `removeOwner` drops that tile's
// boxes before it redraws, so a tile never collides with the ghosts of its own
// previous placement.

export interface CollisionBox {
  minX: number
  minY: number
  maxX: number
  maxY: number
  priority?: number
  /** Whoever placed this box, for eviction. Usually a tile key. */
  owner?: string
}

export interface CollisionIndexOptions {
  /** Grid cell size in the same units as the boxes. Default 64. */
  cellSize?: number
  /** Accepted and ignored; the grid sizes itself. */
  width?: number
  height?: number
}

export class CollisionIndex {
  private _invCellSize: number
  private _cells: Map<number, CollisionBox[]>
  private _ownerCells: Map<string, Set<number>>

  constructor(opts?: CollisionIndexOptions) {
    this._invCellSize = 1 / (opts?.cellSize ?? 64)
    this._cells = new Map()
    this._ownerCells = new Map()
  }

  /**
   * Would this box be rejected, without claiming any space for it?
   *
   * What `icon-ignore-placement` needs: draw only if the spot is free, but
   * leave it free for whatever comes next.
   */
  hits(box: CollisionBox): boolean {
    const inv = this._invCellSize
    const minX = box.minX
    const minY = box.minY
    const maxX = box.maxX
    const maxY = box.maxY
    const prio = box.priority
    const x0 = clampCell(minX, inv)
    const y0 = clampCell(minY, inv)
    const x1 = clampCell(maxX, inv)
    const y1 = clampCell(maxY, inv)
    const cells = this._cells
    for (let cy = y0; cy <= y1; cy++) {
      const yKey = cy + CELL_BIAS
      for (let cx = x0; cx <= x1; cx++) {
        const bucket = cells.get((cx + CELL_BIAS) * CELL_STRIDE + yKey)
        if (!bucket)
          continue
        for (let i = 0; i < bucket.length; i++) {
          const other = bucket[i]!
          if (maxX < other.minX || minX > other.maxX || maxY < other.minY || minY > other.maxY)
            continue
          const otherPrio = other.priority
          if (otherPrio === undefined || prio === undefined || otherPrio >= prio)
            return true
        }
      }
    }
    return false
  }

  tryInsert(box: CollisionBox): boolean {
    const inv = this._invCellSize
    const minX = box.minX
    const minY = box.minY
    const maxX = box.maxX
    const maxY = box.maxY
    const prio = box.priority
    const x0 = clampCell(minX, inv)
    const y0 = clampCell(minY, inv)
    const x1 = clampCell(maxX, inv)
    const y1 = clampCell(maxY, inv)
    const cells = this._cells
    for (let cy = y0; cy <= y1; cy++) {
      const yKey = cy + CELL_BIAS
      for (let cx = x0; cx <= x1; cx++) {
        const bucket = cells.get((cx + CELL_BIAS) * CELL_STRIDE + yKey)
        if (!bucket)
          continue
        for (let i = 0; i < bucket.length; i++) {
          const other = bucket[i]!
          if (maxX < other.minX || minX > other.maxX || maxY < other.minY || minY > other.maxY)
            continue
          // Undefined priority on either side → conservative reject. Otherwise
          // the existing (higher-or-equal priority) symbol wins.
          const otherPrio = other.priority
          if (otherPrio === undefined || prio === undefined || otherPrio >= prio)
            return false
        }
      }
    }
    this._insertBucketed(box, x0, y0, x1, y1)
    return true
  }

  insert(box: CollisionBox): void {
    const inv = this._invCellSize
    this._insertBucketed(
      box,
      clampCell(box.minX, inv),
      clampCell(box.minY, inv),
      clampCell(box.maxX, inv),
      clampCell(box.maxY, inv),
    )
  }

  /** Drop every box placed by `owner`. */
  removeOwner(owner: string): void {
    const cells = this._ownerCells.get(owner)
    if (!cells)
      return
    const map = this._cells
    for (const key of cells) {
      const bucket = map.get(key)
      if (!bucket)
        continue
      // In-place compaction avoids allocating a new bucket array per cell.
      let write = 0
      for (let i = 0; i < bucket.length; i++) {
        const box = bucket[i]!
        if (box.owner !== owner)
          bucket[write++] = box
      }
      if (write > 0)
        bucket.length = write
      else
        map.delete(key)
    }
    this._ownerCells.delete(owner)
  }

  clear(): void {
    this._cells.clear()
    this._ownerCells.clear()
  }

  /** Number of boxes currently placed. Diagnostics and tests. */
  get size(): number {
    const seen = new Set<CollisionBox>()
    for (const bucket of this._cells.values()) {
      for (const box of bucket)
        seen.add(box)
    }
    return seen.size
  }

  private _insertBucketed(box: CollisionBox, x0: number, y0: number, x1: number, y1: number): void {
    let ownerCells: Set<number> | undefined
    if (box.owner !== undefined) {
      ownerCells = this._ownerCells.get(box.owner)
      if (!ownerCells) {
        ownerCells = new Set()
        this._ownerCells.set(box.owner, ownerCells)
      }
    }

    const cells = this._cells
    for (let cy = y0; cy <= y1; cy++) {
      const yKey = cy + CELL_BIAS
      for (let cx = x0; cx <= x1; cx++) {
        const key = (cx + CELL_BIAS) * CELL_STRIDE + yKey
        const bucket = cells.get(key)
        if (bucket)
          bucket.push(box)
        else
          cells.set(key, [box])
        ownerCells?.add(key)
      }
    }
  }
}

// Clamp cell coordinates so degenerate/behind-camera boxes never iterate huge ranges.
function clampCell(n: number, invCellSize: number): number {
  if (!Number.isFinite(n))
    return 0
  const v = Math.floor(n * invCellSize)
  return v < -1000 ? -1000 : v > 1000 ? 1000 : v
}

// Pack 2D cell coordinates into a single exact integer (zero string allocation).
const CELL_BIAS = 1 << 24
const CELL_STRIDE = 1 << 25
