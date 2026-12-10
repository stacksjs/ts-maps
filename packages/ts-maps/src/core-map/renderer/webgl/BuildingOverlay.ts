import type { Roof } from './roofs'
import { earcut } from '../../geometry/earcut'
import { writePitchedBuilding } from './roofs'

/**
 * 3D buildings, drawn the way Apple Maps draws them: real boxes seen through
 * the map's own camera, lit from one side, standing up off the ground as the
 * map tilts.
 *
 * `fill-extrusion` used to be drawn into each tile's own canvas — flat in
 * Canvas2D, and through an orthographic camera in WebGL. Either way the
 * result was a picture on the ground: tilt the map and the tile tilts with
 * the building painted on it. Real depth needs the real camera, so buildings
 * are drawn here instead, into one viewport-sized WebGL canvas above the
 * tiles and under the labels, with a projection that is — term for term — the
 * one `latLngToContainerPoint` uses, so a building's footprint sits exactly on
 * the ground it came from.
 *
 * Geometry is built once per tile (see `buildBuildingMesh`) and uploaded once;
 * a frame is a matrix per tile and a draw call.
 */

export interface BuildingFootprint {
  /** Rings in the tile's own pixels, as the tile draws them. */
  rings: Array<Array<{ x: number, y: number }>>
  /** Metres. */
  height: number
  /** Metres. */
  base: number
  /** 0–1 components. */
  color: [number, number, number, number]
  /** A pitched roof, from `roof:shape`; left out, the roof is flat. */
  roof?: Roof
}

/**
 * Bytes per vertex. Position and height are floats; the rest fits in bytes —
 * the wall normal (roofs have none), how far up the wall the vertex is, and
 * the colour — which keeps a downtown's worth of buildings to a fifth of the
 * memory eleven floats a vertex took.
 *
 *   0  x (f32)   4  y (f32)   8  height, metres (f32)
 *   12 nx (i8)   13 ny (i8)   14 t: 0 foot, 255 top (u8)
 *   16 r, g, b, a (u8)
 */
export const BUILDING_STRIDE = 20

/** A tile's building geometry, ready to upload. */
export interface BuildingMesh {
  data: ArrayBuffer
  /** Vertices, three per triangle. */
  count: number
  /**
   * Where each footprint's vertices are, as `[first, count]` pairs in the
   * order the footprints were given — count 0 for one that made no prism.
   * With it one prism can be recoloured or re-raised where it lies (see
   * `patchPrism`) instead of the whole tile being meshed again.
   */
  ranges?: Uint32Array
  /** Per footprint, 1 where the roof is pitched: its heights are not just top and bottom. */
  pitched?: Uint8Array
}

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1

interface MeshBufferViews {
  f32: Float32Array
  u8: Uint8Array
  u32: Uint32Array
}

const _meshViews = new WeakMap<ArrayBuffer, MeshBufferViews>()

function getMeshViews(data: ArrayBuffer): MeshBufferViews {
  let views = _meshViews.get(data)
  if (!views) {
    views = {
      f32: new Float32Array(data),
      u8: new Uint8Array(data),
      u32: new Uint32Array(data),
    }
    _meshViews.set(data, views)
  }
  return views
}

/**
 * Give the prism at `[first, first + count)` a new colour and new heights,
 * in place. Only for flat-roofed prisms, whose every vertex is at the top or
 * at the bottom — which its `t` byte says.
 */
export function patchPrism(mesh: BuildingMesh, first: number, count: number, top: number, bottom: number, color: [number, number, number, number]): void {
  if (count <= 0)
    return
  const views = getMeshViews(mesh.data)
  const f32 = views.f32
  const r = Math.max(0, Math.min(255, Math.round(color[0] * 255)))
  const g = Math.max(0, Math.min(255, Math.round(color[1] * 255)))
  const b = Math.max(0, Math.min(255, Math.round(color[2] * 255)))
  const a = Math.max(0, Math.min(255, Math.round(color[3] * 255)))
  if (IS_LITTLE_ENDIAN) {
    const u32 = views.u32
    const rgbaU32 = (r | (g << 8) | (b << 16) | (a << 24)) >>> 0
    const endF = (first + count) * 5
    for (let f = first * 5; f < endF; f += 5) {
      f32[f + 2] = (u32[f + 3]! & 0x00FF0000) !== 0 ? top : bottom
      u32[f + 4] = rgbaU32
    }
    return
  }
  const u8 = views.u8
  const end = first + count
  for (let i = first; i < end; i++) {
    const o = i * BUILDING_STRIDE
    f32[(o >> 2) + 2] = u8[o + 14]! ? top : bottom
    u8[o + 16] = r
    u8[o + 17] = g
    u8[o + 18] = b
    u8[o + 19] = a
  }
}

/** Read one vertex back out of a mesh, for tests and debugging. */
export function readBuildingVertex(mesh: BuildingMesh, i: number): { x: number, y: number, height: number, nx: number, ny: number, t: number, color: [number, number, number, number] } {
  const view = new DataView(mesh.data, i * BUILDING_STRIDE, BUILDING_STRIDE)
  return {
    x: view.getFloat32(0, true),
    y: view.getFloat32(4, true),
    height: view.getFloat32(8, true),
    nx: view.getInt8(12) / 127,
    ny: view.getInt8(13) / 127,
    t: view.getUint8(14) / 255,
    color: [view.getUint8(16) / 255, view.getUint8(17) / 255, view.getUint8(18) / 255, view.getUint8(19) / 255],
  }
}

