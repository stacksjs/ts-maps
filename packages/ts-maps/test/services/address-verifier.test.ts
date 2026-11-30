import { describe, expect, test } from 'bun:test'
import {
  AddressVerifierChain,
  ArcGisAddressProvider,
  GeocoderAddressVerifier,
  normalizeGermanStreet,
  normalizeUsStreet,
  OgcGebrefAddressProvider,
  OSRMDirections,
  OSRMMatrix,
  validAddressCoordinates,
} from '../../src/core-map/services/index'
import type { GeocoderProvider, GeocodingResult } from '../../src/core-map/services/types'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

describe('AddressVerifier helpers', () => {
  test('normalizes US street suffixes and directions', () => {
    expect(normalizeUsStreet('North Main Street')).toBe('n main st')
    expect(normalizeUsStreet('W. Pico Blvd.')).toBe('w pico blvd')
  })

  test('normalizes German street abbreviations', () => {
    expect(normalizeGermanStreet('Hauptstr.')).toBe('hauptstraße')
    expect(normalizeGermanStreet('Berliner Strasse')).toBe('berliner straße')
  })

  test('validates geographic coordinate bounds and rejects null island', () => {
    expect(validAddressCoordinates({ latitude: 34.0195, longitude: -118.4912 })).toBe(true)
    expect(validAddressCoordinates({ latitude: 0, longitude: 0 })).toBe(false)
    expect(validAddressCoordinates({ latitude: 95, longitude: 10 })).toBe(false)
  })
})

describe('ArcGisAddressProvider', () => {
  test('verifies a matching US rooftop address from an ArcGIS feature layer', async () => {
    const fetcher = (async () => jsonResponse({
      features: [{
        attributes: {
          FullName: 'Main St',
          NumberSuffix: '2400',
          ZipCode: '90405',
          PostComm1: 'Santa Monica',
          PostComm2: null,
          PostComm3: null,
          LegalComm: 'Santa Monica',
        },
        geometry: { x: -118.4812, y: 34.0021 },
      }],
    })) as unknown as typeof fetch

    const provider = new ArcGisAddressProvider({
      name: 'la-cams',
      endpoint: 'https://example.test/arcgis/query',
      fetch: fetcher,
    })

    const match = await provider.verify({
      line: '2400 Main Street',
      city: 'Santa Monica',
      postalCode: '90405',
    })

    expect(match).toEqual({
      line: '2400 Main St',
      city: 'Santa Monica',
      postalCode: '90405',
      latitude: 34.0021,
      longitude: -118.4812,
      source: 'la-cams',
      confidence: 'rooftop',
      country: 'US',
    })
  })

  test('returns null for ambiguous coordinates or mismatched street', async () => {
    const fetcher = (async () => jsonResponse({
      features: [
        {
          attributes: { FullName: 'Main St', NumberSuffix: '2400', ZipCode: '90405', PostComm1: 'Santa Monica' },
          geometry: { x: -118.4812, y: 34.0021 },
        },
        {
          attributes: { FullName: 'Main St', NumberSuffix: '2400', ZipCode: '90405', PostComm1: 'Santa Monica' },
          geometry: { x: -118.4900, y: 34.0100 },
        },
      ],
    })) as unknown as typeof fetch

    const provider = new ArcGisAddressProvider({
      endpoint: 'https://example.test/arcgis/query',
      fetch: fetcher,
    })

    const match = await provider.verify({
      line: '2400 Main St',
      city: 'Santa Monica',
      postalCode: '90405',
    })

    expect(match).toBeNull()
  })
})

