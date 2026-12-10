import type { MeshWriter, Vec3 } from './BuildingOverlay'
import { earcut } from '../../geometry/earcut'

/**
 * Pitched roofs, where a building's tile says what shape its roof is.
 *
 * OpenStreetMap tags `roof:shape` (gabled, hipped, pyramidal…) and
 * `roof:height`; Overture's buildings carry them as `roof_shape` and
 * `roof_height`. OpenMapTiles leaves them out, so most basemaps stay flat,
 * but a source that keeps them gets the roofs Apple draws.
 *
 * A roof is the lowest of a few planes over the footprint, set out on the
 * footprint's own rectangle: a gable is two planes meeting at a ridge along
 * the long side, a hip four, a pyramid four meeting at a point. Each plane
 * covers the part of the footprint where it is the lowest (always a convex
 * cut of it), so the roof is those pieces triangulated, and the walls rise
 * to meet it, gable ends included.
 */

export type RoofShape = 'flat' | 'gabled' | 'hipped' | 'pyramidal' | 'skillion'

export interface Roof {
  shape: RoofShape
  /** Metres from eave to ridge. Unset: a 30° pitch. */
  height?: number
  /** Degrees from north the roof slopes down towards, for a skillion. */
  direction?: number
  /** `across` puts a gable's ridge along the short side. */
  orientation?: 'along' | 'across'
}

/** OpenStreetMap's and Overture's shapes, as the few drawn. */
const SHAPES: Record<string, RoofShape> = {
  flat: 'flat',
  gabled: 'gabled',
  gambrel: 'gabled',
  saltbox: 'gabled',
  round: 'gabled',
  sawtooth: 'gabled',
  hipped: 'hipped',
  half_hipped: 'hipped',
  'half-hipped': 'hipped',
  side_hipped: 'hipped',
  mansard: 'hipped',
  pyramidal: 'pyramidal',
  dome: 'pyramidal',
  onion: 'pyramidal',
  cone: 'pyramidal',
  skillion: 'skillion',
  lean_to: 'skillion',
}

const LEVEL_HEIGHT = 3

function firstDefined(props: Record<string, unknown>, a: string, b: string): unknown {
  const va = props[a]
  if (va !== undefined && va !== null && va !== '')
    return va
  const vb = props[b]
  return vb !== undefined && vb !== null && vb !== '' ? vb : undefined
}

/** A building's roof from its tile properties, or undefined for a flat one. */
export function roofOf(properties: Record<string, unknown> | undefined): Roof | undefined {
  if (!properties)
    return undefined
  const rawShape = firstDefined(properties, 'roof:shape', 'roof_shape')
  if (rawShape === undefined)
    return undefined
  const shape = SHAPES[String(rawShape).toLowerCase()]
  if (!shape || shape === 'flat')
    return undefined
  const roof: Roof = { shape }
  const rawHeight = firstDefined(properties, 'roof:height', 'roof_height')
  const height = rawHeight !== undefined ? Number.parseFloat(String(rawHeight)) : Number.NaN
  if (height > 0) {
    roof.height = height
  }
  else {
    const rawLevels = firstDefined(properties, 'roof:levels', 'roof_levels')
    const levels = rawLevels !== undefined ? Number.parseFloat(String(rawLevels)) : Number.NaN
    if (levels > 0)
      roof.height = levels * LEVEL_HEIGHT
  }
  const rawDir = firstDefined(properties, 'roof:direction', 'roof_direction')
  if (rawDir !== undefined) {
    const direction = Number.parseFloat(String(rawDir))
    if (Number.isFinite(direction))
      roof.direction = direction
  }
  if (firstDefined(properties, 'roof:orientation', 'roof_orientation') === 'across')
    roof.orientation = 'across'
  return roof
}

/** h = c + ka·a + kb·b, in the footprint rectangle's coordinates. */
interface Plane { c: number, ka: number, kb: number }

export interface RoofSurface {
  /** The rectangle: its centre, long axis and half sizes, in pixels. */
  center: [number, number]
  axis: [number, number]
  planes: Plane[]
  /** Height of the roof at a point in pixels: the lowest plane there. */
  at: (x: number, y: number) => number
}

type Pt = { x: number, y: number }

const TAN_30 = Math.tan(Math.PI / 6)

/**
 * The smallest rectangle around a ring, as Apple's roofs are set out: the
 * ridge of a gable runs along its long side.
 */