/**
 * Triangles for a tile's buildings: a roof per polygon and a wall per edge.
 *
 * Rings are grouped into polygons by winding — each outer ring and the holes
 * after it — so a courtyard stays open and a multipolygon does not fuse into
 * one slab. Wall normals come from the edge direction; with spec-conforming
 * winding that faces them outwards from the building, holes included.
 *
 * Walls along the tile's own clipping are left out. A building crossing the
 * tile edge is cut there, and the cut would otherwise show as a wall standing
 * in the middle of the building, drawn over its neighbour tile's half.
 */
export function buildBuildingMesh(buildings: BuildingFootprint[], tileSize: number, metresPerPixel: number = 1): BuildingMesh {
  // Written straight into the packed layout, growing as needed: a dense
  // downtown tile is a couple of hundred thousand vertices, and going through
  // an array of numbers first more than doubled the time to build it.
  let points = 0
  for (let bi = 0; bi < buildings.length; bi++) {
    const rings = buildings[bi]!.rings
    for (let ri = 0; ri < rings.length; ri++)
      points += rings[ri]!.length
  }
  const out = new MeshWriter(Math.max(64, points * 7))

  const ranges = new Uint32Array(buildings.length * 2)
  const pitched = new Uint8Array(buildings.length)
  // Reused scratch buffers for earcut on complex/holed polygons (>4 vertices).
  const flat: number[] = []
  const holes: number[] = []

  const emitFlatRoofAndWalls = (
    polygon: Array<Array<{ x: number, y: number }>>,
    top: number,
    bottom: number,
    flip: number,
  ): void => {
    // --- Roof ---
    if (polygon.length === 1) {
      const ring = polygon[0]!
      let vLen = ring.length
      if (vLen > 1 && ring[vLen - 1]!.x === ring[0]!.x && ring[vLen - 1]!.y === ring[0]!.y)
        vLen--
      if (vLen === 3) {
        const p0 = ring[0]!
        const p1 = ring[1]!
        const p2 = ring[2]!
        out.roofTri(p0.x, p0.y, p1.x, p1.y, p2.x, p2.y, top)
      }
      else if (vLen === 4) {
        const p0 = ring[0]!
        const p1 = ring[1]!
        const p2 = ring[2]!
        const p3 = ring[3]!
        const c0 = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x)
        const c1 = (p2.x - p1.x) * (p3.y - p2.y) - (p2.y - p1.y) * (p3.x - p2.x)
        const c2 = (p3.x - p2.x) * (p0.y - p3.y) - (p3.y - p2.y) * (p0.x - p3.x)
        const c3 = (p0.x - p3.x) * (p1.y - p0.y) - (p0.y - p3.y) * (p1.x - p0.x)
        if ((c0 >= 0 && c1 >= 0 && c2 >= 0 && c3 >= 0) || (c0 <= 0 && c1 <= 0 && c2 <= 0 && c3 <= 0)) {
          out.roofQuad(p0.x, p0.y, p1.x, p1.y, p2.x, p2.y, p3.x, p3.y, top)
        }
        else {
          flat.length = 0
          flat.push(p0.x, p0.y, p1.x, p1.y, p2.x, p2.y, p3.x, p3.y)
          const indices = earcut(flat, undefined, 2)
          out.ensure(indices.length)
          for (let ii = 0; ii < indices.length; ii++) {
            const idx = indices[ii]! * 2
            out.vertexUnchecked(flat[idx]!, flat[idx + 1]!, top, 0, 0, 255)
          }
        }
      }
      else {
        flat.length = 0
        for (let pi = 0; pi < vLen; pi++) {
          const pt = ring[pi]!
          flat.push(pt.x, pt.y)
        }
        const indices = earcut(flat, undefined, 2)
        out.ensure(indices.length)
        for (let ii = 0; ii < indices.length; ii++) {
          const idx = indices[ii]! * 2
          out.vertexUnchecked(flat[idx]!, flat[idx + 1]!, top, 0, 0, 255)
        }
      }
    }
    else {
      flat.length = 0
      holes.length = 0
      for (let i = 0; i < polygon.length; i++) {
        if (i > 0)
          holes.push(flat.length >> 1)
        const r = polygon[i]!
        for (let pi = 0; pi < r.length; pi++) {
          const pt = r[pi]!
          flat.push(pt.x, pt.y)
        }
      }
      const indices = earcut(flat, holes, 2)
      out.ensure(indices.length)
      for (let ii = 0; ii < indices.length; ii++) {
        const idx = indices[ii]! * 2
        out.vertexUnchecked(flat[idx]!, flat[idx + 1]!, top, 0, 0, 255)
      }
    }

    // --- Walls ---
    for (let ri = 0; ri < polygon.length; ri++) {
      const ring = polygon[ri]!
      const rLen = ring.length
      for (let i = 0; i < rLen; i++) {
        const p = ring[i]!
        const q = ring[i + 1 < rLen ? i + 1 : 0]!
        const px = p.x
        const py = p.y
        const qx = q.x
        const qy = q.y
        if ((px <= 0 && qx <= 0) || (py <= 0 && qy <= 0) || (px >= tileSize && qx >= tileSize) || (py >= tileSize && qy >= tileSize))
          continue
        const dx = qx - px
        const dy = qy - py
        const lenSq = dx * dx + dy * dy
        if (lenSq === 0)
          continue
        const invLen = flip / Math.sqrt(lenSq)
        const nx = Math.round(dy * invLen)
        const ny = Math.round(-dx * invLen)
        out.wallQuad(px, py, qx, qy, bottom, top, nx, ny)
      }
    }
  }

  // Reusable single-ring polygon container for the 95%+ common case (no holes, 1 ring).
  const singlePoly: [Array<{ x: number, y: number }>] = [[]]

  for (let nth = 0; nth < buildings.length; nth++) {
    const building = buildings[nth]!
    if (!(building.height > building.base))
      continue
    const rings = building.rings
    if (rings.length === 0)
      continue
    const first = out.count
    out.color(building.color)
    const top = building.height
    const bottom = building.base

    // Fast path for single-ring buildings (skips groupPolygons array allocations).
    if (rings.length === 1) {
      const ring = rings[0]!
      if (ring.length < 3)
        continue
      const area = ringArea(ring)
      if (area === 0)
        continue
      if (building.roof) {
        let insideTile = true
        for (let i = 0; i < ring.length; i++) {
          const pt = ring[i]!
          if (pt.x <= 0 || pt.y <= 0 || pt.x >= tileSize || pt.y >= tileSize) {
            insideTile = false
            break
          }
        }
        if (insideTile && writePitchedBuilding(out, ring, building.roof, top, bottom, metresPerPixel)) {
          pitched[nth] = 1
          ranges[nth * 2] = first
          ranges[nth * 2 + 1] = out.count - first
          continue
        }
      }
      singlePoly[0] = ring
      emitFlatRoofAndWalls(singlePoly, top, bottom, area < 0 ? -127 : 127)
      ranges[nth * 2] = first
      ranges[nth * 2 + 1] = out.count - first
      continue
    }

    const { polygons, outerSign } = groupPolygons(rings)

    // A pitched roof is set out on the whole footprint: one ring, no
    // courtyard, not cut by the tile edge (each half would get its own ridge).
    const only = polygons.length === 1 && polygons[0]!.length === 1 ? polygons[0]![0]! : undefined
    if (building.roof && only && only.every(p => p.x > 0 && p.y > 0 && p.x < tileSize && p.y < tileSize)
      && writePitchedBuilding(out, only, building.roof, top, bottom, metresPerPixel)) {
      pitched[nth] = 1
      ranges[nth * 2] = first
      ranges[nth * 2 + 1] = out.count - first
      continue
    }

    const flip = outerSign < 0 ? -127 : 127
    for (let pi = 0; pi < polygons.length; pi++)
      emitFlatRoofAndWalls(polygons[pi]!, top, bottom, flip)
    ranges[nth * 2] = first
    ranges[nth * 2 + 1] = out.count - first
  }
  return { ...out.finish(), ranges, pitched }
}

