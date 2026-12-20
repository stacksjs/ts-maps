export interface GraticuleOptions {
  /** Latitude parallels to draw in degrees. Defaults to [-60, -30, 0, 30, 60]. */
  latitudes?: readonly number[]
  /** Longitude meridians to draw in degrees. Defaults to [-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150]. */
  longitudes?: readonly number[]
  /** Minimum latitude bound in degrees. Defaults to -60. */
  minLat?: number
  /** Maximum latitude bound in degrees. Defaults to 84. */
  maxLat?: number
  /** Minimum longitude bound in degrees. Defaults to -180. */
  minLon?: number
  /** Maximum longitude bound in degrees. Defaults to 180. */
  maxLon?: number
  /** Sampling step in degrees along curves so pseudocylindrical projections render smoothly. Defaults to 4. */
  step?: number
}

export interface WorldSphereOptions {
  /** Minimum latitude bound in degrees. Defaults to -60. */
  minLat?: number
  /** Maximum latitude bound in degrees. Defaults to 85. */
  maxLat?: number
  /** Sampling step in degrees along the eastern/western limb meridians. Defaults to 3. */
  step?: number
}

/**
 * Builds a GeoJSON Polygon covering the projected world ocean silhouette.
 * When rendered under a world GeoJSON layer on a pseudocylindrical CRS such as
 * `NaturalEarthCRS`, it draws the curved cartographic globe backdrop cleanly.
 */
export function createWorldSphereGeoJSON(options: WorldSphereOptions = {}): {
  type: 'Feature'
  properties: { kind: 'world-sphere' }
  geometry: { type: 'Polygon', coordinates: [Array<[number, number]>] }
} {
  const minLat = Math.max(-90, Math.min(89, options.minLat ?? -60))
  const maxLat = Math.max(minLat + 1, Math.min(90, options.maxLat ?? 85))
  const step = Math.max(1, Math.min(30, options.step ?? 3))
  const ring: Array<[number, number]> = []

  // Top parallel from west to east
  for (let lon = -180; lon <= 180; lon += step * 2)
    ring.push([lon, maxLat])
  if (ring[ring.length - 1][0] !== 180)
    ring.push([180, maxLat])

  // Eastern limb from north to south
  for (let lat = maxLat - step; lat >= minLat; lat -= step)
    ring.push([180, lat])
  if (ring[ring.length - 1][1] !== minLat)
    ring.push([180, minLat])

  // Bottom parallel from east to west
  for (let lon = 180 - step * 2; lon >= -180; lon -= step * 2)
    ring.push([lon, minLat])
  if (ring[ring.length - 1][0] !== -180)
    ring.push([-180, minLat])

  // Western limb from south to north
  for (let lat = minLat + step; lat <= maxLat; lat += step)
    ring.push([-180, lat])
  if (ring[ring.length - 1][1] !== maxLat)
    ring.push([-180, maxLat])

  return {
    type: 'Feature',
    properties: { kind: 'world-sphere' },
    geometry: {
      type: 'Polygon',
      coordinates: [ring],
    },
  }
}

/**
 * Builds a GeoJSON FeatureCollection of latitude parallels and longitude
 * meridians sampled at fine intervals so they curve accurately under
 * pseudocylindrical projections such as `NaturalEarthCRS`.
 */
export function createGraticuleGeoJSON(options: GraticuleOptions = {}): {
  type: 'FeatureCollection'
  features: Array<{
    type: 'Feature'
    properties: { kind: 'parallel' | 'meridian', value: number }
    geometry: { type: 'LineString', coordinates: Array<[number, number]> }
  }>
} {
  const minLat = Math.max(-90, Math.min(89, options.minLat ?? -60))
  const maxLat = Math.max(minLat + 1, Math.min(90, options.maxLat ?? 85))
  const minLon = Math.max(-180, Math.min(179, options.minLon ?? -180))
  const maxLon = Math.max(minLon + 1, Math.min(180, options.maxLon ?? 180))
  const step = Math.max(1, Math.min(30, options.step ?? 4))
  const latitudes = options.latitudes ?? [-60, -30, 0, 30, 60]
  const longitudes = options.longitudes ?? [-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150]

  const features: Array<{
    type: 'Feature'
    properties: { kind: 'parallel' | 'meridian', value: number }
    geometry: { type: 'LineString', coordinates: Array<[number, number]> }
  }> = []

  for (const lat of latitudes) {
    if (lat < minLat || lat > maxLat)
      continue
    const coords: Array<[number, number]> = []
    for (let lon = minLon; lon <= maxLon; lon += step)
      coords.push([lon, lat])
    if (coords[coords.length - 1][0] !== maxLon)
      coords.push([maxLon, lat])
    features.push({
      type: 'Feature',
      properties: { kind: 'parallel', value: lat },
      geometry: { type: 'LineString', coordinates: coords },
    })
  }

  for (const lon of longitudes) {
    if (lon < minLon || lon > maxLon)
      continue
    const coords: Array<[number, number]> = []
    for (let lat = minLat; lat <= maxLat; lat += step)
      coords.push([lon, lat])
    if (coords[coords.length - 1][1] !== maxLat)
      coords.push([lon, maxLat])
    features.push({
      type: 'Feature',
      properties: { kind: 'meridian', value: lon },
      geometry: { type: 'LineString', coordinates: coords },
    })
  }

  return {
    type: 'FeatureCollection',
    features,
  }
}
