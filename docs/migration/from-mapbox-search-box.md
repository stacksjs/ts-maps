# Migrating from Mapbox Search Box

This page is for apps on Mapbox's Search Box API, through `@mapbox/search-js-core`, `@mapbox/search-js-web` or `@mapbox/search-js-react`, that are moving their typeahead to [MapsHQ](../guide/mapshq.md) with ts-maps. The model is the same: light suggestions while someone types, one full result when they choose, both under a session token. Most of the work is renaming.

For the map itself, see [Migrating from Mapbox GL JS](./from-mapbox.md).

## The calls

| Search Box | ts-maps with MapsHQ | |
| --- | --- | --- |
| `GET /search/searchbox/v1/suggest` | `geocoder.suggest(query, opts)` (`GET /v1/suggest`) | Suggestions while typing. |
| `GET /search/searchbox/v1/retrieve/{mapbox_id}` | `geocoder.retrieve(id, opts)` (`GET /v1/retrieve/{id}`) | The full result for the suggestion chosen; ends the session. |
| `GET /search/searchbox/v1/forward` | `geocoder.search(query, opts)` (`GET /v1/search`) | One-shot forward geocoding, no session. |
| `GET /search/searchbox/v1/reverse` | `geocoder.reverse({ lat, lng }, opts)` (`GET /v1/reverse`) | Reverse geocoding. |
| `SearchBoxCore` | `MapsHQGeocoder` | The client. `new MapsHQGeocoder({ apiKey })`. |
| `access_token` query parameter | `apiKey` option | Sent as the `X-MapsHQ-Key` header, never in the URL. |

`/v1/search` and `/v1/reverse` follow the ts-maps Gazetteer contract, so `GazetteerGeocoder` reaches them too, but only `MapsHQGeocoder` has `suggest`/`retrieve`, sessions and the typed errors.

## Session tokens

| Search Box | ts-maps with MapsHQ |
| --- | --- |
| `session_token` on `suggest` and `retrieve` | `sessionToken` on `suggest` and `retrieve`, sent as `session_token` |
| `new SessionToken()` from search-js-core | `new GeocoderSession()`, with `session.token()` per call and `session.end()` after the `retrieve`; or `createSessionToken()` for a bare token |
| Search JS components manage the token | The geocoder control, the search control, `AddressAutocomplete` and every framework binding manage it |