/**
 * A feature's rings as polygons: each outer ring with the holes that follow
 * it. Winding tells them apart — the first ring is an outer one, and every
 * ring wound the same way starts a new polygon — so a courtyard stays open
 * and a multipolygon's parts stay separate. `outerSign` is the winding outer
 * rings have, for facing walls outwards.
 *
 * Shared by the mesh and by what is kept for hit-testing, so a prism is
 * picked by exactly the shape it is drawn with.
 */
export function groupPolygons<P extends { x: number, y: number }>(rings: P[][]): { polygons: P[][][], outerSign: number } {
  const polygons: P[][][] = []
  let outerSign = 0
  for (let i = 0, len = rings.length; i < len; i++) {
    const ring = rings[i]!
    if (ring.length < 3)
      continue
    const area = ringArea(ring)
    if (area === 0)
      continue
    const sign = area > 0 ? 1 : -1
    if (outerSign === 0)
      outerSign = sign
    if (sign === outerSign || polygons.length === 0)
      polygons.push([ring])
    else
      polygons[polygons.length - 1]!.push(ring)
  }
  return { polygons, outerSign }
}

/** Appends vertices in `BUILDING_STRIDE` layout, doubling its buffer when full. */
export class MeshWriter {
  count: number = 0
  capacity: number
  buffer: ArrayBuffer
  f32: Float32Array
  i8: Int8Array
  u8: Uint8Array
  u32: Uint32Array
  rgba: [number, number, number, number] = [0, 0, 0, 255]
  rgbaU32: number = 0xFF000000

  constructor(capacity: number) {
    this.capacity = Math.max(16, capacity)
    this.buffer = new ArrayBuffer(this.capacity * BUILDING_STRIDE)
    this.f32 = new Float32Array(this.buffer)
    this.i8 = new Int8Array(this.buffer)
    this.u8 = new Uint8Array(this.buffer)
    this.u32 = new Uint32Array(this.buffer)
  }

  color(c: [number, number, number, number]): void {
    const r = Math.max(0, Math.min(255, Math.round(c[0] * 255)))
    const g = Math.max(0, Math.min(255, Math.round(c[1] * 255)))
    const b = Math.max(0, Math.min(255, Math.round(c[2] * 255)))
    const a = Math.max(0, Math.min(255, Math.round(c[3] * 255)))
    this.rgba[0] = r
    this.rgba[1] = g
    this.rgba[2] = b
    this.rgba[3] = a
    this.rgbaU32 = (r | (g << 8) | (b << 16) | (a << 24)) >>> 0
  }

