// Symbol placement geometry.
//
// Pure functions, deliberately: placement is the part of label rendering most
// worth testing, and it is untestable if it only exists inside a canvas draw
// call. Everything here works in whatever pixel space the caller hands it.

export type TextAnchor
  = | 'center'
    | 'left'
    | 'right'
    | 'top'
    | 'bottom'
    | 'top-left'
    | 'top-right'
    | 'bottom-left'
    | 'bottom-right'

export interface Vec {
  x: number
  y: number
}

/**
 * Where the text box's top-left corner goes, relative to the anchor point.
 *
 * `text-anchor` names the part of the label that touches the anchor, so
 * `'left'` puts the label's left edge on the point and the text runs to the
 * right — the opposite of what the name suggests at first glance.
 */
export function anchorOffset(anchor: TextAnchor, width: number, height: number): Vec {
  let x: number
  let y: number

  switch (anchor) {
    case 'left':
    case 'top-left':
    case 'bottom-left':
      x = 0
      break
    case 'right':
    case 'top-right':
    case 'bottom-right':
      x = -width
      break
    default:
      x = -width / 2
  }

  switch (anchor) {
    case 'top':
    case 'top-left':
    case 'top-right':
      y = 0
      break
    case 'bottom':
    case 'bottom-left':
    case 'bottom-right':
      y = -height
      break
    default:
      y = -height / 2
  }

  return { x, y }
}

/** Normalise `text-offset` (ems, [x, y]) into pixels at a given text size. */
export function offsetPixels(offset: unknown, textSize: number): Vec {
  if (!Array.isArray(offset) || offset.length < 2)
    return { x: 0, y: 0 }
  const x = Number(offset[0])
  const y = Number(offset[1])
  return {
    x: Number.isFinite(x) ? x * textSize : 0,
    y: Number.isFinite(y) ? y * textSize : 0,
  }
}

/**
 * The axis-aligned box covering a rectangle rotated about a point.
 *
 * Collision uses axis-aligned boxes, so a rotated label needs the bounds of
 * its rotated corners rather than its unrotated ones — otherwise a label at
 * 45° reserves a box far smaller than the ink it actually lays down.
 */
export function rotatedBounds(x: number, y: number, width: number, height: number, angle: number, originX: number = x, originY: number = y): { minX: number, minY: number, maxX: number, maxY: number } {
  if (angle === 0) {
    return {
      minX: width >= 0 ? x : x + width,
      minY: height >= 0 ? y : y + height,
      maxX: width >= 0 ? x + width : x,
      maxY: height >= 0 ? y + height : y,
    }
  }
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const dx0 = x - originX
  const dy0 = y - originY
  const dx1 = dx0 + width
  const dy1 = dy0 + height

  const x0 = originX + dx0 * cos - dy0 * sin
  const y0 = originY + dx0 * sin + dy0 * cos
  const x1 = originX + dx1 * cos - dy0 * sin
  const y1 = originY + dx1 * sin + dy0 * cos
  const x2 = originX + dx1 * cos - dy1 * sin
  const y2 = originY + dx1 * sin + dy1 * cos
  const x3 = originX + dx0 * cos - dy1 * sin
  const y3 = originY + dx0 * sin + dy1 * cos

  return {
    minX: Math.min(x0, x1, x2, x3),
    minY: Math.min(y0, y1, y2, y3),
    maxX: Math.max(x0, x1, x2, x3),
    maxY: Math.max(y0, y1, y2, y3),
  }
}

export interface PlacedGlyph {
  /** Baseline origin of the glyph. */
  x: number
  y: number
  /** Rotation in radians, tangent to the line at this point. */
  angle: number
  /** Index into the advances array this placement came from. */
  index: number
}

export interface LinePlacementOptions {
  /** Per-glyph horizontal advances, in the same pixel space as the line. */
  advances: number[]
  /** Distance along the line at which the label's first glyph starts. */
  start: number
  /**
   * Largest angle change, in degrees, tolerated between the first and last
   * glyph of the label. Text that bends more than this is unreadable and is
   * better dropped than drawn. Mapbox's default is 45.
   */
  maxAngle?: number
  /**
   * Flip a label that would otherwise read right-to-left. Street names should
   * never appear upside-down just because the geometry was digitised the other
   * way. Default true.
   */
  keepUpright?: boolean
}

/** Total length of a polyline. */
export function lineLength(line: Vec[]): number {
  let total = 0
  for (let i = 1; i < line.length; i++) {
    const dx = line[i]!.x - line[i - 1]!.x
    const dy = line[i]!.y - line[i - 1]!.y
    total += Math.sqrt(dx * dx + dy * dy)
  }
  return total
}

/** The point and tangent angle at a distance along a polyline, or null past its end. */
export function pointAtDistance(line: Vec[], distance: number): (Vec & { angle: number }) | null {
  if (line.length < 2 || distance < 0)
    return null

  let travelled = 0
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!
    const b = line[i]!
    const dx = b.x - a.x
    const dy = b.y - a.y
    const segment = Math.sqrt(dx * dx + dy * dy)
    if (segment === 0)
      continue

    if (travelled + segment >= distance) {
      const t = (distance - travelled) / segment
      return { x: a.x + dx * t, y: a.y + dy * t, angle: Math.atan2(dy, dx) }
    }
    travelled += segment
  }
  return null
}