describe('OgcGebrefAddressProvider', () => {
  test('verifies a matching German rooftop address from OGC API Features', async () => {
    const fetcher = (async () => jsonResponse({
      numberMatched: 1,
      features: [{
        properties: { str: 'Hauptstraße', hnr: '12', adz: 'a', gmd: 'Wuppertal' },
        geometry: { type: 'Point', coordinates: [7.1508, 51.2562] },
      }],
    })) as unknown as typeof fetch

    const provider = new OgcGebrefAddressProvider({
      name: 'nrw-gebref',
      endpoint: 'https://example.test/gebref/items',
      fetch: fetcher,
    })

    const match = await provider.verify({
      line: 'Hauptstr. 12a',
      city: 'Wuppertal',
      postalCode: '42103',
    })

    expect(match).toEqual({
      line: 'Hauptstraße 12a',
      city: 'Wuppertal',
      postalCode: '42103',
      latitude: 51.2562,
      longitude: 7.1508,
      source: 'nrw-gebref',
      confidence: 'rooftop',
      country: 'DE',
    })
  })
})

describe('GeocoderAddressVerifier and AddressVerifierChain', () => {
  test('adapts any GeocoderProvider for global multi-city address verification', async () => {
    const stubGeocoder: GeocoderProvider = {
      name: 'stub-photon',
      async search(): Promise<GeocodingResult[]> {
        return [{
          text: '742 Evergreen Terrace, Springfield, 97477',
          center: { lat: 44.0462, lng: -123.022 },
          properties: {
            housenumber: '742',
            street: 'Evergreen Terrace',
            city: 'Springfield',
            postcode: '97477',
            country_code: 'us',
            state: 'Oregon',
          },
        }]
      },
      async reverse(): Promise<GeocodingResult[]> {
        return []
      },
    }

    const verifier = new GeocoderAddressVerifier(stubGeocoder)
    const result = await verifier.verify({
      line: '742 Evergreen Terrace',
      city: 'Springfield',
      postalCode: '97477',
    })

    expect(result).toEqual({
      line: '742 Evergreen Terrace',
      city: 'Springfield',
      postalCode: '97477',
      latitude: 44.0462,
      longitude: -123.022,
      source: 'geocoder:stub-photon',
      confidence: 'interpolated',
      country: 'US',
      region: 'Oregon',
    })
  })

  test('chains authoritative providers before open geocoder fallbacks', async () => {
    const failingPrimary = {
      name: 'primary',
      async verify(): Promise<null> {
        throw new Error('temporary upstream outage')
      },
    }
    const fallback = {
      name: 'fallback',
      async verify() {
        return {
          line: '100 Broadway',
          city: 'New York',
          postalCode: '10005',
          latitude: 40.7081,
          longitude: -74.0113,
          source: 'fallback',
          confidence: 'interpolated' as const,
        }
      },
    }

    const chain = new AddressVerifierChain([failingPrimary, fallback])
    const verified = await chain.verify({ line: '100 Broadway', city: 'New York', postalCode: '10005' })
    expect(verified?.source).toBe('fallback')
    expect(verified?.latitude).toBe(40.7081)
  })
})

describe('OSRM loopbackOnly and custom fetch options', () => {
  test('rejects non-loopback URLs when loopbackOnly is enabled', () => {
    expect(() => new OSRMDirections({ baseUrl: 'https://router.project-osrm.org', loopbackOnly: true })).toThrow()
    expect(() => new OSRMMatrix({ baseUrl: 'https://router.project-osrm.org', loopbackOnly: true })).toThrow()
    expect(() => new OSRMDirections({ baseUrl: 'http://127.0.0.1:15080', loopbackOnly: true })).not.toThrow()
  })

  test('enforces maxBytes on OSRM responses', async () => {
    const big = 'x'.repeat(2048)
    const fetcher = (async () => new Response(big, { status: 200 })) as unknown as typeof fetch
    const osrm = new OSRMDirections({
      baseUrl: 'http://127.0.0.1:15080',
      loopbackOnly: true,
      maxBytes: 128,
      fetch: fetcher,
    })

    await expect(osrm.getDirections([{ lat: 34.0, lng: -118.4 }, { lat: 34.02, lng: -118.45 }])).rejects.toThrow(/maxBytes/)
  })
})