  ensure(extra: number): void {
    const needed = this.count + extra
    if (needed <= this.capacity)
      return
    let nextCap = this.capacity * 2
    while (nextCap < needed)
      nextCap *= 2
    const grown = new ArrayBuffer(nextCap * BUILDING_STRIDE)
    new Uint8Array(grown).set(this.u8.subarray(0, this.count * BUILDING_STRIDE))
    this.capacity = nextCap
    this.buffer = grown
    this.f32 = new Float32Array(grown)
    this.i8 = new Int8Array(grown)
    this.u8 = new Uint8Array(grown)
    this.u32 = new Uint32Array(grown)
  }

  vertexUnchecked(x: number, y: number, h: number, nx: number, ny: number, t: number): void {
    const o = this.count * BUILDING_STRIDE
    const f = o >> 2
    this.f32[f] = x
    this.f32[f + 1] = y
    this.f32[f + 2] = h
    this.i8[o + 12] = nx
    this.i8[o + 13] = ny
    this.u8[o + 14] = t
    this.u32[f + 4] = this.rgbaU32
    this.count++
  }

  vertex(x: number, y: number, h: number, nx: number, ny: number, t: number): void {
    if (this.count >= this.capacity)
      this.ensure(1)
    this.vertexUnchecked(x, y, h, nx, ny, t)
  }

  roofTri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, top: number): void {
    this.ensure(3)
    const f32 = this.f32
    const u32 = this.u32
    const rgba = this.rgbaU32
    const roofMeta = 255 << 16 // nx=0, ny=0, t=255, pad=0
    let f = this.count * 5
    f32[f] = x0
    f32[f + 1] = y0
    f32[f + 2] = top
    u32[f + 3] = roofMeta
    u32[f + 4] = rgba
    f += 5
    f32[f] = x1
    f32[f + 1] = y1
    f32[f + 2] = top
    u32[f + 3] = roofMeta
    u32[f + 4] = rgba
    f += 5
    f32[f] = x2
    f32[f + 1] = y2
    f32[f + 2] = top
    u32[f + 3] = roofMeta
    u32[f + 4] = rgba
    this.count += 3
  }

  roofQuad(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, top: number): void {
    this.ensure(6)
    const f32 = this.f32
    const u32 = this.u32
    const rgba = this.rgbaU32
    const roofMeta = 255 << 16 // nx=0, ny=0, t=255, pad=0
    let f = this.count * 5
    f32[f] = x0
    f32[f + 1] = y0
    f32[f + 2] = top
    u32[f + 3] = roofMeta
    u32[f + 4] = rgba
    f += 5
    f32[f] = x1
    f32[f + 1] = y1
    f32[f + 2] = top
    u32[f + 3] = roofMeta
    u32[f + 4] = rgba
    f += 5
    f32[f] = x2
    f32[f + 1] = y2
    f32[f + 2] = top
    u32[f + 3] = roofMeta
    u32[f + 4] = rgba
    f += 5
    f32[f] = x0
    f32[f + 1] = y0
    f32[f + 2] = top
    u32[f + 3] = roofMeta
    u32[f + 4] = rgba
    f += 5
    f32[f] = x2
    f32[f + 1] = y2
    f32[f + 2] = top
    u32[f + 3] = roofMeta
    u32[f + 4] = rgba
    f += 5
    f32[f] = x3
    f32[f + 1] = y3
    f32[f + 2] = top
    u32[f + 3] = roofMeta
    u32[f + 4] = rgba
    this.count += 6
  }

  wallQuad(px: number, py: number, qx: number, qy: number, bottom: number, top: number, nx: number, ny: number): void {
    this.ensure(6)
    const f32 = this.f32
    const u32 = this.u32
    const rgba = this.rgbaU32
    const normLow = (nx & 0xFF) | ((ny & 0xFF) << 8)
    const metaBot = normLow >>> 0
    const metaTop = (normLow | (255 << 16)) >>> 0
    let f = this.count * 5
    f32[f] = px
    f32[f + 1] = py
    f32[f + 2] = bottom
    u32[f + 3] = metaBot
    u32[f + 4] = rgba
    f += 5
    f32[f] = qx
    f32[f + 1] = qy
    f32[f + 2] = bottom
    u32[f + 3] = metaBot
    u32[f + 4] = rgba
    f += 5
    f32[f] = qx
    f32[f + 1] = qy
    f32[f + 2] = top
    u32[f + 3] = metaTop
    u32[f + 4] = rgba
    f += 5
    f32[f] = px
    f32[f + 1] = py
    f32[f + 2] = bottom
    u32[f + 3] = metaBot
    u32[f + 4] = rgba
    f += 5
    f32[f] = qx
    f32[f + 1] = qy
    f32[f + 2] = top
    u32[f + 3] = metaTop
    u32[f + 4] = rgba
    f += 5
    f32[f] = px
    f32[f + 1] = py
    f32[f + 2] = top
    u32[f + 3] = metaTop
    u32[f + 4] = rgba
    this.count += 6
  }

  /**
   * A triangle at any slope (a pitched roof, a tree, a model), lit by its
   * own normal: the cross of its sides, counter-clockwise seen from outside.
   * x and y are pixels, `mpp` metres to a pixel, h metres. `upward` turns
   * the normal to face the sky whichever way the corners run.
   */
  face(a: Vec3, b: Vec3, c: Vec3, mpp: number, upward: boolean = false): void {
    // East, north, up, in metres: pixels run south.
    const ux = (b[0] - a[0]) * mpp
    const uy = -(b[1] - a[1]) * mpp
    const uz = b[2] - a[2]
    const vx = (c[0] - a[0]) * mpp
    const vy = -(c[1] - a[1]) * mpp
    const vz = c[2] - a[2]
    let nx = uy * vz - uz * vy
    let ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    const length = Math.hypot(nx, ny, nz)
    if (!length)
      return
    if (upward && nz < 0) {
      nx = -nx
      ny = -ny
    }
    const ex = Math.round((nx / length) * 127)
    const sy = Math.round((-ny / length) * 127)
    this.vertex(a[0], a[1], a[2], ex, sy, 255)
    this.vertex(b[0], b[1], b[2], ex, sy, 255)
    this.vertex(c[0], c[1], c[2], ex, sy, 255)
  }

  finish(): BuildingMesh {
    return { data: this.buffer.slice(0, this.count * BUILDING_STRIDE), count: this.count }
  }
}