export function footprintRectangle(ring: Pt[]): { center: [number, number], axis: [number, number], halfLength: number, halfWidth: number } {
  let bestArea = Infinity
  let bestUx = 1
  let bestUy = 0
  let bestA0 = 0
  let bestA1 = 0
  let bestB0 = 0
  let bestB1 = 0
  const n = ring.length
  for (let i = 0; i < n; i++) {
    const p = ring[i]!
    const q = ring[i + 1 < n ? i + 1 : 0]!
    const dx = q.x - p.x
    const dy = q.y - p.y
    const length = Math.sqrt(dx * dx + dy * dy)
    if (!length)
      continue
    const invLen = 1 / length
    const ux = dx * invLen
    const uy = dy * invLen
    let a0 = Infinity
    let a1 = -Infinity
    let b0 = Infinity
    let b1 = -Infinity
    for (let j = 0; j < n; j++) {
      const r = ring[j]!
      const a = r.x * ux + r.y * uy
      const b = -r.x * uy + r.y * ux
      if (a < a0) a0 = a
      if (a > a1) a1 = a
      if (b < b0) b0 = b
      if (b > b1) b1 = b
    }
    const area = (a1 - a0) * (b1 - b0)
    if (area < bestArea - 1e-9) {
      bestArea = area
      bestUx = ux
      bestUy = uy
      bestA0 = a0
      bestA1 = a1
      bestB0 = b0
      bestB1 = b1
    }
  }
  const spanA = bestA1 - bestA0
  const spanB = bestB1 - bestB0
  const ca = (bestA0 + bestA1) * 0.5
  const cb = (bestB0 + bestB1) * 0.5
  const long = spanA >= spanB
  return {
    center: [ca * bestUx - cb * bestUy, ca * bestUy + cb * bestUx],
    axis: long ? [bestUx, bestUy] : [-bestUy, bestUx],
    halfLength: (long ? spanA : spanB) * 0.5,
    halfWidth: (long ? spanB : spanA) * 0.5,
  }
}

/** The surface of a roof over `ring`: its eave at `eave` metres, its ridge `rise` above. */
export function roofSurface(
  ring: Pt[],
  roof: Roof,
  eave: number,
  rise: number,
  precomputedRect?: { center: [number, number], axis: [number, number], halfLength: number, halfWidth: number },
): RoofSurface | undefined {
  const rect = precomputedRect ?? footprintRectangle(ring)
  let { axis, halfLength: L, halfWidth: W } = rect
  if (roof.orientation === 'across' && roof.shape === 'gabled') {
    axis = [-axis[1], axis[0]]
    const long = L
    L = W
    W = long
  }
  if (!(W > 0) || !(rise > 0))
    return undefined
  const R = rise
  let planes: Plane[]
  switch (roof.shape) {
    case 'gabled':
      planes = [{ c: eave + R, ka: 0, kb: -R / W }, { c: eave + R, ka: 0, kb: R / W }]
      break
    case 'hipped':
      // Every slope at the same pitch: the ends rise over the width too.
      planes = [
        { c: eave + R, ka: 0, kb: -R / W },
        { c: eave + R, ka: 0, kb: R / W },
        { c: eave + (R * L) / W, ka: -R / W, kb: 0 },
        { c: eave + (R * L) / W, ka: R / W, kb: 0 },
      ]
      break
    case 'pyramidal':
      planes = [
        { c: eave + R, ka: 0, kb: -R / W },
        { c: eave + R, ka: 0, kb: R / W },
        { c: eave + R, ka: -R / L, kb: 0 },
        { c: eave + R, ka: R / L, kb: 0 },
      ]
      break
    case 'skillion': {
      // Down towards `direction`, else across the short side.
      let da = 0
      let db = 1
      let half = W
      if (roof.direction !== undefined) {
        const d = (roof.direction * Math.PI) / 180
        // Pixels run east and south.
        const dx = Math.sin(d)
        const dy = -Math.cos(d)
        da = dx * axis[0] + dy * axis[1]
        db = -dx * axis[1] + dy * axis[0]
        half = Math.abs(da) * L + Math.abs(db) * W
      }
      planes = [{ c: eave + R / 2, ka: (-R / (2 * half)) * da, kb: (-R / (2 * half)) * db }]
      break
    }
    default:
      return undefined
  }
  const [cx, cy] = rect.center
  const [ux, uy] = axis
  const at = (x: number, y: number): number => {
    const a = (x - cx) * ux + (y - cy) * uy
    const b = -(x - cx) * uy + (y - cy) * ux
    let h = Infinity
    for (const p of planes)
      h = Math.min(h, p.c + p.ka * a + p.kb * b)
    return h
  }
  return { center: rect.center, axis, planes, at }
}

