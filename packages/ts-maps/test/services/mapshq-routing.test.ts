import type { RecordedRequest } from '../../src/testing'
import { describe, expect, it } from 'bun:test'
import {
  MapsHQAuthError,
  MapsHQDirections,
  MapsHQElevation,
  MapsHQError,
  MapsHQIsochrone,
  MapsHQMatrix,
  MapsHQQuotaError,
} from '../../src/core-map/services'
import { mockFetch } from '../../src/testing'

/**
 * MapsHQ's routing endpoints (#173 to #178 in MapsHQ) through ts-maps'
 * provider interfaces, against a backend that answers as MapsHQ's actions
 * do: `{ routes }`, `{ durations, distances }` with `null` for a pair it
 * cannot route, `{ isochrones }` and `{ elevations }`, each with the routing
 * attribution, problem-style errors otherwise.
 */

const KEY = 'mapshq_sk_test_routing'
const BASE = 'https://api.mapshq.test'
const ATTRIBUTION = 'Routing data © OpenStreetMap contributors (ODbL 1.0)'

const A = { lat: 38.8977, lng: -77.0365 }
const B = { lat: 38.8893, lng: -77.0502 }
const C = { lat: 38.8814, lng: -77.0365 }

/** What `POST /v1/directions` answers for two legs: ts-maps `Route`s with `{lat, lng}` geometry. */
const ROUTE = {
  distance: 2900,
  duration: 410,
  geometry: [A, B, C],
  steps: [
    { distance: 1500, duration: 200, instruction: 'Head west on Pennsylvania Avenue NW', geometry: [A, B], maneuver: 'depart', name: 'Pennsylvania Avenue NW', lanes: [{ indications: ['straight'], valid: true }] },
    { distance: 1400, duration: 210, instruction: 'Turn left onto 15th Street SW', geometry: [B, C], maneuver: 'turn-left', name: '15th Street SW' },
    { distance: 0, duration: 0, instruction: 'You have arrived', geometry: [C], maneuver: 'arrive' },
  ],
  legs: [
    { distance: 1500, duration: 200, geometry: [A, B], steps: [] },
    { distance: 1400, duration: 210, geometry: [B, C], steps: [] },
  ],
}

function problem(status: number, code: string, extra: Record<string, unknown> = {}): Response {
  return Response.json({ code, message: code.replace(/_/g, ' '), ...extra }, { status, headers: { 'X-Request-Id': 'req_routing' } })
}

function backend(override?: (request: RecordedRequest) => Response | undefined): ReturnType<typeof mockFetch> {
  return mockFetch((request) => {
    const replaced = override?.(request)
    if (replaced)
      return replaced
    if (request.headers['x-mapshq-key'] !== KEY)
      return problem(401, 'invalid_key')
    const url = new URL(request.url)
    const body = request.body ? JSON.parse(request.body) : {}
    switch (`${request.method} ${url.pathname}`) {
      case 'POST /v1/directions':
        return Response.json({ routes: body.alternatives ? [ROUTE, { ...ROUTE, distance: 3100, legs: undefined }] : [ROUTE], profile: body.profile, language: body.language ?? 'en-US', attribution: ATTRIBUTION })
      case 'POST /v1/matrix':
        return Response.json({
          durations: body.metric === 'distance' ? undefined : body.origins.map((_: string, i: number) => body.destinations.map((_: string, j: number) => (i === 1 && j === 1 ? null : 60 * (i + j + 1)))),
          distances: body.metric === 'time' ? undefined : body.origins.map(() => body.destinations.map(() => 1000)),
          elements: body.origins.length * body.destinations.length,
          profile: body.profile,
          attribution: ATTRIBUTION,
        })
      case 'GET /v1/isochrone': {
        const contours = url.searchParams.get('contours')!.split(',').map(Number)
        return Response.json({
          type: 'FeatureCollection',
          features: [],
          isochrones: contours.map(contour => ({ contour, geometry: [A, B, C, A], ...(contour > 10 ? { holes: [[B, C, B]] } : {}) })),
          attribution: ATTRIBUTION,
        })
      }
      case 'POST /v1/elevation':
        return Response.json({ mode: 'points', elevations: body.points.map((_: string, i: number) => (i === 2 ? null : 10 + i)), attribution: 'Elevation © Copernicus WorldDEM-30' })
      default:
        return problem(404, 'not_found')
    }
  })
}