/** x, y in pixels, h in metres. */
export type Vec3 = [number, number, number]

function ringArea(ring: Array<{ x: number, y: number }>): number {
  let sum = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    sum += ring[j]!.x * ring[i]!.y - ring[i]!.x * ring[j]!.y
  return sum / 2
}

export interface BuildingCamera {
  /** Viewport size in CSS pixels. */
  width: number
  height: number
  /** Degrees. */
  bearing: number
  pitch: number
  /** Camera height above the ground in pixels (`Map._cameraGeometry().h`). */
  h: number
  /** Map pane offset, CSS pixels. */
  pos: [number, number]
}

/**
 * The matrix taking a tile's own pixels (and a height in pixels) to clip
 * space, for the camera the map is using right now.
 *
 * Built from the same steps as `layerPointToContainerPoint`: tile pixels to
 * layer pixels, about the view centre, turned by the bearing, tilted by the
 * pitch — `rotateX`, with height rising towards the camera — and projected
 * through a camera `h` pixels above the ground. The pane offset is a shift of
 * the finished picture.
 *
 * `scale` and `origin` are the tile's layer-pixel placement: layer =
 * tile·scale + origin. They are computed in double precision by the caller;
 * world pixels at street zoom run to eight digits, which a GPU's float would
 * round to the nearest pixel or two.
 */
export function buildingMatrix(camera: BuildingCamera, scale: number, origin: [number, number]): Float32Array {
  const { width: W, height: H, h } = camera
  // The map turns counter-clockwise by its bearing.
  const b = (-camera.bearing * Math.PI) / 180
  const t = (camera.pitch * Math.PI) / 180
  const cb = Math.cos(b)
  const sb = Math.sin(b)
  const ct = Math.cos(t)
  const st = Math.sin(t)
  const cx = W / 2
  const cy = H / 2

  // Tile → centred layer pixels: x' = s·x + ox − cx.
  const ox = origin[0] - cx
  const oy = origin[1] - cy

  // Rows of the affine part up to the camera: [x_cam, y_cam, z_cam] as a
  // function of (x, y, z) in tile pixels / height pixels.
  // Bearing: X = x'·cb − y'·sb, Y = x'·sb + y'·cb, Z = z.
  // Pitch (rotateX): y'' = Y·ct − Z·st, z'' = Y·st + Z·ct; camera at z = h.
  const r00 = scale * cb
  const r01 = -scale * sb
  const r0t = ox * cb - oy * sb
  const r10 = scale * sb
  const r11 = scale * cb
  const r1t = ox * sb + oy * cb

  // x_cam
  const xx = r00
  const xy = r01
  const xz = 0
  const xw = r0t
  // y_cam = Y·ct − z·st
  const yx = r10 * ct
  const yy = r11 * ct
  const yz = -st
  const yw = r1t * ct
  // z_cam = Y·st + z·ct − h
  const zx = r10 * st
  const zy = r11 * st
  const zz = ct
  const zw = r1t * st - h

  // Perspective: x_clip = x_cam·2h/W, y_clip = −y_cam·2h/H (screen y is
  // down), w = −z_cam. Depth over [near, far] in camera distance — tightened
  // to the visible horizon range for ~20x better depth-buffer precision.
  const near = h * 0.1
  const far = h * 40
  const A = -(far + near) / (far - near)
  const B = (-2 * far * near) / (far - near)
  const px = (2 * h) / W
  const py = (-2 * h) / H
  // The pane offset shifts the picture: add it in NDC, scaled by w.
  const tx = (2 * camera.pos[0]) / W
  const ty = (-2 * camera.pos[1]) / H

  // Clip rows written directly into column-major Float32Array(16) (zero temp arrays).
  const w0 = -zx
  const w1 = -zy
  const w2 = -zz
  const w3 = -zw
  const out = new Float32Array(16)
  out[0] = xx * px + w0 * tx
  out[1] = yx * py + w0 * ty
  out[2] = zx * A
  out[3] = w0
  out[4] = xy * px + w1 * tx
  out[5] = yy * py + w1 * ty
  out[6] = zy * A
  out[7] = w1
  out[8] = xz * px + w2 * tx
  out[9] = yz * py + w2 * ty
  out[10] = zz * A
  out[11] = w2
  out[12] = xw * px + w3 * tx
  out[13] = yw * py + w3 * ty
  out[14] = zw * A + B
  out[15] = w3
  return out
}

