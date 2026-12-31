// Encoded polylines, as Google, OSRM, Valhalla and OpenTripPlanner send
// route shapes: precision 5 by default, 6 for Valhalla and OSRM's
// `polyline6`.

import type { LatLngLike } from './types'

/** The points of an encoded polyline. */
export function decodePolyline(encoded: string, precision: number = 5): LatLngLike[] {
  const invFactor = 1 / (10 ** precision)
  const len = encoded.length
  let index = 0
  let lat = 0
  let lng = 0
  const out: LatLngLike[] = []
  while (index < len) {
    let shift = 0
    let result = 0
    let byte = 0
    let truncated = false
    do {
      if (index >= len || shift >= 35) {
        truncated = true
        break
      }
      byte = encoded.charCodeAt(index++) - 63
      if (byte < 0) {
        truncated = true
        break
      }
      result |= (byte & 0x1F) << shift
      shift += 5
    } while (byte >= 0x20)
    if (truncated) break
    lat += (result & 1) ? ~(result >> 1) : (result >> 1)

    shift = 0
    result = 0
    do {
      if (index >= len || shift >= 35) {
        truncated = true
        break
      }
      byte = encoded.charCodeAt(index++) - 63
      if (byte < 0) {
        truncated = true
        break
      }
      result |= (byte & 0x1F) << shift
      shift += 5
    } while (byte >= 0x20)
    if (truncated) break
    lng += (result & 1) ? ~(result >> 1) : (result >> 1)

    out.push({ lat: lat * invFactor, lng: lng * invFactor })
  }
  return out
}

// Reusable scratch codes buffer for chunked String.fromCharCode without rope churn.
const POLY_CODES: number[] = []

/** Points as an encoded polyline, for a service that takes one. */
export function encodePolyline(points: readonly LatLngLike[], precision: number = 5): string {
  const factor = 10 ** precision
  const n = points.length
  if (n === 0)
    return ''
  let lat = 0
  let lng = 0
  let out = ''
  POLY_CODES.length = 0
  for (let i = 0; i < n; i++) {
    const p = points[i]!
    const y = Math.round(p.lat * factor)
    const x = Math.round(p.lng * factor)

    let d = y - lat
    let value = (d < 0 ? ~(d << 1) : d << 1) >>> 0
    while (value >= 0x20) {
      POLY_CODES.push((0x20 | (value & 0x1F)) + 63)
      value >>>= 5
    }
    POLY_CODES.push(value + 63)

    d = x - lng
    value = (d < 0 ? ~(d << 1) : d << 1) >>> 0
    while (value >= 0x20) {
      POLY_CODES.push((0x20 | (value & 0x1F)) + 63)
      value >>>= 5
    }
    POLY_CODES.push(value + 63)

    lat = y
    lng = x

    if (POLY_CODES.length >= 4096) {
      out += String.fromCharCode(...POLY_CODES)
      POLY_CODES.length = 0
    }
  }
  if (POLY_CODES.length > 0) {
    out += String.fromCharCode(...POLY_CODES)
    POLY_CODES.length = 0
  }
  return out
}