const options = (fetcher: typeof fetch) => ({ apiKey: KEY, baseUrl: BASE, fetch: fetcher })

describe('MapsHQDirections', () => {
  it('routes through every waypoint as ts-maps routes, with the key in the header', async () => {
    const fetcher = backend()
    const directions = new MapsHQDirections(options(fetcher))
    const routes = await directions.getDirections([A, B, C], { profile: 'cycling', language: 'de', departAt: new Date('2026-12-08T09:00:00Z') })

    expect(directions.name).toBe('mapshq')
    expect(routes).toHaveLength(1)
    expect(routes[0]!.distance).toBe(2900)
    expect(routes[0]!.geometry).toEqual([A, B, C])
    expect(routes[0]!.steps.map(step => step.maneuver)).toEqual(['depart', 'turn-left', 'arrive'])
    expect(routes[0]!.steps[0]!.lanes).toEqual([{ indications: ['straight'], valid: true }])
    expect(routes[0]!.legs).toHaveLength(2)
    expect(directions.attribution).toBe(ATTRIBUTION)

    const [request] = fetcher.requests
    expect(request!.method).toBe('POST')
    expect(request!.url).toBe(`${BASE}/v1/directions`)
    expect(request!.url).not.toContain(KEY)
    expect(JSON.parse(request!.body!)).toEqual({
      waypoints: ['38.8977,-77.0365', '38.8893,-77.0502', '38.8814,-77.0365'],
      profile: 'cycling',
      language: 'de',
      departAt: '2026-12-08T09:00:00.000Z',
    })
  })

  it('sends the trip\'s session token, so reroutes in one trip are billed once', async () => {
    const fetcher = backend()
    const directions = new MapsHQDirections(options(fetcher))
    await directions.getDirections([A, C], { sessionToken: 'trip-7d1c' })
    await directions.getDirections([B, C], { sessionToken: 'trip-7d1c' })
    expect(fetcher.requests.map(r => JSON.parse(r.body!).session_token)).toEqual(['trip-7d1c', 'trip-7d1c'])
  })

  it('asks for alternatives only when told to, and drives by default', async () => {
    const fetcher = backend()
    const routes = await new MapsHQDirections(options(fetcher)).getDirections([A, C], { alternatives: true })
    expect(routes).toHaveLength(2)
    expect(JSON.parse(fetcher.requests[0]!.body!)).toEqual({ waypoints: ['38.8977,-77.0365', '38.8814,-77.0365'], profile: 'driving', alternatives: true })
  })

  it('refuses what MapsHQ cannot route before asking it', async () => {
    const fetcher = backend()
    const directions = new MapsHQDirections(options(fetcher))
    await expect(directions.getDirections([A])).rejects.toThrow('at least two waypoints')
    await expect(directions.getDirections([A, B], { profile: 'transit' })).rejects.toThrow('no transit directions')
    await expect(directions.getDirections([A, B], { arriveBy: new Date() })).rejects.toThrow('not an arrival time')
    expect(fetcher.requests).toHaveLength(0)
  })

  it('rejects an answer whose geometry is not coordinates', async () => {
    const fetcher = backend(() => Response.json({ routes: [{ ...ROUTE, geometry: 'u{~vFvyys@fS]' }] }))
    await expect(new MapsHQDirections(options(fetcher)).getDirections([A, B])).rejects.toBeInstanceOf(MapsHQError)
  })

  it('surfaces MapsHQ\'s errors typed', async () => {
    await expect(new MapsHQDirections({ ...options(backend()), apiKey: 'mapshq_sk_wrong' }).getDirections([A, B])).rejects.toBeInstanceOf(MapsHQAuthError)
    const quota = backend(() => problem(429, 'quota_exceeded', { upgrade_url: 'https://mapshq.org/pricing' }))
    await expect(new MapsHQDirections(options(quota)).getDirections([A, B])).rejects.toBeInstanceOf(MapsHQQuotaError)
    const invalid = backend(() => problem(400, 'invalid_parameter', { param: 'waypoints' }))
    const error = await new MapsHQDirections(options(invalid)).getDirections([A, B]).catch(e => e)
    expect(error).toBeInstanceOf(MapsHQError)
    expect(error.param).toBe('waypoints')
    expect(error.requestId).toBe('req_routing')
  })

  it('stops when its signal is aborted', async () => {
    const controller = new AbortController()
    const pending = new MapsHQDirections(options(backend())).getDirections([A, B], { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('MapsHQMatrix', () => {
  it('answers every origin to every destination, an unroutable pair as unreachable', async () => {
    const fetcher = backend()
    const matrix = new MapsHQMatrix(options(fetcher))
    const result = await matrix.getMatrix([A, B], [B, C], { profile: 'walking' })
    expect(result.durations).toEqual([[60, 120], [120, Number.POSITIVE_INFINITY]])
    expect(result.distances).toBeUndefined()
    expect(matrix.attribution).toBe(ATTRIBUTION)
    expect(JSON.parse(fetcher.requests[0]!.body!)).toEqual({ origins: ['38.8977,-77.0365', '38.8893,-77.0502'], destinations: ['38.8893,-77.0502', '38.8814,-77.0365'], profile: 'walking', metric: 'time' })
  })

  it('asks for distances when the metric is distance', async () => {
    const result = await new MapsHQMatrix(options(backend())).getMatrix([A], [B, C], { metric: 'distance' })
    expect(result).toEqual({ distances: [[1000, 1000]] })
  })

  it('needs an origin and a destination', async () => {
    await expect(new MapsHQMatrix(options(backend())).getMatrix([], [A])).rejects.toThrow('at least one origin')
  })
})

describe('MapsHQIsochrone', () => {
  it('returns one ring per contour, holes kept, with the options in the query', async () => {
    const fetcher = backend()
    const isochrone = new MapsHQIsochrone(options(fetcher))
    const polygons = await isochrone.getIsochrones(A, { contours: [5, 15], profile: 'cycling', denoise: 0.5, generalize: 50 })
    expect(polygons.map(p => p.contour)).toEqual([5, 15])
    expect(polygons[0]!.geometry).toEqual([A, B, C, A])
    expect(polygons[0]!.holes).toBeUndefined()
    expect(polygons[1]!.holes).toEqual([[B, C, B]])
    expect(isochrone.attribution).toBe(ATTRIBUTION)
    const query = new URL(fetcher.requests[0]!.url).searchParams
    expect(Object.fromEntries(query)).toEqual({ center: '38.8977,-77.0365', profile: 'cycling', contours: '5,15', contourMetric: 'time', denoise: '0.5', generalize: '50' })
  })

  it('needs a contour', async () => {
    await expect(new MapsHQIsochrone(options(backend())).getIsochrones(A, { contours: [] })).rejects.toThrow('at least one contour')
  })
})

describe('MapsHQElevation', () => {
  it('answers a height per point, null outside the model\'s coverage', async () => {
    const fetcher = backend()
    const elevation = new MapsHQElevation(options(fetcher))
    expect(await elevation.getElevations([A, B, C])).toEqual([10, 11, null])
    expect(elevation.attribution).toBe('Elevation © Copernicus WorldDEM-30')
    expect(JSON.parse(fetcher.requests[0]!.body!)).toEqual({ points: ['38.8977,-77.0365', '38.8893,-77.0502', '38.8814,-77.0365'] })
  })

  it('asks nothing for no points, and refuses an answer of the wrong length', async () => {
    const fetcher = backend()
    expect(await new MapsHQElevation(options(fetcher)).getElevations([])).toEqual([])
    expect(fetcher.requests).toHaveLength(0)
    const short = backend(() => Response.json({ elevations: [1] }))
    await expect(new MapsHQElevation(options(short)).getElevations([A, B])).rejects.toThrow('1 elevations for 2 points')
  })
})
