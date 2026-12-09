// OSRM — Open-Source Routing Machine directions (keyless default).
//
// API reference: https://project-osrm.org/docs/v5.24.0/api/
// The public demo server at router.project-osrm.org is best-effort and
// rate-limited; production deployments should host their own OSRM.

import type {
  DirectionsOptions,
  DirectionsProvider,
  LatLngLike,
  MatrixOptions,
  MatrixProvider,
  MatrixResult,
  Route,
  RouteStep,
  TransportProfile,
} from '../types'
import { streetProfile } from '../transit'

export interface OSRMOptions {
  baseUrl?: string
  /** Optional custom fetch implementation (for tests or budgeted server calls). */
  fetch?: typeof fetch
  /** Request timeout in milliseconds. */
  timeoutMs?: number
  /** Maximum response size in bytes before refusing. */
  maxBytes?: number
  /** When true, refuse non-loopback hosts (`127.0.0.1`, `::1`, `localhost`) for private routing. */
  loopbackOnly?: boolean
}

function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    return host === '127.0.0.1' || host === '::1' || host === 'localhost'
  }
  catch {
    return false
  }
}

async function fetchOsrmJson<T>(
  url: string,
  opts: { fetcher?: typeof fetch, timeoutMs?: number, maxBytes?: number, signal?: AbortSignal },
): Promise<T> {
  if (opts.signal?.aborted)
    throw opts.signal.reason instanceof Error ? opts.signal.reason : new DOMException('The operation was aborted.', 'AbortError')
  const controller = new AbortController()
  const timer = opts.timeoutMs && opts.timeoutMs > 0 ? setTimeout(() => controller.abort(), opts.timeoutMs) : undefined
  const onAbort = (): void => controller.abort()
  opts.signal?.addEventListener('abort', onAbort, { once: true })

  try {
    const res = await (opts.fetcher ?? fetch)(url, { signal: controller.signal })
    if (!res.ok)
      throw new Error(`OSRM request failed: ${res.status} ${res.statusText}`)
    if (opts.maxBytes && opts.maxBytes > 0) {
      const lengthHeader = res.headers.get('content-length')
      if (lengthHeader && Number(lengthHeader) > opts.maxBytes)
        throw new Error(`OSRM response exceeded maxBytes (${opts.maxBytes})`)
      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader()
        const chunks: Uint8Array[] = []
        let total = 0
        while (true) {
          const { done, value } = await reader.read()
          if (done)
            break
          if (value) {
            total += value.byteLength
            if (total > opts.maxBytes) {
              void reader.cancel()
              throw new Error(`OSRM response exceeded maxBytes (${opts.maxBytes})`)
            }
            chunks.push(value)
          }
        }
        const merged = new Uint8Array(total)
        let offset = 0
        for (const chunk of chunks) {
          merged.set(chunk, offset)
          offset += chunk.byteLength
        }
        return JSON.parse(new TextDecoder().decode(merged)) as T
      }
      const text = await res.text()
      if (new TextEncoder().encode(text).byteLength > opts.maxBytes)
        throw new Error(`OSRM response exceeded maxBytes (${opts.maxBytes})`)
      return JSON.parse(text) as T
    }
    return (await res.json()) as T
  }
  finally {
    if (timer !== undefined)
      clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onAbort)
  }
}

interface OSRMGeometry {
  type: 'LineString'
  coordinates: [number, number][] // [lng, lat]
}

interface OSRMStep {
  distance: number
  duration: number
  geometry: OSRMGeometry
  name?: string
  intersections?: Array<{ lanes?: Array<{ indications?: string[], valid?: boolean }> }>
  maneuver?: {
    type?: string
    modifier?: string
    instruction?: string
    exit?: number
  }
}

interface OSRMLeg {
  distance: number
  duration: number
  steps: OSRMStep[]
  summary?: string
}

interface OSRMRoute {
  distance: number
  duration: number
  geometry: OSRMGeometry
  legs: OSRMLeg[]
}

interface OSRMResponse {
  code: string
  routes?: OSRMRoute[]
  message?: string
}

const profileMap: Record<TransportProfile, string> = {
  driving: 'driving',
  walking: 'foot',
  cycling: 'bike',
}

function coordsToLatLng(coords: [number, number][]): LatLngLike[] {
  return coords.map(([lng, lat]) => ({ lat, lng }))
}

function stepInstruction(step: OSRMStep): string {
  if (step.maneuver?.instruction)
    return step.maneuver.instruction
  const parts: string[] = []
  if (step.maneuver?.type)
    parts.push(step.maneuver.type)
  if (step.maneuver?.modifier)
    parts.push(step.maneuver.modifier)
  if (step.name)
    parts.push(`onto ${step.name}`)
  return parts.join(' ').trim() || 'continue'
}

function stepManeuver(step: OSRMStep): string | undefined {
  if (!step.maneuver?.type)
    return undefined
  if (step.maneuver.modifier)
    return `${step.maneuver.type}-${step.maneuver.modifier}`.replace(/\s+/g, '-')
  return step.maneuver.type
}

function parseStep(step: OSRMStep): RouteStep {
  const out: RouteStep = {
    distance: step.distance,
    duration: step.duration,
    instruction: stepInstruction(step),
    geometry: coordsToLatLng(step.geometry?.coordinates ?? []),
  }
  const m = stepManeuver(step)
  if (m)
    out.maneuver = m
  if (step.name)
    out.name = step.name
  if (typeof step.maneuver?.exit === 'number')
    out.exit = step.maneuver.exit
  // The first intersection is the maneuver itself; its lanes are the ones
  // approaching it.
  const lanes = step.intersections?.[0]?.lanes
  if (lanes?.length)
    out.lanes = lanes.map(l => ({ indications: l.indications?.length ? l.indications : ['none'], valid: !!l.valid }))
  return out
}

