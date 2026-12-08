# Using MapsHQ

[MapsHQ](https://github.com/stacksjs/mapshq) is a hosted geocoder and basemap built for ts-maps: address-level typeahead with sessions, one-shot search and reverse geocoding, address verification, and a vector basemap in the OpenMapTiles schema. Everything on this page is in ts-maps already; MapsHQ needs only a key.

This page covers search on a map, an address field with no map, the basemap, attribution and sessions, and then the same setup in each framework binding. MapsHQ's own API reference lives with MapsHQ, in [its repository](https://github.com/stacksjs/mapshq).

## Getting a key

Keys are made in the MapsHQ dashboard, per project. There are two kinds:

- **Publishable** keys (`mapshq_pk_…`) are for the browser and the app. Each is restricted to the origins you list for it and may only read: suggest, retrieve, search, reverse and tiles.
- **Secret** keys (`mapshq_sk_…`) are for your server. They may call every endpoint, address verification and batch geocoding included, and are refused in a URL.

ts-maps sends the key in the `X-MapsHQ-Key` header, never in a URL. Keep secret keys in your server's environment, never in client code.

## Search on the map

`MapsHQGeocoder` is a geocoder provider like any other, so it goes wherever one goes. With the geocoder control:

```ts
import { control, Map, styles } from 'ts-maps'
import { MapsHQGeocoder } from 'ts-maps/services'

const key = 'mapshq_pk_…'
const map = new Map('map', { center: [38.8977, -77.0365], zoom: 13, style: styles.mapshq({ key }) })

control.geocoder({ provider: new MapsHQGeocoder({ apiKey: key }), countries: ['US'] }).addTo(map)
```

Or with the Apple Maps-style [search control](../concepts/search.md), which merges MapsHQ's addresses with the places already on the map and in downloaded offline maps:

```ts
import { control } from 'ts-maps'
import { MapsHQGeocoder } from 'ts-maps/services'

control.search({ provider: new MapsHQGeocoder({ apiKey: 'mapshq_pk_…' }) }).addTo(map)
```

Both ask `suggest` while someone types and `retrieve` once when they choose, under one session token (see [sessions and usage](#sessions-and-usage)). `select` and `geocodeselect` always carry a full `GeocodingResult`, with the address parts in `properties` (`housenumber`, `street`, `city`, `state`, `postcode`, `country_code`) and MapsHQ's `confidence` (`rooftop`, `interpolated` or `street`) and `source`. [Services](../concepts/services.md#mapshq) lists every option and error.

## An address field with no map

For checkout, signup and shipping forms, `AddressAutocomplete` attaches to a plain `<input>`, with no map on the page and no renderer in the bundle:

```ts
import { AddressAutocomplete } from 'ts-maps/autocomplete'
import { MapsHQGeocoder } from 'ts-maps/services'
import 'ts-maps/autocomplete.css'

const field = new AddressAutocomplete('#line1', {
  provider: new MapsHQGeocoder({ apiKey: 'mapshq_pk_…' }),
  countries: ['US'],
  types: ['address'],
  autofill: { city: '#city', region: '#state', postalCode: '#zip', country: '#country' },
})

field.on('select', ({ result }) => console.log(result.center, result.properties?.confidence))
```

Choosing an address fills the form's own fields in the order the country writes them. [Address autocomplete](../concepts/autocomplete.md) has every option, the keyboard and screen-reader behaviour, and the styling variables.

## The basemap

`styles.mapshq()` is the built-in light or dark style on the MapsHQ tile host, `https://tiles.mapshq.org`:

```ts
import { Map, styles } from 'ts-maps'

new Map('map', {
  center: [40.7128, -74.006],
  zoom: 12,
  theme: 'dark',
  style: styles.mapshq({ key: 'mapshq_pk_…', theme: 'dark' }),
})
```

The key travels in the `X-MapsHQ-Key` header to the tile host only. The style carries it in its metadata and the map applies it through its request hook, so it is in no tile URL, no cache key and no log. [Styles & theming](../concepts/styles-and-theming.md) has the options, including `keyTransport: 'query'` for a renderer without the hook.

### Keyed tiles in a style of your own

A style you wrote yourself, pointed at `tiles.mapshq.org`, gets the key the same way any keyed tile host does, through `transformRequest`. Match the MapsHQ host so the key goes nowhere else:

```ts
import { Map } from 'ts-maps'

const key = 'mapshq_pk_…'

new Map('map', {
  style: '/styles/my-style.json', // sources at https://tiles.mapshq.org/tiles.json
  transformRequest: url => url.startsWith('https://tiles.mapshq.org/')
    ? { url, headers: { 'X-MapsHQ-Key': key } }
    : undefined,
})
```

[Authenticated tiles](../concepts/vector-tiles.md#authenticated-tiles) covers the hook, and offline downloads and the tile cache honour it too.

## Attribution

MapsHQ's data comes from OpenStreetMap, national address registries and other open sources, each with its own credit. ts-maps shows them for you:

- The basemap's credit comes from the tile host's TileJSON into the map's attribution control.
- Every geocoding answer carries the credit of the data that answered. `MapsHQGeocoder` keeps the latest in `geocoder.attribution`, and the geocoder and search controls add it to the map's attribution.

With no map on the page, show `geocoder.attribution` near the field yourself, for instance under the suggestion list. Do not remove the attribution control from a map that shows MapsHQ data.

## Sessions and usage

Typeahead is billed by session, not by keystroke. A session is up to 50 `suggest` calls and the one `retrieve` that ends it, all carrying the same `session_token`. It also ends after 120 seconds without a call, or when the field is cleared; an abandoned session counts once. `search`, `reverse`, address verification and each batch row count as one request each.

The controls, `AddressAutocomplete` and every binding handle sessions on their own: they create a token at the first keystroke, send it with each `suggest` and the final `retrieve`, and renew it after the idle timeout. To drive the pair yourself, use `GeocoderSession`:

```ts
import { GeocoderSession, MapsHQGeocoder } from 'ts-maps/services'

const geocoder = new MapsHQGeocoder({ apiKey: 'mapshq_pk_…' })
const session = new GeocoderSession()

const suggestions = await geocoder.suggest('1600 penn', { sessionToken: session.token(), countries: ['US'] })
const result = await geocoder.retrieve(suggestions[0].id, { sessionToken: session.token() })
session.end()
```

Use `search` for one-off lookups, such as geocoding a stored address, and `suggest`/`retrieve` for anything a person types into.

`suggest` and `search` also take `types` to narrow what comes back: `['address']` for a delivery form, `['street']`, `['postcode']`, or `['place']` for cities and towns. Leave it out for every kind.

## Batch geocoding

To geocode a file of addresses, a customer table or an import, submit them as one batch job instead of looping over `search`. MapsHQ works through the job on its own queue, so typeahead stays fast, and you collect the results when it is done. Batch jobs need a secret key, so this runs on your server:

```ts
import { MapsHQBatchGeocoder } from 'ts-maps/services'

const batch = new MapsHQBatchGeocoder({ apiKey: process.env.MAPSHQ_SECRET_KEY! })

const { id } = await batch.submit([
  '1600 Pennsylvania Ave NW, Washington, DC',
  { line: '10 Downing Street', city: 'London', postalCode: 'SW1A 2AA', country: 'GB' },
], { countries: ['US', 'GB'] })

await batch.wait(id, { onProgress: s => console.log(`${s.processed}/${s.total}`) })

for await (const row of batch.results(id)) {
  if (row.status === 'failed')
    console.warn(row.index, row.error)
  else
    console.log(row.index, row.result?.center ?? 'no match')
}
```

- `submit(rows, { countries, language, signal })` takes free-form strings or the structured fields address verification takes, and answers `{ id }`. Keep the id to come back to the job later, from another process if you like.
- `status(id)` answers `{ state, total, processed, jobs }`, `state` being `queued`, `running`, `completed` or `failed`.
- `wait(id, { intervalMs, maxIntervalMs, onProgress, signal })` polls until the job completes, backing off from one second to thirty, and rejects with `MapsHQBatchFailedError` if it fails.
- `results(id, { signal })` streams the result file as it downloads, one row at a time and in input order. A row is `{ index, input, status, result, error? }`: `matched` with a `GeocodingResult`, `unmatched` with `null`, or `failed` with the reason in `error`. A failed row does not stop the others.
- `cancel(id)` stops and deletes the job.

A job holds up to 100,000 rows (`MAPSHQ_BATCH_MAX_ROWS`). A larger input is split into several jobs for you; the id then names them all, and `status`, `wait`, `results` and `cancel` treat them as one, with `index` counting across the whole input. If MapsHQ refuses one part, the parts already accepted are cancelled before the error reaches you. To hear when a job ends without polling, register a webhook endpoint for `batch.completed` and `batch.failed` in the MapsHQ dashboard (or with `POST /api/webhooks`): MapsHQ signs and retries those deliveries, and takes no per-job callback URL. Aborting the signal stops polling or the download at once. Each row counts as one request. The result file is downloaded straight from the link MapsHQ gives; the key is never sent to it.

## Routes, matrices, isochrones and elevation

The same key routes too. The providers plug in wherever ts-maps takes a directions, matrix, isochrone or elevation provider, including `TurnByTurn`:

```ts
import { MapsHQDirections, MapsHQIsochrone, MapsHQMatrix } from 'ts-maps/services'

const options = { apiKey: 'mapshq_pk_…' }
const [route] = await new MapsHQDirections(options).getDirections(
  [{ lat: 38.8977, lng: -77.0365 }, { lat: 38.8893, lng: -77.0502 }],
  { profile: 'cycling', alternatives: true },
)
const polygons = await new MapsHQIsochrone(options).getIsochrones({ lat: 38.8977, lng: -77.0365 }, { contours: [10, 20] })
const { durations } = await new MapsHQMatrix(options).getMatrix(origins, destinations, { profile: 'walking' })
```

MapsHQ bills a route per request, a matrix per element and an isochrone per contour; your plan sets how large one request may be. A navigation trip is the exception: directions that share a `sessionToken` count once, as one navigation session, however many times the driver is rerouted, until 30 minutes pass without a request. `TurnByTurn` makes a token for each trip on its own, when it previews the routes, and sends it with every reroute; pass `sessionToken` to `getDirections` to group your own requests the same way.

```ts
import { TurnByTurn } from 'ts-maps'
import { MapsHQDirections } from 'ts-maps/services'

const nav = new TurnByTurn(map, { directions: new MapsHQDirections({ apiKey: 'mapshq_pk_…' }) })
await nav.preview(from, to) // opens the trip's session
nav.start() // reroutes on the way are part of it
```

 `MapsHQElevation` answers a height in metres per point. The [services reference](../concepts/services.md#mapshq) lists every option.

## Errors and fallbacks

Failures are typed: `MapsHQAuthError` (a missing, wrong or origin-restricted key), `MapsHQRateLimitError` (a `RateLimitError`, with `retryAfter`), `MapsHQQuotaError` (with `upgradeUrl`) and `MapsHQError`, each with the `requestId` to quote. To keep search working when MapsHQ is unreachable or busy, chain a second geocoder after it. A rate-limited MapsHQ is skipped until it may be asked again:

```ts
import { geocoderChain, MapsHQGeocoder, PhotonGeocoder } from 'ts-maps/services'

const geocoder = geocoderChain([
  new MapsHQGeocoder({ apiKey: 'mapshq_pk_…' }),
  new PhotonGeocoder({ baseUrl: 'https://geo.example.com' }),
])
```

## In each framework

Each binding has the same pieces under the same names: a map with the MapsHQ basemap, the geocoder control on it, and an address field with no map. These snippets are checked by each binding's tests, so they stay in step with the components.

### React

<!-- snippet: react -->

```tsx
import { AddressAutocomplete, GeocoderControl, Map } from '@ts-maps/react'
import { styles } from 'ts-maps'
import { MapsHQGeocoder } from 'ts-maps/services'
import 'ts-maps/autocomplete.css'

const key = 'mapshq_pk_…'
const geocoder = new MapsHQGeocoder({ apiKey: key })
const basemap = styles.mapshq({ key })

export function Checkout() {
  return (
    <>
      <Map center={[38.8977, -77.0365]} zoom={13} style={basemap} containerStyle={{ height: 480 }}>
        <GeocoderControl provider={geocoder} placeholder="Search for an address" />
      </Map>
      <AddressAutocomplete provider={geocoder} countries={['US']} onSelect={({ result }) => console.log(result.center)} />
    </>
  )
}
```

### Vue

<!-- snippet: vue -->

```vue
<script setup lang="ts">
import { GeocoderControl, Map, AddressAutocomplete as TsAddressAutocomplete } from '@ts-maps/vue'
import { styles } from 'ts-maps'
import { MapsHQGeocoder } from 'ts-maps/services'
import { ref } from 'vue'
import 'ts-maps/autocomplete.css'

const key = 'mapshq_pk_…'
const geocoder = new MapsHQGeocoder({ apiKey: key })
const basemap = styles.mapshq({ key })
const line1 = ref('')
</script>

<template>
  <Map :center="[38.8977, -77.0365]" :zoom="13" :style="basemap" :container-style="{ height: '480px' }">
    <GeocoderControl :options="{ provider: geocoder, placeholder: 'Search for an address' }" />
  </Map>
  <TsAddressAutocomplete v-model="line1" :provider="geocoder" :countries="['US']" @select="({ result }) => console.log(result.center)" />
</template>
```

### Svelte

<!-- snippet: svelte -->

```svelte
<script lang="ts">
  import { AddressAutocomplete, GeocoderControl, Map } from '@ts-maps/svelte'
  import { styles } from 'ts-maps'
  import { MapsHQGeocoder } from 'ts-maps/services'
  import 'ts-maps/autocomplete.css'

  const key = 'mapshq_pk_…'
  const geocoder = new MapsHQGeocoder({ apiKey: key })
  const basemap = styles.mapshq({ key })
</script>

<div style="height: 480px">
  <Map center={[38.8977, -77.0365]} zoom={13} style={basemap}>
    <GeocoderControl provider={geocoder} placeholder="Search for an address" />
  </Map>
</div>
<AddressAutocomplete provider={geocoder} countries={['US']} onSelect={({ result }) => console.log(result.center)} />
```

### Solid

<!-- snippet: solid -->

```tsx
import { AddressAutocomplete, GeocoderControl, Map } from '@ts-maps/solid'
import { styles } from 'ts-maps'
import { MapsHQGeocoder } from 'ts-maps/services'
import 'ts-maps/autocomplete.css'

const key = 'mapshq_pk_…'
const geocoder = new MapsHQGeocoder({ apiKey: key })
const basemap = styles.mapshq({ key })

export function Checkout() {
  return (
    <>
      <Map center={[38.8977, -77.0365]} zoom={13} style={basemap} containerStyle={{ height: '480px' }}>
        <GeocoderControl provider={geocoder} placeholder="Search for an address" />
      </Map>
      <AddressAutocomplete provider={geocoder} countries={['US']} onSelect={({ result }) => console.log(result.center)} />
    </>
  )
}
```

### Nuxt

The components are auto-imported with the `TsMaps` prefix; the geocoder and the style come from `ts-maps`.

<!-- snippet: nuxt -->

```vue
<script setup lang="ts">
import { styles } from 'ts-maps'
import { MapsHQGeocoder } from 'ts-maps/services'

const key = useRuntimeConfig().public.mapshqKey as string
const geocoder = new MapsHQGeocoder({ apiKey: key })
const basemap = styles.mapshq({ key })
const line1 = ref('')
</script>

<template>
  <TsMapsMap :center="[38.8977, -77.0365]" :zoom="13" :style="basemap" :container-style="{ height: '480px' }">
    <TsMapsGeocoderControl :options="{ provider: geocoder, placeholder: 'Search for an address' }" />
  </TsMapsMap>
  <TsMapsAddressAutocomplete v-model="line1" :provider="geocoder" :countries="['US']" @select="({ result }) => console.log(result.center)" />
</template>
```

### stx

A provider object cannot be written in markup, so `<AddressAutocomplete>` names its geocoder, with the key as data. The style is built on the server and handed to the map whole.

<!-- snippet: stx -->

```stx
<Map :center="[38.8977, -77.0365]" :zoom="13" :styleSpec="basemap" containerStyle="height: 480px" />

<AddressAutocomplete :provider="{ provider: 'mapshq', apiKey: key }" placeholder="Street address" :countries="['US']" />

<script server>
  import { styles } from 'ts-maps'

  export const key = 'mapshq_pk_…'
  export const basemap = styles.mapshq({ key })
</script>
```

### React Native

The map runs in a WebView, so its geocoder is named, with the key as data; the address field is native and takes the provider object.

<!-- snippet: react-native -->

```tsx
import { AddressAutocomplete, MapView } from '@ts-maps/react-native'
import { styles } from 'ts-maps'
import { MapsHQGeocoder } from 'ts-maps/services'
import mapRuntime from './map-runtime'

const key = 'mapshq_pk_…'
const runtime = { source: 'inline', bundledSource: mapRuntime } as const
const basemap = styles.mapshq({ key })
const geocoder = new MapsHQGeocoder({ apiKey: key })

export function CheckoutScreen() {
  return (
    <>
      <MapView
        style={{ flex: 1 }}
        runtime={runtime}
        center={[38.8977, -77.0365]}
        zoom={13}
        styleSpec={basemap}
        geocoder={{ provider: 'mapshq', apiKey: key }}
        controls={[{ type: 'geocoder' }]}
      />
      <AddressAutocomplete provider={geocoder} countries={['US']} onSelect={({ result }) => console.log(result.center)} />
    </>
  )
}
```

## Coming from Mapbox

[Migrating from Mapbox Search Box](../migration/from-mapbox-search-box.md) maps Search Box's suggest and retrieve, session tokens, parameters, result fields and components onto these.
