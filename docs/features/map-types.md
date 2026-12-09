---
title: Map types & traffic
description: "Explore, Driving, Transit, Satellite and live traffic."
---

# Map types & traffic

<p class="feature-lead">Explore, Driving, Transit and Satellite views from one basemap, switched with <code>control.mapType()</code>. Add live traffic flow and incidents with your key.</p>

<iframe class="ts-maps-demo" src="/playground/examples/13-map-types.html" title="Map types, running" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>Four views</h3><p>Each tuned for its job: roads emphasised for driving, lines and stops for transit, imagery for satellite.</p></div>
<div class="feature-point"><h3>Live traffic</h3><p><code>trafficLayer()</code> with Mapbox or TomTom flow tiles, or your own.</p></div>
<div class="feature-point"><h3>Incidents</h3><p>TomTom incidents drawn on the roads they affect.</p></div>
<div class="feature-point"><h3>One switch</h3><p>A Traffic toggle on the same card as the map types.</p></div>
</div>

## In code

```ts
import { control, mapTypes, trafficLayer, trafficSources } from 'ts-maps'

const traffic = trafficLayer({ source: trafficSources.tomtom(key) })
control.mapType({ types: mapTypes({ url: BASEMAP }), traffic }).addTo(map)
```

## Learn more

- [Map Types & Traffic](/concepts/map-types)
- [Map types example](/examples/13-map-types)

---

[← Directions & navigation](/features/directions) · [Indoor maps →](/features/indoor)