/** The default rise for a shape over a footprint: a 30° pitch, at most half the building. */
export function defaultRise(ring: Pt[], roof: Roof, mpp: number, room: number): number {
  const { halfLength, halfWidth } = footprintRectangle(ring)
  const run = (roof.shape === 'skillion' ? halfWidth * 2 : roof.orientation === 'across' && roof.shape === 'gabled' ? halfLength : halfWidth) * mpp
  return Math.min(run * Math.tan(Math.PI / 6), room / 2)
}

/** The part of `ring` where k0 + k1·x + k2·y ≤ 0: Sutherland–Hodgman against one line. */
function clip(ring: Pt[], k0: number, k1: number, k2: number): Pt[] {
  const n = ring.length
  if (n === 0)
    return []
  // Check if all vertices are already on the kept side (skip allocation).
  let allIn = true
  let allOut = true
  for (let i = 0; i < n; i++) {
    const p = ring[i]!
    const fp = k0 + k1 * p.x + k2 * p.y
    if (fp > 1e-9)
      allIn = false
    else
      allOut = false
  }
  if (allIn)
    return ring
  if (allOut)
    return []

  const out: Pt[] = []
  let p = ring[0]!
  let fp = k0 + k1 * p.x + k2 * p.y
  for (let i = 0; i < n; i++) {
    const q = ring[i + 1 < n ? i + 1 : 0]!
    const fq = k0 + k1 * q.x + k2 * q.y
    if (fp <= 1e-9)
      out.push(p)
    if ((fp < -1e-9 && fq > 1e-9) || (fp > 1e-9 && fq < -1e-9)) {
      const t = fp / (fp - fq)
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t })
    }
    p = q
    fp = fq
  }
  return out
}

const SCRATCH_FLAT: number[] = []
const SCRATCH_STOPS: number[] = []
const SCRATCH_V0: Vec3 = [0, 0, 0]
const SCRATCH_V1: Vec3 = [0, 0, 0]
const SCRATCH_V2: Vec3 = [0, 0, 0]
const SCRATCH_PXC = new Float64Array(8)
const SCRATCH_PXKX = new Float64Array(8)
const SCRATCH_PXKY = new Float64Array(8)

/**
 * Write a building with a pitched roof: the roof, then walls up to it.
 * Returns false where the roof cannot be set out, for a flat one instead.
 */