const VERTEX = `
attribute vec3 a_pos;
attribute vec2 a_normal;
attribute vec4 a_color;
attribute float a_t;
uniform mat4 u_matrix;
uniform float u_heightScale;
uniform vec2 u_light;
uniform float u_opacity;
uniform vec2 u_fog;
uniform float u_gradient;
varying vec4 v_color;
varying vec2 v_tilePos;
void main() {
  vec4 clip = u_matrix * vec4(a_pos.xy, a_pos.z * u_heightScale, 1.0);
  gl_Position = clip;
  v_tilePos = a_pos.xy;
  // Roofs are lifted a little above the base colour; walls are shaded by
  // how squarely they face the light, and darken towards their foot, which
  // is what makes a block of similar buildings read as separate boxes.
  // The normal is the level part of the surface's own: whole for a wall,
  // nothing for a flat roof, and in between for a pitched roof, a tree or a
  // landmark's model, which take some of each.
  float level = dot(a_normal, a_normal);
  float up = sqrt(clamp(1.0 - level, 0.0, 1.0));
  // u_gradient is fill-extrusion-vertical-gradient: off, a roof is the
  // layer's colour exactly and a wall one shade from foot to top — what a
  // map coloured by data wants, where the colour is read against a legend.
  vec3 roof = mix(a_color.rgb, vec3(1.0), 0.22 * u_gradient);
  float sun = level > 0.0001 ? (0.5 + 0.5 * dot(normalize(a_normal), u_light)) : 1.0;
  float wallShade = level > 0.0001 ? (0.62 + 0.30 * sun) * mix(1.0, mix(0.78, 1.03, a_t), u_gradient) : 1.0;
  // Subtle warm sun key vs cool sky ambient bounce on shadowed facades.
  vec3 wallTint = mix(vec3(1.0), mix(vec3(0.94, 0.97, 1.04), vec3(1.04, 1.02, 0.98), sun), u_gradient);
  vec3 rgb = mix(a_color.rgb * wallShade * wallTint, roof, up);
  // Distant buildings fade into the haze at the horizon — unless the layer
  // has turned its fade off, with a range that is no range at all.
  float fog = u_fog.y > u_fog.x ? 1.0 - smoothstep(u_fog.x, u_fog.y, clip.w) : 1.0;
  float alpha = a_color.a * u_opacity * fog;
  v_color = vec4(rgb * alpha, alpha);
}
`

const FRAGMENT = `
precision mediump float;
uniform float u_tileHalf;
uniform vec4 u_skipQuads;
varying vec4 v_color;
varying vec2 v_tilePos;
void main() {
  if (u_tileHalf > 0.0) {
    float q = v_tilePos.x < u_tileHalf
      ? (v_tilePos.y < u_tileHalf ? u_skipQuads.x : u_skipQuads.z)
      : (v_tilePos.y < u_tileHalf ? u_skipQuads.y : u_skipQuads.w);
    if (q > 0.5) discard;
  }
  gl_FragColor = v_color;
}
`

export interface BuildingDraw {
  /** Identity of the mesh, for its GPU buffer. */
  key: object
  mesh: BuildingMesh
  matrix: Float32Array
  /** Pixels per metre at the map's zoom and the tile's latitude. */
  heightScale: number
  opacity: number
  /**
   * Where this draw fades into the haze, as camera distances in pixels:
   * `[start, end]`. Left out, the frame's own; `[0, 0]`, never.
   */
  fog?: [number, number]
  /** `fill-extrusion-vertical-gradient`; on unless false. */
  gradient?: boolean
  /**
   * Half of the tile's pixel extent when quadrant masking is active on a
   * fallback parent tile; `0` / omitted draws the full mesh.
   */
  tileHalf?: number
  /**
   * Quadrants `[nw, ne, sw, se]` (1 = already covered by a finer child mesh,
   * discard to prevent z-fighting and double opacity; 0 = draw).
   */
  skipQuads?: [number, number, number, number]
}

interface Program {
  program: WebGLProgram
  a_pos: number
  a_normal: number
  a_color: number
  a_t: number
  u_matrix: WebGLUniformLocation | null
  u_heightScale: WebGLUniformLocation | null
  u_light: WebGLUniformLocation | null
  u_opacity: WebGLUniformLocation | null
  u_fog: WebGLUniformLocation | null
  u_gradient: WebGLUniformLocation | null
  u_tileHalf: WebGLUniformLocation | null
  u_skipQuads: WebGLUniformLocation | null
}

/**
 * The canvas and GL state buildings are drawn with. `active` is false where
 * WebGL is unavailable, and the layer then falls back to flat footprints in
 * its tiles.
 */
export class BuildingOverlay {
  canvas: HTMLCanvasElement | null = null
  gl: WebGLRenderingContext | null = null
  program: Program | null = null
  buffers: WeakMap<object, { buffer: WebGLBuffer, mesh: BuildingMesh }> = new WeakMap()
  private _liveBuffers: Set<WebGLBuffer> = new Set()
  private _cssWidth = 0
  private _cssHeight = 0
  private _lastPosX = Number.NaN
  private _lastPosY = Number.NaN
  private _lastRender: { draws: BuildingDraw[], options: { light: [number, number], fog: [number, number] } } | null = null
  ratio = 1

