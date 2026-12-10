// Geodesic area.
//
// A territory game's whole economy is measured in square metres, so this is
// not a place for the flat approximation. Projecting to Web Mercator and
// measuring there inflates area by `1 / cos²(latitude)` — about 1.7× at 40°,
// over 4× at 60° — which would make the same lap around a park worth twice as
// much in Stockholm as in Barcelona.
//
// The formula below measures on the sphere instead, so a loop is worth what it
// is worth wherever it was run.

/** Mean Earth radius in metres, as WGS 84 defines it. */
export const EARTH_RADIUS = 6371008.8

export type Position = [number, number] | number[]
export type Ring = Position[]
export type Polygon = Ring[]
export type MultiPolygon = Polygon[]

const RAD = Math.PI / 180
const HALF_RAD = Math.PI / 360
const HALF_R2_RAD = (EARTH_RADIUS * EARTH_RADIUS * RAD) / 2
const TWO_R = 2 * EARTH_RADIUS

/**
 * Signed area of one ring in square metres, positive when it winds
 * counter-clockwise.
 *
 * Signed rather than absolute because the sign is what distinguishes a hole
 * from an outer ring, and a territory with a lake in it is a shape this has to
 * measure correctly.
 *
 * Coordinates are `[longitude, latitude]`, the order GeoJSON uses.
 */
export function ringArea(ring: Ring): number {
  const len = ring.length
  if (len < 3)
    return 0

  // Spherical excess, in the form used for polygons on a sphere: carry sin(lat)
  // across consecutive vertices so each vertex computes Math.sin once instead of twice.
  let total = 0
  let p1 = ring[0]!
  let sin1 = Math.sin(p1[1]! * RAD)
  const firstSin = sin1
  for (let i = 0; i < len; i++) {
    const nextIdx = i + 1
    const p2 = nextIdx < len ? ring[nextIdx]! : ring[0]!
    const sin2 = nextIdx < len ? Math.sin(p2[1]! * RAD) : firstSin
    // The longitude difference is taken the short way round.
    let dLng = p2[0]! - p1[0]!
    if (dLng > 180)
      dLng -= 360
    else if (dLng < -180)
      dLng += 360
    total += dLng * (2 + sin1 + sin2)
    p1 = p2
    sin1 = sin2
  }

  return total * HALF_R2_RAD
}

/**
 * Area of a polygon in square metres: its outer ring less its holes.
 *
 * Ring winding is not trusted — a track recorded by a runner going clockwise
 * is as valid as one going the other way, and GeoJSON from the wild is
 * inconsistent about it. The first ring is taken as the outer one and the rest
 * as holes, which is what the GeoJSON specification says they are.
 */
export function polygonArea(polygon: Polygon): number {
  if (polygon.length === 0)
    return 0

  let total = Math.abs(ringArea(polygon[0]))
  for (let i = 1; i < polygon.length; i++)
    total -= Math.abs(ringArea(polygon[i]))

  return Math.max(0, total)
}

/** Area of a multipolygon in square metres. */
export function multiPolygonArea(multi: MultiPolygon): number {
  let total = 0
  for (const polygon of multi)
    total += polygonArea(polygon)
  return total
}

/**
 * Perimeter of a ring in metres.
 *
 * Useful next to the area: two territories of the same size but very different
 * perimeters were earned by quite different runs.
 */
export function ringPerimeter(ring: Ring, closed = true): number {
  const len = ring.length
  const end = closed ? len : len - 1
  if (end <= 0)
    return 0
  let total = 0
  let p1 = ring[0]!
  let cos1 = Math.cos(p1[1]! * RAD)
  const firstCos = cos1
  for (let i = 0; i < end; i++) {
    const nextIdx = i + 1
    const p2 = nextIdx < len ? ring[nextIdx]! : ring[0]!
    const cos2 = nextIdx < len ? Math.cos(p2[1]! * RAD) : firstCos
    const sLat = Math.sin((p2[1]! - p1[1]!) * HALF_RAD)
    const sLng = Math.sin((p2[0]! - p1[0]!) * HALF_RAD)
    const h = sLat * sLat + sLng * sLng * cos1 * cos2
    total += TWO_R * Math.asin(h >= 1 ? 1 : Math.sqrt(h))
    p1 = p2
    cos1 = cos2
  }
  return total
}

/** Great-circle distance between two `[lng, lat]` positions, in metres. */
export function haversine(a: Position, b: Position): number {
  const sLat = Math.sin((b[1]! - a[1]!) * HALF_RAD)
  const sLng = Math.sin((b[0]! - a[0]!) * HALF_RAD)
  const h = sLat * sLat + sLng * sLng * Math.cos(a[1]! * RAD) * Math.cos(b[1]! * RAD)
  return TWO_R * Math.asin(h >= 1 ? 1 : Math.sqrt(h))
}

export interface FormatAreaOptions {
  /**
   * Metric or imperial. Defaults to metric — a running app usually follows the
   * viewer's locale, and the caller knows it and this does not.
   */
  units?: 'metric' | 'imperial'
  /** Locale for the number itself. Defaults to the runtime's. */
  locale?: string
}

/**
 * Square metres as something to put on a screen.
 *
 * The unit is chosen for the magnitude, because a territory game spans four
 * orders of it: a small block is a few thousand square metres, a good long run
 * encloses a couple of square kilometres, and "0.004 km²" tells a player
 * nothing they can feel.
 */
export function formatArea(squareMetres: number, options: FormatAreaOptions = {}): string {
  const locale = options.locale
  const value = Math.max(0, squareMetres)

  if (options.units === 'imperial') {
    const squareFeet = value * 10.763910417
    if (squareFeet < 43560)
      return `${round(squareFeet, 0).toLocaleString(locale)} ft²`
    const acres = value / 4046.8564224
    if (acres < 640)
      return `${round(acres, acres < 10 ? 2 : 1).toLocaleString(locale)} acres`
    return `${round(value / 2589988.110336, 2).toLocaleString(locale)} mi²`
  }

  if (value < 10000)
    return `${round(value, 0).toLocaleString(locale)} m²`
  if (value < 1000000)
    return `${round(value / 10000, value < 100000 ? 2 : 1).toLocaleString(locale)} ha`
  return `${round(value / 1000000, value < 10000000 ? 2 : 1).toLocaleString(locale)} km²`
}

/** Metres as something to put on a screen. */
export function formatDistance(metres: number, options: FormatAreaOptions = {}): string {
  const locale = options.locale
  const value = Math.max(0, metres)

  if (options.units === 'imperial') {
    const miles = value / 1609.344
    if (miles < 0.1)
      return `${round(value * 3.280839895, 0).toLocaleString(locale)} ft`
    return `${round(miles, 2).toLocaleString(locale)} mi`
  }

  if (value < 1000)
    return `${round(value, 0).toLocaleString(locale)} m`
  return `${round(value / 1000, 2).toLocaleString(locale)} km`
}

function round(value: number, places: number): number {
  const factor = 10 ** places
  return Math.round(value * factor) / factor
}
