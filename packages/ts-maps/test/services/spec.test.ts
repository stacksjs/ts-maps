import { describe, expect, test } from 'bun:test'
import {
  GazetteerGeocoder,
  GEOCODER_NAMES,
  geocoderFromSpec,
  GoogleGeocoder,
  MapboxGeocoder,
  MapsHQGeocoder,
  MaptilerGeocoder,
  NominatimGeocoder,
  PhotonGeocoder,
  redactGeocoderSpec,
} from '../../src/core-map/services'

describe('geocoderFromSpec', () => {
  test('each name makes its core class, with its options', () => {
    const mapshq = geocoderFromSpec({ provider: 'mapshq', apiKey: 'k1', baseUrl: 'https://staging.mapshq.test' }) as MapsHQGeocoder
    expect(mapshq).toBeInstanceOf(MapsHQGeocoder)
    expect(mapshq.baseUrl).toBe('https://staging.mapshq.test')
    expect(geocoderFromSpec({ provider: 'photon', baseUrl: 'https://p.test' })).toBeInstanceOf(PhotonGeocoder)
    const nominatim = geocoderFromSpec({ provider: 'nominatim', baseUrl: 'https://n.test', userAgent: 'my-app' }) as any
    expect(nominatim).toBeInstanceOf(NominatimGeocoder)
    expect(nominatim.userAgent).toBe('my-app')
    expect(nominatim.baseUrl).toBe('https://n.test')
    const gazetteer = geocoderFromSpec({ provider: 'gazetteer', baseUrl: '/geo', headers: { A: 'b' } }) as any
    expect(gazetteer).toBeInstanceOf(GazetteerGeocoder)
    expect(gazetteer.headers).toEqual({ A: 'b' })
    expect(geocoderFromSpec({ provider: 'maptiler', apiKey: 'k' })).toBeInstanceOf(MaptilerGeocoder)
    expect((geocoderFromSpec({ provider: 'mapbox', apiKey: 'tok' }) as any).accessToken).toBe('tok')
    expect(geocoderFromSpec({ provider: 'mapbox', apiKey: 'tok' })).toBeInstanceOf(MapboxGeocoder)
    expect(geocoderFromSpec({ provider: 'google', apiKey: 'k' })).toBeInstanceOf(GoogleGeocoder)
    expect(GEOCODER_NAMES).toHaveLength(7)
  })

  test('refuses an unknown name and a missing key or baseUrl, never naming the key', () => {
    expect(() => geocoderFromSpec({ provider: 'nope' as any, apiKey: 'secret-key' })).toThrow('unknown geocoder "nope"')
    expect(() => geocoderFromSpec({ provider: 'mapshq' })).toThrow('needs an apiKey')
    expect(() => geocoderFromSpec({ provider: 'gazetteer' })).toThrow('needs a baseUrl')
    try {
      geocoderFromSpec({ provider: 'nope' as any, apiKey: 'secret-key' })
    }
    catch (error) {
      expect((error as Error).message).not.toContain('secret-key')
    }
  })

  test('redactGeocoderSpec hides the key and header values', () => {
    expect(redactGeocoderSpec({ provider: 'mapshq', apiKey: 'secret', headers: { 'X-A': 'v' } })).toEqual({ provider: 'mapshq', apiKey: '[redacted]', headers: { 'X-A': '[redacted]' } })
  })
})
