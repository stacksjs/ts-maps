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
