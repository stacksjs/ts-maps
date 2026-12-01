// Structured delivery address verification providers and chains.
//
// Zero runtime dependencies. Lets applications pair authoritative regional
// rooftop registries (ArcGIS county address points, OGC API Features such as
// Geobasis NRW) with global open geocoder fallbacks (Photon, Nominatim,
// Gazetteer) behind one consistent interface.

import type { GeocoderProvider, LatLngLike } from '../types'

export interface StructuredAddressInput {
  line: string
  city: string
  postalCode: string
  region?: string
  country?: string
}

export type AddressConfidence = 'rooftop' | 'interpolated' | 'street'

const CONFIDENCES: ReadonlySet<string> = new Set<AddressConfidence>(['rooftop', 'interpolated', 'street'])

/** Whether a value is one of the `AddressConfidence` levels. */
export function isAddressConfidence(value: unknown): value is AddressConfidence {
  return typeof value === 'string' && CONFIDENCES.has(value)
}

export interface VerifiedAddress {
  line: string
  city: string
  postalCode: string
  latitude: number
  longitude: number
  source: string
  confidence: AddressConfidence
  region?: string
  country?: string
}

export interface AddressVerificationOptions {
  signal?: AbortSignal
  timeoutMs?: number
  bbox?: [number, number, number, number]
  countries?: string[]
  language?: string
}

export interface AddressVerificationProvider {
  name: string
  verify: (input: StructuredAddressInput, opts?: AddressVerificationOptions) => Promise<VerifiedAddress | null>
}

export const US_STREET_ABBREVIATIONS: Record<string, string> = {
  avenue: 'ave',
  boulevard: 'blvd',
  circle: 'cir',
  court: 'ct',
  drive: 'dr',
  highway: 'hwy',
  lane: 'ln',
  parkway: 'pkwy',
  place: 'pl',
  road: 'rd',
  street: 'st',
  terrace: 'ter',
  way: 'way',
  north: 'n',
  east: 'e',
  south: 's',
  west: 'w',
}

export function normalizeAddressText(value: string): string {
  return value.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ')
}

export function normalizeUsStreet(value: string): string {
  return normalizeAddressText(value)
    .replace(/\./g, '')
    .split(' ')
    .map(word => (Object.hasOwn(US_STREET_ABBREVIATIONS, word) ? US_STREET_ABBREVIATIONS[word]! : word))
    .join(' ')
}

export function normalizeGermanStreet(value: string): string {
  return normalizeAddressText(value)
    .replace(/str\.$/i, 'straße')
    .replace(/str\.\s+/gi, 'straße ')
    .replace(/strasse\b/gi, 'straße')
}

export function validAddressCoordinates(position: { latitude: unknown, longitude: unknown }): position is { latitude: number, longitude: number } {
  const { latitude, longitude } = position
  return typeof latitude === 'number'
    && typeof longitude === 'number'
    && Number.isFinite(latitude)
    && Number.isFinite(longitude)
    && Math.abs(latitude) <= 90
    && Math.abs(longitude) <= 180
    && (latitude !== 0 || longitude !== 0)
}

export function uniqueVerifiedAddress(matches: VerifiedAddress[]): VerifiedAddress | null {
  const [first] = matches
  if (!first || !validAddressCoordinates(first))
    return null
  return matches.every(match => match.latitude === first.latitude && match.longitude === first.longitude)
    ? first
    : null
}

function isAbortError(err: unknown): boolean {
  return (err as Error | null)?.name === 'AbortError'
}

