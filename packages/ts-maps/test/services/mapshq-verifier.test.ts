import type { AddressVerificationProvider, VerifiedAddress } from '../../src/core-map/services'
import type { GeocoderProvider, GeocodingResult } from '../../src/core-map/services/types'
import type { RecordedRequest } from '../../src/testing'
import { describe, expect, it, test } from 'bun:test'
import {
  AddressVerifierChain,
  GeocoderAddressVerifier,
  isAddressConfidence,
  MapsHQAddressVerifier,
  MapsHQAuthError,
  MapsHQGeocoder,
  MapsHQQuotaError,
} from '../../src/core-map/services'
import { addressVerifierContract, mockFetch } from '../../src/testing'

const KEY = 'mapshq_sk_test_456'

function geocoderAnswering(properties: Record<string, unknown>, text = '1600 Pennsylvania Avenue NW, Washington, 20500'): GeocoderProvider {
  const result: GeocodingResult = {
    text,
    center: { lat: 38.8977, lng: -77.0365 },
    properties: { housenumber: '1600', street: 'Pennsylvania Avenue NW', city: 'Washington', postcode: '20500', ...properties },
  }
  return { name: 'fixed', search: async () => [result], reverse: async () => [] }
}

const INPUT = { line: '1600 Pennsylvania Avenue NW', city: 'Washington', postalCode: '20500', country: 'US' }

describe('GeocoderAddressVerifier passes provider confidence through', () => {
  for (const confidence of ['rooftop', 'interpolated', 'street'] as const) {
    test(`properties.confidence: '${confidence}'`, async () => {
      const verified = await new GeocoderAddressVerifier(geocoderAnswering({ confidence })).verify(INPUT)
      expect(verified?.confidence).toBe(confidence)
    })
  }

  test('without the property, a house number is interpolated and its absence street, as before', async () => {
    expect((await new GeocoderAddressVerifier(geocoderAnswering({})).verify(INPUT))?.confidence).toBe('interpolated')
    const streetOnly = geocoderAnswering({ housenumber: undefined }, 'Pennsylvania Avenue NW, Washington')
    const verifier = new GeocoderAddressVerifier(streetOnly, { requireHouseNumber: false })
    expect((await verifier.verify({ ...INPUT, line: 'Pennsylvania Avenue NW' }))?.confidence).toBe('street')
  })

  test('an unknown confidence string is ignored', async () => {
    expect((await new GeocoderAddressVerifier(geocoderAnswering({ confidence: 'parcel' })).verify(INPUT))?.confidence).toBe('interpolated')
    expect((await new GeocoderAddressVerifier(geocoderAnswering({ confidence: 3 })).verify(INPUT))?.confidence).toBe('interpolated')
  })

  test('properties.source becomes the source, else the verifier name', async () => {
    expect((await new GeocoderAddressVerifier(geocoderAnswering({ source: 'openaddresses' })).verify(INPUT))?.source).toBe('openaddresses')
    expect((await new GeocoderAddressVerifier(geocoderAnswering({})).verify(INPUT))?.source).toBe('geocoder:fixed')
    expect((await new GeocoderAddressVerifier(geocoderAnswering({ source: '' }), { name: 'mine' }).verify(INPUT))?.source).toBe('mine')
  })

  test('isAddressConfidence', () => {
    expect(isAddressConfidence('rooftop')).toBe(true)
    expect(isAddressConfidence('Rooftop')).toBe(false)
    expect(isAddressConfidence(undefined)).toBe(false)
  })
})

const VERIFIED: VerifiedAddress = {
  line: '1600 PENNSYLVANIA AVE NW',
  city: 'WASHINGTON',
  postalCode: '20500',
  latitude: 38.8977,
  longitude: -77.0365,
  source: 'openaddresses',
  confidence: 'rooftop',
  region: 'DC',
  country: 'US',
}

/** POST /v1/verify on the M141 contract: a VerifiedAddress or null. */
function verifyBackend(behaviour: { status?: number, code?: string, envelope?: boolean } = {}): ReturnType<typeof mockFetch> {
  return mockFetch((request: RecordedRequest) => {
    if (behaviour.status)
      return Response.json({ code: behaviour.code ?? 'engine_unavailable', message: 'nope' }, { status: behaviour.status })
    if (request.headers['x-mapshq-key'] !== KEY)
      return Response.json({ code: 'invalid_key' }, { status: 401 })
    const body = JSON.parse(request.body ?? '{}') as { line?: string, postalCode?: string }
    const match = body.line?.toLowerCase().startsWith('1600 pennsylvania') && body.postalCode === '20500'
    const answer = match ? VERIFIED : null
    return Response.json(behaviour.envelope ? { result: answer } : answer)
  })
}

