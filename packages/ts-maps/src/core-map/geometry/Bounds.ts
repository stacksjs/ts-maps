import type { PointLike } from './Point'
import { Point, toPoint } from './Point'

export type BoundsLike = Bounds | [PointLike, PointLike] | Point[] | PointLike[]

// Represents a rectangular area in pixel coordinates.
export class Bounds {
  min!: Point
  max!: Point

  constructor(a?: BoundsLike | PointLike, b?: PointLike) {
    if (!a)
    return

    if (a instanceof Bounds) {
      // eslint-disable-next-line no-constructor-return
      return a as Bounds
    }

    if (b) {
      this.extend(a)
      this.extend(b)
      return
    }

    const points = a as any[]
    for (let i = 0, len = points.length; i < len; i++) {
      this.extend(points[i])
    }
  }

  extend(obj: any): this {
    if (!obj)
      return this

    let minX: number
    let minY: number
    let maxX: number
    let maxY: number
    if (obj instanceof Point) {
      minX = maxX = obj.x
      minY = maxY = obj.y
    }
    else if ((Array.isArray(obj) && typeof obj[0] === 'number') || 'x' in obj) {
      const pt = toPoint(obj)
      minX = maxX = pt.x
      minY = maxY = pt.y
    }
    else {
      const b = obj instanceof Bounds ? obj : new Bounds(obj)
      if (!b.min || !b.max)
        return this
      minX = b.min.x
      minY = b.min.y
      maxX = b.max.x
      maxY = b.max.y
    }

    if (!this.min && !this.max) {
      const minP = new Point(0, 0)
      minP.x = minX
      minP.y = minY
      const maxP = new Point(0, 0)
      maxP.x = maxX
      maxP.y = maxY
      this.min = minP
      this.max = maxP
    }
    else {
      this.min.x = Math.min(minX, this.min.x)
      this.max.x = Math.max(maxX, this.max.x)
      this.min.y = Math.min(minY, this.min.y)
      this.max.y = Math.max(maxY, this.max.y)
    }
    return this
  }

  getCenter(round?: boolean): Point {
    return new Point((this.min.x + this.max.x) / 2, (this.min.y + this.max.y) / 2, round)
  }

  getBottomLeft(): Point {
    return new Point(this.min.x, this.max.y)
  }

  getTopRight(): Point {
    return new Point(this.max.x, this.min.y)
  }

  getTopLeft(): Point {
    return this.min
  }

  getBottomRight(): Point {
    return this.max
  }

  getSize(): Point {
    return this.max.subtract(this.min)
  }

  contains(obj: any): boolean {
    if (obj instanceof Point)
      return obj.x >= this.min.x && obj.x <= this.max.x && obj.y >= this.min.y && obj.y <= this.max.y

    let min: Point
    let max: Point
    if (obj instanceof Bounds) {
      min = obj.min
      max = obj.max
    }
    else if (Array.isArray(obj) && typeof obj[0] === 'number') {
      const pt = toPoint(obj)
      return pt.x >= this.min.x && pt.x <= this.max.x && pt.y >= this.min.y && pt.y <= this.max.y
    }
    else {
      const b = new Bounds(obj)
      min = b.min
      max = b.max
    }

    return min.x >= this.min.x && max.x <= this.max.x && min.y >= this.min.y && max.y <= this.max.y
  }

  intersects(bounds: BoundsLike | PointLike): boolean {
    const b = bounds instanceof Bounds ? bounds : new Bounds(bounds as any)
    const min = this.min
    const max = this.max
    const min2 = b.min
    const max2 = b.max
    return max2.x >= min.x && min2.x <= max.x && max2.y >= min.y && min2.y <= max.y
  }

  overlaps(bounds: BoundsLike | PointLike): boolean {
    const b = bounds instanceof Bounds ? bounds : new Bounds(bounds as any)
    const min = this.min
    const max = this.max
    const min2 = b.min
    const max2 = b.max
    return max2.x > min.x && min2.x < max.x && max2.y > min.y && min2.y < max.y
  }

  isValid(): boolean {
    return !!(this.min && this.max)
  }

  pad(bufferRatio: number): Bounds {
    const min = this.min
    const max = this.max
    const heightBuffer = Math.abs(min.x - max.x) * bufferRatio
    const widthBuffer = Math.abs(min.y - max.y) * bufferRatio
    return new Bounds(
    new Point(min.x - heightBuffer, min.y - widthBuffer),
    new Point(max.x + heightBuffer, max.y + widthBuffer),
    )
  }

  equals(bounds: BoundsLike | PointLike | null | undefined): boolean {
    if (!bounds)
    return false
    const b = new Bounds(bounds as any)
    return this.min.equals(b.getTopLeft()) && this.max.equals(b.getBottomRight())
  }
}

export function toBounds(a?: BoundsLike | PointLike, b?: PointLike): Bounds {
  if (!a || a instanceof Bounds)
  return a as Bounds
  return new Bounds(a, b)
}
