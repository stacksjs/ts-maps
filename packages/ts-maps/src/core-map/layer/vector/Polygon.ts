import * as LineUtil from '../../geometry/LineUtil'
import * as PolyUtil from '../../geometry/PolyUtil'
import { LatLng } from '../../geo/LatLng'
import { Bounds } from '../../geometry/Bounds'
import { Point } from '../../geometry/Point'
import { Polyline } from './Polyline'

export class Polygon extends Polyline {
  isEmpty(): boolean {
    return !this._latlngs.length || !this._latlngs[0].length
  }

  getCenter(): LatLng {
    if (!this._map)
    throw new Error('Must add layer to map before using getCenter()')
    return PolyUtil.polygonCenter(this._defaultShape(), this._map.options.crs)
  }

  _convertLatLngs(latlngs: any[]): any[] {
    const result = super._convertLatLngs(latlngs)
    const len = result.length
    if (len >= 2 && result[0] instanceof LatLng && (result[0] as LatLng).equals(result[len - 1]))
    result.pop()
    return result
  }

  _setLatLngs(latlngs: any[]): void {
    super._setLatLngs(latlngs)
    if (LineUtil.isFlat(this._latlngs))
    this._latlngs = [this._latlngs]
  }

  _defaultShape(): any[] {
    return LineUtil.isFlat(this._latlngs[0]) ? this._latlngs[0] : this._latlngs[0][0]
  }

  _clipPoints(): void {
    const rawBounds = this._renderer._bounds
    const w = this.options!.weight
    const min = new Point(0, 0)
    min.x = rawBounds.min.x - w
    min.y = rawBounds.min.y - w
    const max = new Point(0, 0)
    max.x = rawBounds.max.x + w
    max.y = rawBounds.max.y + w
    const bounds = new Bounds(min, max)

    this._parts = []
    if (!this._pxBounds || !this._pxBounds.intersects(bounds))
      return

    if (this.options!.noClip) {
      this._parts = this._rings
      return
    }

    const rings = this._rings
    for (let i = 0, len = rings.length; i < len; i++) {
      const clipped = PolyUtil.clipPolygon(rings[i] as any, bounds, true)
      if (clipped.length)
        this._parts!.push(clipped)
    }
  }

  _updatePath(): void {
    this._renderer._updatePoly(this, true)
  }

  _containsPoint(p: Point): boolean {
    if (!this._pxBounds || !this._pxBounds.contains(p))
      return false

    let inside = false
    const px = p.x
    const py = p.y
    const parts = this._parts as Point[][]

    for (let i = 0, len = parts.length; i < len; i++) {
      const part = parts[i]!
      for (let j = 0, len2 = part.length, k = len2 - 1; j < len2; k = j++) {
        const p1 = part[j]!
        const p2 = part[k]!
        if (((p1.y > py) !== (p2.y > py)) && (px < (p2.x - p1.x) * (py - p1.y) / (p2.y - p1.y) + p1.x))
          inside = !inside
      }
    }

    return inside || super._containsPoint(p, true)
  }
}

Polygon.setDefaultOptions( { fill: true })