async function fetchJsonWithTimeout(
  url: string,
  fetcher: typeof fetch,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<unknown> {
  const controller = new AbortController()
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : undefined
  const onAbort = (): void => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })

  try {
    const res = await fetcher(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
    if (!res.ok)
      throw new Error(`Address provider request failed: ${res.status} ${res.statusText}`)
    return await res.json()
  }
  finally {
    if (timer !== undefined)
      clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

export interface ArcGisAddressProviderOptions {
  name?: string
  /** ArcGIS REST FeatureServer/MapServer query endpoint. */
  endpoint: string
  /** Field mapping for the target county schema. Defaults match LA County CAMS. */
  fields?: {
    number?: string
    numberSuffix?: string
    street?: string
    postalCode?: string
    unit?: string
    cities?: string[]
  }
  timeoutMs?: number
  maxRecords?: number
  country?: string
  region?: string
  fetch?: typeof fetch
}

/**
 * Authoritative US county rooftop address verifier backed by an ArcGIS REST
 * feature layer (such as Los Angeles County CAMS).
 */
export class ArcGisAddressProvider implements AddressVerificationProvider {
  name: string
  private endpoint: string
  private fields: {
    number: string
    numberSuffix: string
    street: string
    postalCode: string
    unit: string
    cities: string[]
  }
  private timeoutMs: number
  private maxRecords: number
  private country: string
  private region?: string
  private fetcher?: typeof fetch

  constructor(opts: ArcGisAddressProviderOptions) {
    this.name = opts.name ?? 'arcgis-address'
    this.endpoint = opts.endpoint
    this.fields = {
      number: opts.fields?.number ?? 'Number',
      numberSuffix: opts.fields?.numberSuffix ?? 'NumberSuffix',
      street: opts.fields?.street ?? 'FullName',
      postalCode: opts.fields?.postalCode ?? 'ZipCode',
      unit: opts.fields?.unit ?? 'UnitName',
      cities: opts.fields?.cities ?? ['PostComm1', 'PostComm2', 'PostComm3', 'LegalComm'],
    }
    this.timeoutMs = opts.timeoutMs ?? 6000
    this.maxRecords = opts.maxRecords ?? 150
    this.country = opts.country ?? 'US'
    this.region = opts.region
    this.fetcher = opts.fetch
  }

  async verify(input: StructuredAddressInput, opts?: AddressVerificationOptions): Promise<VerifiedAddress | null> {
    const parts = /^(\d{1,8})([a-z]?)\s+(.+)$/i.exec(input.line.trim())
    if (!parts || !/^\d{5}$/.test(input.postalCode.trim()))
      return null

    const [, number = '', suffix = '', street = ''] = parts
    const houseNumber = number + suffix.toUpperCase()
    const postalCode = input.postalCode.trim()
    const addressStreet = normalizeUsStreet(street)
    const outFields = [this.fields.street, this.fields.numberSuffix, this.fields.postalCode, ...this.fields.cities].join(',')
    const whereClauses = [
      `${this.fields.number} = '${number}'`,
      `${this.fields.postalCode} = '${postalCode}'`,
    ]
    if (this.fields.unit)
      whereClauses.push(`${this.fields.unit} IS NULL`)

    const query = new URLSearchParams({
      where: whereClauses.join(' AND '),
      outFields,
      resultRecordCount: String(this.maxRecords),
      outSR: '4326',
      f: 'json',
    })

    const raw = await fetchJsonWithTimeout(
      `${this.endpoint}?${query.toString()}`,
      this.fetcher ?? fetch,
      opts?.timeoutMs ?? this.timeoutMs,
      opts?.signal,
    ) as {
      error?: unknown
      exceededTransferLimit?: boolean
      features?: Array<{
        attributes: Record<string, string | null | undefined>
        geometry?: { x?: number, y?: number }
      }>
    }

    if (raw.error || !Array.isArray(raw.features) || raw.exceededTransferLimit)
      throw new Error(`${this.name} address results are unavailable.`)

    const expectedCity = normalizeAddressText(input.city)
    const matches: VerifiedAddress[] = []
    for (const feature of raw.features) {
      const attrs = feature.attributes ?? {}
      const fullName = attrs[this.fields.street]
      const numberSuffix = attrs[this.fields.numberSuffix]
      const zip = attrs[this.fields.postalCode]
      const cityMatch = this.fields.cities
        .map(key => attrs[key])
        .find((candidate): candidate is string => typeof candidate === 'string' && normalizeAddressText(candidate) === expectedCity)

      if (!fullName || !cityMatch || numberSuffix?.toUpperCase() !== houseNumber || zip !== postalCode)
        continue
      if (normalizeUsStreet(fullName) !== addressStreet)
        continue
      if (typeof feature.geometry?.y !== 'number' || typeof feature.geometry?.x !== 'number')
        continue

      matches.push({
        line: `${numberSuffix} ${fullName}`,
        city: cityMatch,
        postalCode,
        latitude: feature.geometry.y,
        longitude: feature.geometry.x,
        source: this.name,
        confidence: 'rooftop',
        country: this.country,
        ...(this.region ? { region: this.region } : {}),
      })
    }

    return uniqueVerifiedAddress(matches)
  }
}

export interface OgcGebrefAddressProviderOptions {
  name?: string
  /** OGC API Features items endpoint (e.g. Geobasis NRW gebref). */
  endpoint: string
  timeoutMs?: number
  country?: string
  region?: string
  fetch?: typeof fetch
}

/**
 * Authoritative German/EU rooftop address verifier backed by an OGC API
 * Features CQL2 collection (such as Geobasis NRW Gebaeudereferenzen).
 */
export class OgcGebrefAddressProvider implements AddressVerificationProvider {
  name: string
  private endpoint: string
  private timeoutMs: number
  private country: string
  private region?: string
  private fetcher?: typeof fetch

  constructor(opts: OgcGebrefAddressProviderOptions) {
    this.name = opts.name ?? 'ogc-gebref'
    this.endpoint = opts.endpoint
    this.timeoutMs = opts.timeoutMs ?? 6000
    this.country = opts.country ?? 'DE'
    this.region = opts.region
    this.fetcher = opts.fetch
  }

  async verify(input: StructuredAddressInput, opts?: AddressVerificationOptions): Promise<VerifiedAddress | null> {
    const parts = /^(.+?)\s+(\d{1,8})\s*([a-z]?)$/i.exec(input.line.trim())
    if (!parts)
      return null

    const [, street = '', number = '', suffix = ''] = parts
    const streetName = street.trim().replace(/str\.$/i, 'straße')
    const literal = (value: string): string => `'${value.replace(/'/g, "''")}'`
    const query = new URLSearchParams({
      filter: [
        `CASEI(gmd) = CASEI(${literal(input.city.trim())})`,
        `CASEI(str) = CASEI(${literal(streetName)})`,
        `hnr = ${literal(number)}`,
        `CASEI(adz) = CASEI(${literal(suffix)})`,
        "qua = 'A'",
      ].join(' AND '),
      'filter-lang': 'cql2-text',
      limit: '2',
      f: 'json',
    })

    const raw = await fetchJsonWithTimeout(
      `${this.endpoint}?${query.toString()}`,
      this.fetcher ?? fetch,
      opts?.timeoutMs ?? this.timeoutMs,
      opts?.signal,
    ) as {
      numberMatched?: number
      features?: Array<{
        properties: { str: string, hnr: string, adz: string, gmd: string }
        geometry: { type: string, coordinates: number[] }
      }>
    }

    if (!Array.isArray(raw.features))
      throw new Error(`${this.name} address results are unavailable.`)

    const match = raw.features[0]
    if (raw.numberMatched !== 1 || !match || raw.features.length !== 1)
      return null

    const { properties, geometry } = match
    const [longitude, latitude] = geometry.coordinates ?? []
    if (geometry.type !== 'Point' || typeof latitude !== 'number' || typeof longitude !== 'number')
      return null

    return uniqueVerifiedAddress([{
      line: `${properties.str} ${properties.hnr}${properties.adz}`,
      city: properties.gmd,
      postalCode: input.postalCode.trim(),
      latitude,
      longitude,
      source: this.name,
      confidence: 'rooftop',
      country: this.country,
      ...(this.region ? { region: this.region } : {}),
    }])
  }
}

export interface GeocoderAddressVerifierOptions {
  name?: string
  /** Require the returned house number to match the requested house number. Default true. */
  requireHouseNumber?: boolean
  /** Default country codes when caller does not specify `countries`. */
  countries?: string[]
  /** Default bounding box `[w, s, e, n]` to restrict matches to a market. */
  bbox?: [number, number, number, number]
}

function extractHouseNumber(line: string): string | null {
  const leading = /^(\d{1,8}[a-z]?)\s+/i.exec(line.trim())
  if (leading?.[1])
    return leading[1].toLowerCase()
  const trailing = /\s+(\d{1,8}[a-z]?)$/i.exec(line.trim())
  if (trailing?.[1])
    return trailing[1].toLowerCase()
  return null
}

function inBbox(point: LatLngLike, bbox?: [number, number, number, number]): boolean {
  if (!bbox)
    return true
  const [w, s, e, n] = bbox
  return point.lng >= w && point.lng <= e && point.lat >= s && point.lat <= n
}

/**
 * Adapts any `ts-maps` `GeocoderProvider` (Photon, Nominatim, Gazetteer,
 * GeocoderChain) into a structured delivery address verifier so new cities and
 * markets work globally without bespoke county registries.
 *
 * A candidate whose `properties.confidence` is `rooftop`, `interpolated` or
 * `street` keeps that confidence, and its `properties.source` becomes the
 * verified address's `source`. Otherwise a candidate with a house number is
 * `interpolated` and one without is `street`, from this verifier.
 */
export class GeocoderAddressVerifier implements AddressVerificationProvider {
  name: string
  private geocoder: GeocoderProvider
  private requireHouseNumber: boolean
  private countries?: string[]
  private bbox?: [number, number, number, number]

  constructor(geocoder: GeocoderProvider, opts: GeocoderAddressVerifierOptions = {}) {
    this.geocoder = geocoder
    this.name = opts.name ?? `geocoder:${geocoder.name}`
    this.requireHouseNumber = opts.requireHouseNumber ?? true
    this.countries = opts.countries
    this.bbox = opts.bbox
  }

  async verify(input: StructuredAddressInput, opts?: AddressVerificationOptions): Promise<VerifiedAddress | null> {
    const query = [input.line.trim(), input.city.trim(), input.postalCode.trim(), input.region?.trim()]
      .filter(Boolean)
      .join(', ')
    if (!query)
      return null

    const bbox = opts?.bbox ?? this.bbox
    const countries = opts?.countries ?? (input.country ? [input.country.toLowerCase()] : this.countries)
    const results = await this.geocoder.search(query, {
      limit: 5,
      bbox,
      countries,
      language: opts?.language,
      signal: opts?.signal,
    })

    const wantedHouse = extractHouseNumber(input.line)
    const wantedPostal = normalizeAddressText(input.postalCode)
    const wantedCity = normalizeAddressText(input.city)

    for (const candidate of results) {
      if (!inBbox(candidate.center, bbox))
        continue
      const props = candidate.properties ?? {}
      const candidateHouse = typeof props.house_number === 'string'
        ? props.house_number.toLowerCase()
        : typeof props.housenumber === 'string'
          ? props.housenumber.toLowerCase()
          : extractHouseNumber(candidate.text)

      if (this.requireHouseNumber && wantedHouse && candidateHouse && candidateHouse !== wantedHouse)
        continue
      if (this.requireHouseNumber && wantedHouse && !candidateHouse)
        continue

      const candidatePostal = typeof props.postcode === 'string' ? normalizeAddressText(props.postcode) : ''
      if (wantedPostal && candidatePostal && candidatePostal !== wantedPostal)
        continue

      const candidateCity = String(props.city ?? props.town ?? props.village ?? props.municipality ?? '')
      if (wantedCity && candidateCity && normalizeAddressText(candidateCity) !== wantedCity)
        continue

      const road = typeof props.road === 'string'
        ? props.road
        : typeof props.street === 'string'
          ? props.street
          : ''
      const normalizedLine = road && candidateHouse
        ? (/^\d/.test(input.line.trim()) ? `${candidateHouse.toUpperCase()} ${road}` : `${road} ${candidateHouse.toUpperCase()}`)
        : input.line.trim()

      const verified: VerifiedAddress = {
        line: normalizedLine,
        city: candidateCity || input.city.trim(),
        postalCode: candidatePostal || input.postalCode.trim(),
        latitude: candidate.center.lat,
        longitude: candidate.center.lng,
        source: typeof props.source === 'string' && props.source ? props.source : this.name,
        confidence: isAddressConfidence(props.confidence) ? props.confidence : candidateHouse ? 'interpolated' : 'street',
        ...(typeof props.country_code === 'string' ? { country: props.country_code.toUpperCase() } : input.country ? { country: input.country.toUpperCase() } : {}),
        ...(typeof props.state === 'string' ? { region: props.state } : input.region ? { region: input.region } : {}),
      }

      if (validAddressCoordinates(verified))
        return verified
    }

    return null
  }
}

export interface AddressVerifierChainOptions {
  /** Continue to the next provider when a provider throws a non-abort error. Default true. */
  fallThroughOnError?: boolean
}

/**
 * Queries address verification providers in priority order (typically:
 * local rooftop index -> county/national registry -> self-hosted Photon -> Nominatim).
 */
export class AddressVerifierChain implements AddressVerificationProvider {
  name: string
  providers: AddressVerificationProvider[]
  private fallThroughOnError: boolean

  constructor(providers: AddressVerificationProvider[], opts: AddressVerifierChainOptions = {}) {
    if (providers.length === 0)
      throw new Error('AddressVerifierChain requires at least one provider')
    this.providers = providers
    this.name = `address-chain(${providers.map(p => p.name).join(',')})`
    this.fallThroughOnError = opts.fallThroughOnError ?? true
  }

  async verify(input: StructuredAddressInput, opts?: AddressVerificationOptions): Promise<VerifiedAddress | null> {
    let lastError: unknown
    let answered = false

    for (const provider of this.providers) {
      try {
        const result = await provider.verify(input, opts)
        answered = true
        if (result)
          return result
      }
      catch (err) {
        if (isAbortError(err) || !this.fallThroughOnError)
          throw err
        lastError = err
      }
    }

    if (!answered && lastError !== undefined)
      throw lastError
    return null
  }
}
