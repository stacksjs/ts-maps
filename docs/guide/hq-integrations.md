# HQ integrations

Keep map observability in your application's `maps.config.ts`. Import that file
where you construct the map; ts-maps does not read files or environment variables
from the browser. Every integration is opt-in and scoped to a map instance.

```ts
// maps.config.ts
import { defineMapConfig } from 'ts-maps'

export default defineMapConfig({
  center: [0, 0],
  zoom: 3,
  integrations: {
    bughq: { key: 'YOUR_PUBLIC_BUGHQ_INGEST_KEY' },
    analyticshq: { site: 'YOUR_ANALYTICSHQ_SITE_ID' },
    loghq: { key: 'YOUR_PUBLIC_LOGHQ_INGEST_KEY' },
    environment: 'production',
    release: 'my-app-1.0.0',
    sampleRate: 0.1,
    maxQueue: 50,
    flushIntervalMs: 5000,
  },
})
```

```ts
import { Map } from 'ts-maps'
import config from './maps.config'

const map = new Map('map', config)
// Explicitly await delivery when needed. Map rendering never waits for it.
await map.flushTelemetry()
// Removes telemetry listeners and flushes the remaining queue.
map.remove()
```

BugHQ receives map, style, resource, and attached layer errors. AnalyticsHQ
receives `map.load` (with elapsed initialization milliseconds), `map.moveend`,
`map.zoomend`, `map.style.load`, `map.rendererchange`, `map.offline:mode`,
`map.offline:download`, and `map.remove`. LogHQ receives these events and errors
as structured entries on the `ts-maps` channel. Movement is measured at its end,
not on every frame. This does not install global error or console handlers.

The default hosts are `https://bughq.org`, `https://analyticshq.org`, and
`https://loghq.org`. Each destination accepts a `host` for self-hosted instances
or a proxy. AnalyticsHQ also accepts a `url` for a non-browser host; only its
origin is sent. Use public ingestion credentials, never account or read keys.

Set `integrations: false`, or set an individual destination to `false`, to turn
it off. `sampleRate` applies to non-error events; errors remain unsampled. The
queue is capped at 100 events and drops its oldest entry when full. Deliveries
use credential-free fetch, a five-second timeout, and keepalive. Network failures
are dropped without retries or recursive reporting. `flushTelemetry()` waits
for attempts to finish; it does not guarantee ingestion succeeded.

No coordinates, search queries, feature properties, page paths, or referrers
are collected. Queries and fragments are stripped from URLs in error text.
Application error messages can still contain private data: use `beforeSend`
to remove it, or return `null` to suppress an event until the host has consent.
The optional `fetch` function supports a host-owned transport and offline tests.

```ts
integrations: {
  bughq: { key: 'YOUR_PUBLIC_BUGHQ_INGEST_KEY' },
  beforeSend(event) {
    if (!telemetryAllowed()) return null
    if (event.error) event.error.message = redactApplicationData(event.error.message)
    return event
  },
}
```

## Framework components

Keep the same configuration file and pass its `integrations` to the framework
component. React and Solid use `<Map integrations={config.integrations} />`;
Vue (including Nuxt's `TsMapsMap`) uses `:integrations="config.integrations"`;
Svelte uses `integrations={config.integrations}`. Supply the usual center and
zoom props as well. Configuration is read when the map mounts; remount the
component to replace it. The `beforeSend` callback can read current consent
state without remounting.

STX's `Map` and React Native's `MapView` also accept `integrations`, but their
props cross a JSON boundary. Use only the data fields in these wrappers;
`beforeSend` and custom `fetch` functions cannot cross that boundary. Keep the
integration disabled when consent has not been granted. React Native's supplied
WebView runtime must include this HQ integration API. Nuxt uses the Vue
component, so no separate Nuxt configuration is needed.

Layer error listeners attach before `beforeAdd` and `onAdd`, including layers
provided in the map configuration. Removing a layer also detaches telemetry
when the map has not yet received its first view.

## AnalyticsHQ geography dashboards

Sending map events to AnalyticsHQ and displaying visitor geography are separate
parts of the integration. AnalyticsHQ already renders its country choropleth,
country-filter clicks, and live visitor markers using ts-maps and locally served
GeoJSON. Geographic attribution comes from AnalyticsHQ's server-side IP lookup
and its disclosure settings, not from a viewer's map coordinates. Configuring
`integrations.analyticshq` does not send those coordinates or enable finer
visitor-location collection.
