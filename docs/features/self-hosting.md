---
title: Self-hosted tiles
description: "PMTiles in place, or your own tile server on Bun or Workers."
---

# Self-hosted tiles

<p class="feature-lead">Own your whole stack. Read <code>pmtiles://</code> archives in place with no tile server, or serve them with <code>ts-maps/server</code> on Bun or <code>ts-maps/worker</code> on Cloudflare. The map on our homepage runs on exactly that.</p>

<iframe class="ts-maps-demo" src="/playground/showcase.html?scene=city&autoplay=0" title="Our planet tiles, served by ts-maps/worker" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>PMTiles in place</h3><p>One file on any static host or bucket, read with HTTP range requests.</p></div>
<div class="feature-point"><h3>A tile server in ten lines</h3><p><code>createTileServer</code> for Bun; local disk, a public URL or a signed S3/R2 bucket.</p></div>
<div class="feature-point"><h3>At the edge</h3><p><code>createTileWorker</code> serves tiles from R2 on Cloudflare Workers.</p></div>
<div class="feature-point"><h3>Your own search</h3><p><code>ts-maps/gazetteer</code> builds a geocoder from the same data.</p></div>
</div>

## In code

```ts
// server.ts, run with Bun
import { createTileServer } from 'ts-maps/server'

const tiles = createTileServer({
  archive: './planet.pmtiles',
  basePath: '/tiles',
})

Bun.serve({ port: 8080, fetch: tiles.fetch })
```

## Learn more

- [Self-hosted tiles](/concepts/tile-server)
- [Vector tiles](/concepts/vector-tiles)
- [Using MapsHQ](/guide/mapshq)

---

[← Offline maps](/features/offline) · [Framework bindings →](/features/frameworks)