A MapsHQ session is up to 50 `suggest` calls and the `retrieve` that ends it, and lapses after 120 seconds without a call. The 51st `suggest` starts a new session. `GeocoderSession` renews its token after the same idle time. See [sessions and usage](../guide/mapshq.md#sessions-and-usage).

## Parameters

| Search Box | ts-maps option | MapsHQ wire parameter | |
| --- | --- | --- | --- |
| `q` | the `query` argument | `q` | 1 to 200 characters. |
| `limit` | `limit` | `limit` | 1 to 10, default 5. |
| `proximity=lng,lat` | `proximity: { lat, lng }` | `lat`, `lng` | Note the order: ts-maps takes an object, so there is nothing to swap. |
| `proximity=ip` | leave `proximity` out | | With neither `proximity` nor `countries`, MapsHQ biases softly towards the caller's country. It never filters by it. |
| `country=us,ca` | `countries: ['US', 'CA']` | `countries=us,ca` | ISO 3166-1 alpha-2, any case. A filter. |
| `bbox=minLng,minLat,maxLng,maxLat` | `bbox: [west, south, east, north]` | `bbox` | Same order. |
| `language=de` | `language: 'de'` | `language` | BCP 47. |
| `types=address,place,postcode` | `types: ['address', 'place', 'postcode']` on `AddressAutocomplete` | `types` | MapsHQ's types are `address`, `street`, `place` and `postcode`. |
| `navigation_profile`, `origin`, `eta_type` | none | | Not part of MapsHQ v1. |
| `poi_category`, `/category` | none | | MapsHQ v1 has no POI search. The [search control](../concepts/search.md) finds POIs in the map's own tiles. |

## Result fields

A suggestion is a `GeocodingSuggestion` and a retrieved feature is a `GeocodingResult`. Coordinates are `{ lat, lng }` objects throughout, never `[lng, lat]` arrays.

| Search Box | ts-maps |
| --- | --- |
| suggestion `mapbox_id` | `suggestion.id`, passed to `retrieve` |
| suggestion `name` | `suggestion.text` |
| suggestion `place_formatted` | `suggestion.secondaryText` |
| suggestion `feature_type` | `suggestion.placeType` |
| retrieved `geometry.coordinates` `[lng, lat]`, or `properties.coordinates` | `result.center` `{ lat, lng }` |
| retrieved `bbox` | `result.bbox` `[west, south, east, north]` |
| `properties.full_address` | `result.text` |
| `properties.feature_type` | `result.placeType`: `address`, `place`, `postcode`, `region` or `country` |
| `context.address.address_number` | `properties.housenumber` (also `house_number`) |
| `context.street.name` | `properties.street` (also `road`) |
| `context.place.name` | `properties.city` |
| `context.region.region_code` | `properties.state` |
| `context.postcode.name` | `properties.postcode` |
| `context.country.country_code` | `properties.country_code` |
| `properties.coordinates.accuracy` | `properties.confidence` (`rooftop`, `interpolated`, `street`) and the finer `properties.accuracy` |
| `attribution` | `geocoder.attribution`, shown in the map's attribution by the controls |

`addressFields(result)` from `ts-maps/autocomplete` gives the parts as form fields (`line1`, `line2`, `city`, `region`, `postalCode`, `country`), formatted for the address's country.

## Components

| Search JS | ts-maps |
| --- | --- |
| `<mapbox-search-box>` / `MapboxSearchBox` bound to a map | `control.geocoder({ provider })`, or `control.search({ provider })` for the Apple Maps-style search with place cards |
| `<mapbox-address-autofill>` / `autofill()` | `new AddressAutocomplete(input, { provider, autofill })` from `ts-maps/autocomplete` |
| `@mapbox/search-js-react` `<SearchBox>` | `<GeocoderControl provider={geocoder}>` or `<Search provider={geocoder}>` inside `<Map>` |
| `@mapbox/search-js-react` `<AddressAutofill>` | `<AddressAutocomplete provider={geocoder}>`, in every binding |
| `retrieve` event | `select` (`onSelect`, `@select`) with `{ result }`, a full `GeocodingResult` |
| `suggest` event | `results` with `{ query, suggestions }` |
| `suggesterror` event | `error` with `{ query, error }` |
| `autocomplete="address-line1"` and friends, read from the form | `autofill: { line1, line2, city, region, postalCode, country }`, each a selector or element; the attributes are set for you |
| `theme` (CSS variables object) | the `--tsmap-ac-*` CSS variables of `ts-maps/autocomplete.css` |

## Before and after

An address form in React, with Search Box's autofill:

```tsx
// Before: @mapbox/search-js-react
import { AddressAutofill } from '@mapbox/search-js-react'

export function ShippingForm() {
  return (
    <form>
      <AddressAutofill accessToken="pk.…" options={{ country: 'us', language: 'en' }} onRetrieve={res => save(res.features[0])}>
        <input name="address" autoComplete="address-line1" />
      </AddressAutofill>
      <input name="city" autoComplete="address-level2" />
      <input name="state" autoComplete="address-level1" />
      <input name="zip" autoComplete="postal-code" />
    </form>
  )
}
```

The same form on MapsHQ:

<!-- snippet: react -->

```tsx
// After: ts-maps with MapsHQ
import { AddressAutocomplete } from '@ts-maps/react'
import { MapsHQGeocoder } from 'ts-maps/services'
import 'ts-maps/autocomplete.css'

const geocoder = new MapsHQGeocoder({ apiKey: 'mapshq_pk_…' })

export function ShippingForm() {
  return (
    <form>
      <AddressAutocomplete
        name="address"
        provider={geocoder}
        countries={['US']}
        language="en"
        autofill={{ city: '[name=city]', region: '[name=state]', postalCode: '[name=zip]' }}
        onSelect={({ result }) => save(result)}
      />
      <input name="city" />
      <input name="state" />
      <input name="zip" />
    </form>
  )
}
```

And a hand-rolled typeahead on search-js-core:

```ts
// Before: @mapbox/search-js-core
import { SearchBoxCore, SessionToken } from '@mapbox/search-js-core'

const search = new SearchBoxCore({ accessToken: 'pk.…' })
const sessionToken = new SessionToken()
const { suggestions } = await search.suggest('1600 penn', { sessionToken, country: 'us', proximity: [-77.03, 38.9] })
const { features } = await search.retrieve(suggestions[0], { sessionToken })
const [lng, lat] = features[0].geometry.coordinates
```

```ts
// After: ts-maps with MapsHQ
import { GeocoderSession, MapsHQGeocoder } from 'ts-maps/services'

const geocoder = new MapsHQGeocoder({ apiKey: 'mapshq_pk_…' })
const session = new GeocoderSession()
const suggestions = await geocoder.suggest('1600 penn', { sessionToken: session.token(), countries: ['US'], proximity: { lat: 38.9, lng: -77.03 } })
const result = await geocoder.retrieve(suggestions[0].id, { sessionToken: session.token() })
session.end()
const { lat, lng } = result!.center
```

## Keeping a fallback while you switch

Chain the old provider behind the new one while you compare answers; `MapboxGeocoder` is still in `ts-maps/services`. The chain asks MapsHQ first and Mapbox only when MapsHQ fails or is rate-limited:

```ts
import { geocoderChain, MapboxGeocoder, MapsHQGeocoder } from 'ts-maps/services'

const geocoder = geocoderChain([
  new MapsHQGeocoder({ apiKey: 'mapshq_pk_…' }),
  new MapboxGeocoder({ accessToken: 'pk.…' }),
])
```
