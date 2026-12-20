import type { ProjectionLike } from './Projection.LonLat'
import { Bounds } from '../../geometry/Bounds'
import { Point } from '../../geometry/Point'
import { LatLng } from '../LatLng'

const DEG2RAD = Math.PI / 180
const RAD2DEG = 180 / Math.PI
const HALF_PI = Math.PI / 2

// Natural Earth I polynomial coefficients (Savric et al., 2011; Tom Patterson).
const A0 = 0.8707
const A1 = -0.131979
const A2 = -0.013791
const A3 = 0.003971
const A4 = -0.001529

const B0 = 1.007226
const B1 = 0.015085
const B2 = -0.044475
const B3 = 0.028874
const B4 = -0.005916

const C0 = B0
const C1 = 3 * B1
const C2 = 7 * B2
const C3 = 9 * B3
const C4 = 11 * B4

export const NATURAL_EARTH_MAX_X: number = A0 * Math.PI
export const NATURAL_EARTH_MAX_Y: number = HALF_PI * (
  B0 + (HALF_PI ** 2) * (B1 + (HALF_PI ** 4) * (B2 + (HALF_PI ** 2) * (B3 + (HALF_PI ** 2) * B4)))
)

/**
 * Natural Earth I pseudocylindrical world projection.
 * Preserves recognizable continent proportions without Web Mercator's polar
 * inflation or equirectangular horizontal stretching.
 */
export const NaturalEarth: ProjectionLike = {
  project(latlng: any): Point {
    const ll = new LatLng(latlng)
    const phi = Math.max(-HALF_PI, Math.min(HALF_PI, ll.lat * DEG2RAD))
    const lam = ll.lng * DEG2RAD
    const phi2 = phi * phi
    const phi4 = phi2 * phi2
    const x = lam * (A0 + phi2 * (A1 + phi2 * (A2 + phi4 * phi2 * (A3 + phi2 * A4))))
    const y = phi * (B0 + phi2 * (B1 + phi4 * (B2 + phi2 * (B3 + phi2 * B4))))
    return new Point(x, y)
  },
  unproject(point: any): LatLng {
    const p = new Point(point)
    const yc = Math.max(-NATURAL_EARTH_MAX_Y, Math.min(NATURAL_EARTH_MAX_Y, p.y))
    let phi = yc
    for (let i = 0; i < 12; i++) {
      const phi2 = phi * phi
      const phi4 = phi2 * phi2
      const f = phi * (B0 + phi2 * (B1 + phi4 * (B2 + phi2 * (B3 + phi2 * B4)))) - yc
      const df = C0 + phi2 * (C1 + phi4 * (C2 + phi2 * (C3 + phi2 * C4)))
      const delta = f / df
      phi -= delta
      if (Math.abs(delta) < 1e-12)
        break
    }
    phi = Math.max(-HALF_PI, Math.min(HALF_PI, phi))
    const phi2 = phi * phi
    const phi4 = phi2 * phi2
    const denom = A0 + phi2 * (A1 + phi2 * (A2 + phi4 * phi2 * (A3 + phi2 * A4)))
    const lam = p.x / denom
    return new LatLng(phi * RAD2DEG, lam * RAD2DEG)
  },
  bounds: new Bounds([-NATURAL_EARTH_MAX_X, -NATURAL_EARTH_MAX_Y], [NATURAL_EARTH_MAX_X, NATURAL_EARTH_MAX_Y]),
}
