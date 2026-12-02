// A geocoder named as plain data, for places a provider object cannot go:
// across React Native's WebView bridge, or in stx's server-rendered props.

import type { GeocoderProvider } from './types'
import { GazetteerGeocoder } from './providers/Gazetteer'
import { GoogleGeocoder } from './providers/Google'
import { MapboxGeocoder } from './providers/Mapbox'
import { MapsHQGeocoder } from './providers/MapsHQ'
import { MaptilerGeocoder } from './providers/Maptiler'
import { NominatimGeocoder } from './providers/Nominatim'
import { PhotonGeocoder } from './providers/Photon'

/** The geocoders that can be named. */
export type GeocoderName = 'mapshq' | 'photon' | 'nominatim' | 'gazetteer' | 'maptiler' | 'mapbox' | 'google'

/** A geocoder by name, with its configuration as data. */
export interface GeocoderSpec {
  provider: GeocoderName
  /** The key: MapsHQ's, MapTiler's or Google's `apiKey`, Mapbox's access token. */
  apiKey?: string
  /** Another deployment. Required for `gazetteer`. */
  baseUrl?: string
  /** Extra request headers, for `gazetteer` and `mapshq`. */
  headers?: Record<string, string>
  /** Nominatim's `User-Agent`. */
  userAgent?: string
}

export const GEOCODER_NAMES: readonly GeocoderName[] = ['mapshq', 'photon', 'nominatim', 'gazetteer', 'maptiler', 'mapbox', 'google']

function needsKey(spec: GeocoderSpec): string {
  if (!spec.apiKey)
    throw new Error(`geocoder "${spec.provider}" needs an apiKey`)
  return spec.apiKey
}

/**
 * The core provider a spec names, configured from it. Throws for an unknown
 * name or a missing key, with a message that never contains the key.
 */
export function geocoderFromSpec(spec: GeocoderSpec): GeocoderProvider {
  switch (spec?.provider) {
    case 'mapshq':
      return new MapsHQGeocoder({ apiKey: needsKey(spec), baseUrl: spec.baseUrl, headers: spec.headers })
    case 'photon':
      return new PhotonGeocoder({ baseUrl: spec.baseUrl })
    case 'nominatim':
      return new NominatimGeocoder({ baseUrl: spec.baseUrl, userAgent: spec.userAgent })
    case 'gazetteer':
      if (!spec.baseUrl)
        throw new Error('geocoder "gazetteer" needs a baseUrl')
      return new GazetteerGeocoder({ baseUrl: spec.baseUrl, headers: spec.headers })
    case 'maptiler':
      return new MaptilerGeocoder({ apiKey: needsKey(spec), baseUrl: spec.baseUrl })
    case 'mapbox':
      return new MapboxGeocoder({ accessToken: needsKey(spec), baseUrl: spec.baseUrl })
    case 'google':
      return new GoogleGeocoder({ apiKey: needsKey(spec), baseUrl: spec.baseUrl })
    default:
      throw new Error(`unknown geocoder "${String((spec as { provider?: unknown } | undefined)?.provider)}"; one of ${GEOCODER_NAMES.join(', ')}`)
  }
}

/** A spec with its key and header values hidden, for logs and error messages. */
export function redactGeocoderSpec(spec: GeocoderSpec): GeocoderSpec {
  const out: GeocoderSpec = { ...spec }
  if (out.apiKey)
    out.apiKey = '[redacted]'
  if (out.headers)
    out.headers = Object.fromEntries(Object.keys(out.headers).map(k => [k, '[redacted]']))
  return out
}