function parseLeg(leg: OSRMLeg): Route {
  const steps = (leg.steps ?? []).map(parseStep)
  const geometry = steps.flatMap(s => s.geometry)
  return {
    distance: leg.distance,
    duration: leg.duration,
    geometry,
    steps,
  }
}

function parseRoute(route: OSRMRoute): Route {
  const steps = (route.legs ?? []).flatMap(leg => (leg.steps ?? []).map(parseStep))
  return {
    distance: route.distance,
    duration: route.duration,
    geometry: coordsToLatLng(route.geometry?.coordinates ?? []),
    steps,
    legs: (route.legs ?? []).map(parseLeg),
  }
}

export class OSRMDirections implements DirectionsProvider {
  name: string = 'osrm'
  private baseUrl: string
  private fetcher?: typeof fetch
  private timeoutMs?: number
  private maxBytes?: number

  constructor(opts: OSRMOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? 'https://router.project-osrm.org').replace(/\/$/, '')
    if (opts.loopbackOnly && !isLoopbackUrl(this.baseUrl))
      throw new Error('OSRM loopbackOnly option requires a loopback baseUrl (127.0.0.1, ::1, or localhost)')
    this.fetcher = opts.fetch
    this.timeoutMs = opts.timeoutMs
    this.maxBytes = opts.maxBytes
  }

  async getDirections(waypoints: LatLngLike[], opts?: DirectionsOptions): Promise<Route[]> {
    if (waypoints.length < 2)
      throw new Error('OSRM requires at least two waypoints')
    const profile = profileMap[streetProfile(opts?.profile, 'OSRM')] ?? 'driving'
    const coords = waypoints.map(w => `${w.lng},${w.lat}`).join(';')
    const params = new URLSearchParams()
    params.set('overview', 'full')
    params.set('geometries', 'geojson')
    params.set('steps', 'true')
    params.set('alternatives', opts?.alternatives ? 'true' : 'false')
    const url = `${this.baseUrl}/route/v1/${profile}/${coords}?${params.toString()}`
    const body = await fetchOsrmJson<OSRMResponse>(url, {
      fetcher: this.fetcher,
      timeoutMs: this.timeoutMs,
      maxBytes: this.maxBytes,
      signal: opts?.signal,
    })
    if (body.code !== 'Ok')
      throw new Error(`OSRM error: ${body.code}${body.message ? ` - ${body.message}` : ''}`)
    return (body.routes ?? []).map(parseRoute)
  }
}

interface OSRMTableResponse {
  code: string
  durations?: (number | null)[][]
  distances?: (number | null)[][]
  message?: string
}

/**
 * OSRM `/table` matrix - keyless default travel-time / distance matrix.
 *
 * Shares a baseUrl with `OSRMDirections`; point it at a self-hosted OSRM
 * instance for production traffic.
 */
export class OSRMMatrix implements MatrixProvider {
  name: string = 'osrm'
  private baseUrl: string
  private fetcher?: typeof fetch
  private timeoutMs?: number
  private maxBytes?: number

  constructor(opts: OSRMOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? 'https://router.project-osrm.org').replace(/\/$/, '')
    if (opts.loopbackOnly && !isLoopbackUrl(this.baseUrl))
      throw new Error('OSRM loopbackOnly option requires a loopback baseUrl (127.0.0.1, ::1, or localhost)')
    this.fetcher = opts.fetch
    this.timeoutMs = opts.timeoutMs
    this.maxBytes = opts.maxBytes
  }

  async getMatrix(
    origins: LatLngLike[],
    destinations: LatLngLike[],
    opts?: MatrixOptions,
  ): Promise<MatrixResult> {
    if (origins.length === 0 || destinations.length === 0)
      throw new Error('OSRM matrix requires at least one origin and one destination')
    const profile = profileMap[streetProfile(opts?.profile, 'OSRM')] ?? 'driving'
    const all = [...origins, ...destinations]
    const coords = all.map(w => `${w.lng},${w.lat}`).join(';')
    const sources = origins.map((_, i) => i).join(';')
    const destinationsParam = destinations.map((_, i) => origins.length + i).join(';')
    const annotations = opts?.metric === 'distance' ? 'distance' : 'duration'
    const params = new URLSearchParams()
    params.set('sources', sources)
    params.set('destinations', destinationsParam)
    params.set('annotations', annotations)
    const url = `${this.baseUrl}/table/v1/${profile}/${coords}?${params.toString()}`
    const body = await fetchOsrmJson<OSRMTableResponse>(url, {
      fetcher: this.fetcher,
      timeoutMs: this.timeoutMs,
      maxBytes: this.maxBytes,
      signal: opts?.signal,
    })
    if (body.code !== 'Ok')
      throw new Error(`OSRM matrix error: ${body.code}${body.message ? ` - ${body.message}` : ''}`)
    const result: MatrixResult = {}
    if (body.durations)
      result.durations = body.durations.map(row => row.map(v => v ?? Number.POSITIVE_INFINITY))
    if (body.distances)
      result.distances = body.distances.map(row => row.map(v => v ?? Number.POSITIVE_INFINITY))
    return result
  }
}