const backend = verifyBackend()
const make = (fetcher: typeof fetch = backend): MapsHQAddressVerifier => new MapsHQAddressVerifier({ apiKey: KEY, baseUrl: 'https://api.mapshq.test', fetch: fetcher })

addressVerifierContract(() => make(), {
  match: INPUT,
  noMatch: { line: '1 Nowhere Lane', city: 'Atlantis', postalCode: '00000' },
  expect: address => address.confidence === 'rooftop',
  failing: () => make(verifyBackend({ status: 503 })),
}, { describe, it })

describe('MapsHQAddressVerifier', () => {
  test('posts the structured fields and options with the key header', async () => {
    const fetcher = verifyBackend()
    const verified = await make(fetcher).verify({ ...INPUT, region: 'DC' }, { countries: ['US'], bbox: [-78, 38, -76, 40], language: 'en' })
    expect(verified).toEqual(VERIFIED)
    const [request] = fetcher.requests
    expect(request!.method).toBe('POST')
    expect(request!.url).toBe('https://api.mapshq.test/v1/verify')
    expect(request!.headers['x-mapshq-key']).toBe(KEY)
    expect(request!.headers['content-type']).toBe('application/json')
    expect(JSON.parse(request!.body!)).toEqual({ line: '1600 Pennsylvania Avenue NW', city: 'Washington', postalCode: '20500', region: 'DC', country: 'US', bbox: [-78, 38, -76, 40], countries: ['us'], language: 'en' })
  })

  test('accepts the address wrapped as { result }', async () => {
    expect(await make(verifyBackend({ envelope: true })).verify(INPUT)).toEqual(VERIFIED)
    expect(await make(verifyBackend({ envelope: true })).verify({ ...INPUT, postalCode: '1' })).toBeNull()
  })

  test('auth and quota failures are typed', async () => {
    expect(await new MapsHQAddressVerifier({ apiKey: 'x', baseUrl: 'https://api.mapshq.test', fetch: backend }).verify(INPUT).catch(e => e)).toBeInstanceOf(MapsHQAuthError)
    expect(await make(verifyBackend({ status: 429, code: 'quota_exceeded' })).verify(INPUT).catch(e => e)).toBeInstanceOf(MapsHQQuotaError)
  })

  test('works inside AddressVerifierChain, falling through and being fallen through', async () => {
    const broken = new MapsHQAddressVerifier({ apiKey: 'x', baseUrl: 'https://api.mapshq.test', fetch: backend })
    const fallback: AddressVerificationProvider = { name: 'fallback', verify: async () => ({ ...VERIFIED, source: 'fallback', confidence: 'street' }) }
    expect((await new AddressVerifierChain([broken, make()]).verify(INPUT))?.source).toBe('openaddresses')
    expect((await new AddressVerifierChain([make(), fallback]).verify({ ...INPUT, postalCode: '1' }))?.source).toBe('fallback')
  })

  test('the same rooftop address through GeocoderAddressVerifier over MapsHQGeocoder', async () => {
    const geocoder = new MapsHQGeocoder({
      apiKey: KEY,
      baseUrl: 'https://api.mapshq.test',
      fetch: mockFetch(() => Response.json({ results: [{ text: '1600 Pennsylvania Avenue NW, Washington, DC 20500', center: { lat: 38.8977, lng: -77.0365 }, placeType: 'address', properties: { id: 'a1', house_number: '1600', street: 'Pennsylvania Avenue NW', city: 'Washington', postcode: '20500', country_code: 'us', confidence: 'rooftop', source: 'openaddresses' } }] })),
    })
    const viaGeocoder = await new GeocoderAddressVerifier(geocoder).verify(INPUT)
    const native = await make().verify(INPUT)
    expect(viaGeocoder?.confidence).toBe('rooftop')
    expect(native?.confidence).toBe('rooftop')
    expect(viaGeocoder?.source).toBe(native?.source)
    expect(viaGeocoder?.latitude).toBe(native?.latitude)
  })
})