/**
 * Lay glyphs along a line, one per advance, each rotated to the local tangent.
 *
 * Returns null when the label does not fit, or bends past `maxAngle` — both
 * are "don't draw this here" answers, and the caller is expected to try the
 * next candidate position rather than force it.
 */
export function placeGlyphsAlongLine(line: Vec[], options: LinePlacementOptions): PlacedGlyph[] | null {
  const { advances, start } = options
  const count = advances.length
  const lineLen = line.length
  if (!count || lineLen < 2 || start < 0)
    return null

  let total = 0
  for (let i = 0; i < count; i++)
    total += advances[i]!

  // Walk once to locate `start` and `start + total` — validates fit and
  // resolves upright orientation without scanning the polyline from vertex 0
  // for every glyph (O(V + G) instead of O(V * G)).
  let startSeg = -1
  let startTravelled = 0
  let fromX = 0
  let toX = 0
  let foundEnd = false
  let travelled = 0
  const endDist = start + total

  for (let i = 1; i < lineLen; i++) {
    const a = line[i - 1]!
    const b = line[i]!
    const dx = b.x - a.x
    const dy = b.y - a.y
    const seg = Math.sqrt(dx * dx + dy * dy)
    if (seg === 0)
      continue

    const nextTravelled = travelled + seg
    if (startSeg === -1 && nextTravelled >= start) {
      startSeg = i
      startTravelled = travelled
      fromX = a.x + dx * ((start - travelled) / seg)
    }
    if (nextTravelled >= endDist) {
      toX = a.x + dx * ((endDist - travelled) / seg)
      foundEnd = true
      break
    }
    travelled = nextTravelled
  }

  if (startSeg === -1 || !foundEnd)
    return null

  const maxAngle = ((options.maxAngle ?? 45) * Math.PI) / 180
  const flip = options.keepUpright !== false && toX < fromX

  const placed: PlacedGlyph[] = new Array(count)
  let cursor = start
  let firstAngle: number | null = null

  // Monotonic segment walker starting at `startSeg`.
  let segIdx = startSeg
  let segTravelled = startTravelled
  let segA = line[segIdx - 1]!
  let segB = line[segIdx]!
  let segDx = segB.x - segA.x
  let segDy = segB.y - segA.y
  let segLength = Math.sqrt(segDx * segDx + segDy * segDy)
  let segInvLen = segLength > 0 ? 1 / segLength : 0
  let segDirty = true
  let segAngle = 0
  let segCos = 1
  let segSin = 0

  for (let i = 0; i < count; i++) {
    const index = flip ? count - 1 - i : i
    const advance = advances[index]!
    const halfAdvance = advance * 0.5
    const target = cursor + halfAdvance

    while (segTravelled + segLength < target) {
      segTravelled += segLength
      segIdx++
      if (segIdx >= lineLen)
        return null
      segA = line[segIdx - 1]!
      segB = line[segIdx]!
      segDx = segB.x - segA.x
      segDy = segB.y - segA.y
      segLength = Math.sqrt(segDx * segDx + segDy * segDy)
      segInvLen = segLength > 0 ? 1 / segLength : 0
      segDirty = true
    }
    if (segLength === 0)
      return null

    if (segDirty) {
      const rawAngle = Math.atan2(segDy, segDx)
      segAngle = flip ? rawAngle + Math.PI : rawAngle
      if (firstAngle === null) {
        firstAngle = segAngle
      }
      else {
        // Signed difference wrapped to [-π, π], so a label crossing due-west
        // isn't rejected for the 2π discontinuity.
        const delta = Math.abs(((segAngle - firstAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI)
        if (delta > maxAngle)
          return null
      }
      // Unit tangent along the glyph direction avoids Math.cos/Math.sin completely!
      segCos = flip ? -segDx * segInvLen : segDx * segInvLen
      segSin = flip ? -segDy * segInvLen : segDy * segInvLen
      segDirty = false
    }

    const t = (target - segTravelled) * segInvLen
    const px = segA.x + segDx * t
    const py = segA.y + segDy * t

    // The glyph is drawn from its own left edge, so step back half an advance
    // from the sample point taken at the glyph's centre.
    const outIdx = flip ? count - 1 - i : i
    placed[outIdx] = {
      x: px - segCos * halfAdvance,
      y: py - segSin * halfAdvance,
      angle: segAngle,
      index,
    }
    cursor += advance
  }

  return placed
}

/**
 * Distances along a line at which to attempt a repeated label.
 *
 * A long road gets its name several times rather than once in the middle,
 * which is what makes a street findable when only part of it is on screen.
 */
export function repeatDistances(length: number, labelWidth: number, spacing: number): number[] {
  const usable = length - labelWidth
  if (usable < 0)
    return []
  // Centre the single placement when the line is too short to repeat.
  if (spacing <= 0 || usable < spacing)
    return [usable / 2]

  const distances: number[] = []
  for (let d = spacing / 2; d <= usable; d += spacing)
    distances.push(d)
  return distances.length ? distances : [usable / 2]
}