  constructor(pane: HTMLElement | null) {
    if (!pane || typeof document === 'undefined')
      return
    const canvas = document.createElement('canvas')
    canvas.className = 'tsmap-building-overlay'
    if (canvas.style) {
      canvas.style.position = 'absolute'
      canvas.style.left = '0'
      canvas.style.top = '0'
      canvas.style.pointerEvents = 'none'
    }
    let gl: WebGLRenderingContext | null = null
    try {
      gl = (canvas.getContext('webgl', { antialias: true, depth: true, premultipliedAlpha: true, alpha: true }) as WebGLRenderingContext | null)
    }
    catch {
      gl = null
    }
    if (!gl || typeof gl.createShader !== 'function')
      return
    const program = compile(gl)
    if (!program)
      return
    pane.appendChild(canvas)
    this.canvas = canvas
    this.gl = gl
    this.program = program
  }

  get active(): boolean {
    return !!this.gl && !!this.program
  }

  /** Size the canvas to the viewport and pin it there against the pane offset. */
  resize(width: number, height: number, ratio: number, pos: [number, number]): void {
    const canvas = this.canvas
    if (!canvas)
      return
    this.ratio = ratio
    const w = Math.max(1, Math.round(width * ratio))
    const h = Math.max(1, Math.round(height * ratio))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    if (canvas.style) {
      if (this._cssWidth !== width) {
        canvas.style.width = `${width}px`
        this._cssWidth = width
      }
      if (this._cssHeight !== height) {
        canvas.style.height = `${height}px`
        this._cssHeight = height
      }
      if (this._lastPosX !== pos[0] || this._lastPosY !== pos[1]) {
        canvas.style.transform = `translate3d(${-pos[0]}px, ${-pos[1]}px, 0)`
        this._lastPosX = pos[0]
        this._lastPosY = pos[1]
      }
    }
  }

  /**
   * Draw a frame. Two passes: depth only, then colour where each pixel's
   * nearest surface is — so a fading or translucent building shows its front
   * face over the ground, not every wall behind it.
   */
  render(draws: BuildingDraw[], options: { light: [number, number], fog: [number, number] }): void {
    const gl = this.gl
    const p = this.program
    if (!gl || !p || !this.canvas)
      return
    this._lastRender = { draws, options }

    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clearDepth(1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    if (!draws.length)
      return

    gl.useProgram(p.program)
    gl.enable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    gl.uniform2f(p.u_light, options.light[0], options.light[1])

    // Enable attribute arrays once per frame instead of twice per draw call.
    gl.enableVertexAttribArray(p.a_pos)
    gl.enableVertexAttribArray(p.a_normal)
    gl.enableVertexAttribArray(p.a_t)
    gl.enableVertexAttribArray(p.a_color)

    const stride = BUILDING_STRIDE
    let lastHeightScale = Number.NaN
    let lastOpacity = Number.NaN
    let lastFog0 = Number.NaN
    let lastFog1 = Number.NaN
    let lastGradient = Number.NaN
    let lastTileHalf = Number.NaN
    let lastSkip0 = Number.NaN
    let lastSkip1 = Number.NaN
    let lastSkip2 = Number.NaN
    let lastSkip3 = Number.NaN

    const bind = (draw: BuildingDraw): number => {
      const buffer = this._buffer(draw)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.vertexAttribPointer(p.a_pos, 3, gl.FLOAT, false, stride, 0)
      gl.vertexAttribPointer(p.a_normal, 2, gl.BYTE, true, stride, 12)
      gl.vertexAttribPointer(p.a_t, 1, gl.UNSIGNED_BYTE, true, stride, 14)
      gl.vertexAttribPointer(p.a_color, 4, gl.UNSIGNED_BYTE, true, stride, 16)
      gl.uniformMatrix4fv(p.u_matrix, false, draw.matrix)
      if (draw.heightScale !== lastHeightScale) {
        gl.uniform1f(p.u_heightScale, draw.heightScale)
        lastHeightScale = draw.heightScale
      }
      if (draw.opacity !== lastOpacity) {
        gl.uniform1f(p.u_opacity, draw.opacity)
        lastOpacity = draw.opacity
      }
      const fog = draw.fog ?? options.fog
      if (fog[0] !== lastFog0 || fog[1] !== lastFog1) {
        gl.uniform2f(p.u_fog, fog[0], fog[1])
        lastFog0 = fog[0]
        lastFog1 = fog[1]
      }
      const grad = draw.gradient === false ? 0 : 1
      if (grad !== lastGradient) {
        gl.uniform1f(p.u_gradient, grad)
        lastGradient = grad
      }
      const tileHalf = draw.skipQuads ? (draw.tileHalf ?? 0) : 0
      if (tileHalf !== lastTileHalf) {
        gl.uniform1f(p.u_tileHalf, tileHalf)
        lastTileHalf = tileHalf
      }
      if (tileHalf > 0 && draw.skipQuads) {
        const [s0, s1, s2, s3] = draw.skipQuads
        if (s0 !== lastSkip0 || s1 !== lastSkip1 || s2 !== lastSkip2 || s3 !== lastSkip3) {
          gl.uniform4f(p.u_skipQuads, s0, s1, s2, s3)
          lastSkip0 = s0
          lastSkip1 = s1
          lastSkip2 = s2
          lastSkip3 = s3
        }
      }
      return draw.mesh.count
    }

    const allOpaque = draws.every((d) => {
      const fog = d.fog ?? options.fog
      return d.opacity >= 0.999 && fog[1] <= fog[0]
    })

    if (allOpaque) {
      // Single-pass fast path when no translucency or horizon fog fade is active.
      gl.colorMask(true, true, true, true)
      gl.depthMask(true)
      gl.depthFunc(gl.LESS)
      gl.disable(gl.BLEND)
      for (const draw of draws)
        gl.drawArrays(gl.TRIANGLES, 0, bind(draw))
      return
    }

    // Depth pass.
    gl.colorMask(false, false, false, false)
    gl.depthMask(true)
    gl.depthFunc(gl.LESS)
    gl.disable(gl.BLEND)
    for (const draw of draws)
      gl.drawArrays(gl.TRIANGLES, 0, bind(draw))

    // Colour pass, nearest surface only.
    gl.colorMask(true, true, true, true)
    gl.depthMask(false)
    gl.depthFunc(gl.LEQUAL)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    for (const draw of draws)
      gl.drawArrays(gl.TRIANGLES, 0, bind(draw))
    gl.depthMask(true)
  }

  /** Clear the canvas without drawing, as when nothing is in view. */
  /**
   * A 2D copy of what is on screen, for the map's style cross-fade.
   *
   * A WebGL drawing buffer is only readable in the task that drew it, so the
   * last frame is drawn again here and copied straight away.
   */
  snapshot(): HTMLCanvasElement | null {
    const canvas = this.canvas
    if (!canvas || !this._lastRender || !canvas.width || !canvas.height || typeof document === 'undefined')
      return null
    this.render(this._lastRender.draws, this._lastRender.options)
    const copy = document.createElement('canvas')
    copy.width = canvas.width
    copy.height = canvas.height
    const ctx = copy.getContext('2d')
    if (!ctx)
      return null
    ctx.drawImage(canvas, 0, 0)
    return copy
  }

  clear(): void {
    this._lastRender = null
    const gl = this.gl
    if (!gl)
      return
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
  }

  _buffer(draw: BuildingDraw): WebGLBuffer {
    const gl = this.gl!
    const cached = this.buffers.get(draw.key)
    if (cached && cached.mesh === draw.mesh)
      return cached.buffer
    if (cached) {
      gl.deleteBuffer(cached.buffer)
      this._liveBuffers.delete(cached.buffer)
    }
    const buffer = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, draw.mesh.data, gl.STATIC_DRAW)
    this.buffers.set(draw.key, { buffer, mesh: draw.mesh })
    this._liveBuffers.add(buffer)
    return buffer
  }