export function writePitchedBuilding(out: MeshWriter, ring: Pt[], roof: Roof, top: number, base: number, mpp: number): boolean {
  let n = ring.length
  if (n > 1 && ring[0]!.x === ring[n - 1]!.x && ring[0]!.y === ring[n - 1]!.y) {
    ring = ring.slice(0, -1)
    n--
  }
  if (n < 3)
    return false
  const room = top - base
  const rect = footprintRectangle(ring)
  const rise = Math.min(
    roof.height ?? Math.min(
      (roof.shape === 'skillion' ? rect.halfWidth * 2 : roof.orientation === 'across' && roof.shape === 'gabled' ? rect.halfLength : rect.halfWidth) * mpp * TAN_30,
      room * 0.5,
    ),
    room,
  )
  const eave = top - rise
  const surface = roofSurface(ring, roof, eave, rise, rect)
  if (!surface)
    return false
  const planes = surface.planes
  const cx = surface.center[0]
  const cy = surface.center[1]
  const ux = surface.axis[0]
  const uy = surface.axis[1]
  const pCount = planes.length
  // A plane, and the lines between planes, in pixel coordinates.
  const pxC = pCount <= 8 ? SCRATCH_PXC : new Float64Array(pCount)
  const pxKx = pCount <= 8 ? SCRATCH_PXKX : new Float64Array(pCount)
  const pxKy = pCount <= 8 ? SCRATCH_PXKY : new Float64Array(pCount)
  for (let i = 0; i < pCount; i++) {
    const p = planes[i]!
    const kx = p.ka * ux - p.kb * uy
    const ky = p.ka * uy + p.kb * ux
    pxC[i] = p.c - kx * cx - ky * cy
    pxKx[i] = kx
    pxKy[i] = ky
  }

  // --- Roof: each plane over where it is the lowest. ---
  for (let i = 0; i < pCount; i++) {
    let piece = ring
    const ci = pxC[i]!
    const kxi = pxKx[i]!
    const kyi = pxKy[i]!
    for (let j = 0; j < pCount && piece.length >= 3; j++) {
      if (j === i)
        continue
      // Plane i no higher than plane j.
      piece = clip(piece, ci - pxC[j]!, kxi - pxKx[j]!, kyi - pxKy[j]!)
    }
    const pLen = piece.length
    if (pLen < 3)
      continue
    SCRATCH_FLAT.length = pLen * 2
    for (let k = 0; k < pLen; k++) {
      const pt = piece[k]!
      SCRATCH_FLAT[k * 2] = pt.x
      SCRATCH_FLAT[k * 2 + 1] = pt.y
    }
    const indices = earcut(SCRATCH_FLAT, [], 2)
    for (let t = 0; t < indices.length; t += 3) {
      const i0 = indices[t]! * 2
      const i1 = indices[t + 1]! * 2
      const i2 = indices[t + 2]! * 2
      const x0 = SCRATCH_FLAT[i0]!
      const y0 = SCRATCH_FLAT[i0 + 1]!
      const x1 = SCRATCH_FLAT[i1]!
      const y1 = SCRATCH_FLAT[i1 + 1]!
      const x2 = SCRATCH_FLAT[i2]!
      const y2 = SCRATCH_FLAT[i2 + 1]!
      SCRATCH_V0[0] = x0
      SCRATCH_V0[1] = y0
      SCRATCH_V0[2] = ci + kxi * x0 + kyi * y0
      SCRATCH_V1[0] = x1
      SCRATCH_V1[1] = y1
      SCRATCH_V1[2] = ci + kxi * x1 + kyi * y1
      SCRATCH_V2[0] = x2
      SCRATCH_V2[1] = y2
      SCRATCH_V2[2] = ci + kxi * x2 + kyi * y2
      out.face(SCRATCH_V0, SCRATCH_V1, SCRATCH_V2, mpp, true)
    }
  }

  // --- Walls, up to the roof: a corner wherever an edge crosses a crease. ---
  const flip = ringSign(ring) < 0 ? -127 : 127
  for (let i = 0; i < n; i++) {
    const p = ring[i]!
    const q = ring[i + 1 < n ? i + 1 : 0]!
    const dx = q.x - p.x
    const dy = q.y - p.y
    const length = Math.sqrt(dx * dx + dy * dy)
    if (!length)
      continue
    SCRATCH_STOPS.length = 2
    SCRATCH_STOPS[0] = 0
    SCRATCH_STOPS[1] = 1
    for (let a = 0; a < pCount; a++) {
      const ca = pxC[a]!
      const kxa = pxKx[a]!
      const kya = pxKy[a]!
      for (let b = a + 1; b < pCount; b++) {
        const dc = ca - pxC[b]!
        const dkx = kxa - pxKx[b]!
        const dky = kya - pxKy[b]!
        const f0 = dc + dkx * p.x + dky * p.y
        const f1 = dc + dkx * q.x + dky * q.y
        if (f0 * f1 < 0)
          SCRATCH_STOPS.push(f0 / (f0 - f1))
      }
    }
    if (SCRATCH_STOPS.length > 2)
      SCRATCH_STOPS.sort((a, b) => a - b)
    const invLen = flip / length
    const nx = Math.round(dy * invLen)
    const ny = Math.round(-dx * invLen)
    const sLast = SCRATCH_STOPS.length - 1
    for (let s = 0; s < sLast; s++) {
      const st0 = SCRATCH_STOPS[s]!
      const st1 = SCRATCH_STOPS[s + 1]!
      const x0 = p.x + dx * st0
      const y0 = p.y + dy * st0
      const x1 = p.x + dx * st1
      const y1 = p.y + dy * st1
      if (x0 === x1 && y0 === y1)
        continue
      let h0 = Infinity
      let h1 = Infinity
      for (let pi = 0; pi < pCount; pi++) {
        const v0 = pxC[pi]! + pxKx[pi]! * x0 + pxKy[pi]! * y0
        if (v0 < h0) h0 = v0
        const v1 = pxC[pi]! + pxKx[pi]! * x1 + pxKy[pi]! * y1
        if (v1 < h1) h1 = v1
      }
      out.vertex(x0, y0, base, nx, ny, 0)
      out.vertex(x1, y1, base, nx, ny, 0)
      out.vertex(x1, y1, h1, nx, ny, 255)
      out.vertex(x0, y0, base, nx, ny, 0)
      out.vertex(x1, y1, h1, nx, ny, 255)
      out.vertex(x0, y0, h0, nx, ny, 255)
    }
  }
  return true
}

function ringSign(ring: Pt[]): number {
  let sum = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    sum += ring[j]!.x * ring[i]!.y - ring[i]!.x * ring[j]!.y
  return Math.sign(sum)
}