  /**
   * Send again the part of a mesh that was changed in place — a prism
   * recoloured for a hover — rather than the whole tile's vertices. A mesh
   * not uploaded yet needs nothing: it goes up whole, changes and all, the
   * first time it is drawn.
   */
  patch(key: object, mesh: BuildingMesh, first: number, count: number): void {
    const gl = this.gl
    const cached = this.buffers.get(key)
    if (!gl || !cached || cached.mesh !== mesh || count <= 0)
      return
    gl.bindBuffer(gl.ARRAY_BUFFER, cached.buffer)
    gl.bufferSubData(gl.ARRAY_BUFFER, first * BUILDING_STRIDE, new Uint8Array(mesh.data, first * BUILDING_STRIDE, count * BUILDING_STRIDE))
  }

  /** Free a mesh's GPU buffer, when its tile goes. */
  release(key: object): void {
    const cached = this.buffers.get(key)
    if (cached) {
      if (this.gl)
        this.gl.deleteBuffer(cached.buffer)
      this._liveBuffers.delete(cached.buffer)
    }
    this.buffers.delete(key)
  }

  remove(): void {
    if (this.gl) {
      for (const buffer of this._liveBuffers)
        this.gl.deleteBuffer(buffer)
      if (this.program)
        this.gl.deleteProgram(this.program.program)
    }
    this._liveBuffers.clear()
    const ext = this.gl?.getExtension?.('WEBGL_lose_context')
    ext?.loseContext()
    if (this.canvas) {
      this.canvas.width = 0
      this.canvas.height = 0
      this.canvas.remove()
    }
    this._lastRender = null
    this.canvas = null
    this.gl = null
    this.program = null
  }
}

function compile(gl: WebGLRenderingContext): Program | null {
  const shader = (type: number, source: string): WebGLShader | null => {
    const s = gl.createShader(type)
    if (!s)
      return null
    gl.shaderSource(s, source)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.warn('[ts-maps] building shader failed:', gl.getShaderInfoLog(s))
      return null
    }
    return s
  }
  const vs = shader(gl.VERTEX_SHADER, VERTEX)
  const fs = shader(gl.FRAGMENT_SHADER, FRAGMENT)
  const program = gl.createProgram()
  if (!vs || !fs || !program)
    return null
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[ts-maps] building program failed:', gl.getProgramInfoLog(program))
    gl.deleteProgram(program)
    return null
  }
  return {
    program,
    a_pos: gl.getAttribLocation(program, 'a_pos'),
    a_normal: gl.getAttribLocation(program, 'a_normal'),
    a_color: gl.getAttribLocation(program, 'a_color'),
    a_t: gl.getAttribLocation(program, 'a_t'),
    u_matrix: gl.getUniformLocation(program, 'u_matrix'),
    u_heightScale: gl.getUniformLocation(program, 'u_heightScale'),
    u_light: gl.getUniformLocation(program, 'u_light'),
    u_opacity: gl.getUniformLocation(program, 'u_opacity'),
    u_fog: gl.getUniformLocation(program, 'u_fog'),
    u_gradient: gl.getUniformLocation(program, 'u_gradient'),
    u_tileHalf: gl.getUniformLocation(program, 'u_tileHalf'),
    u_skipQuads: gl.getUniformLocation(program, 'u_skipQuads'),
  }
}
