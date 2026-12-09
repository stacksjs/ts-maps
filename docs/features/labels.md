---
title: Labels & symbols
description: "Collision-aware labels that stay upright as the map turns."
---

# Labels & symbols

<p class="feature-lead">Street names, places and icons placed so none overlap, curved along roads and kept upright as you rotate and tilt. Markers and popups too, with the Leaflet API you know.</p>

<iframe class="ts-maps-demo" src="/playground/10-labels.html?embed" title="Labels, running" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>No overlaps</h3><p>A collision index places labels by priority, every frame, so the map never turns into a pile of text.</p></div>
<div class="feature-point"><h3>Upright at any angle</h3><p>Line labels follow the road and flip so they always read left to right.</p></div>
<div class="feature-point"><h3>Markers and popups</h3><p><code>Marker</code>, <code>DivIcon</code>, <code>Popup</code> and <code>Tooltip</code>, draggable, and standing on terrain and 3D roofs.</p></div>
<div class="feature-point"><h3>Use the index yourself</h3><p><code>CollisionIndex</code> from <code>ts-maps/symbols</code> declutters your own markers.</p></div>
</div>

## In code

```ts
import { DivIcon, Marker } from 'ts-maps'

new Marker([40.758, -73.9855], { icon: new DivIcon({ html: '<div class="pin"></div>' }), draggable: true })
  .addTo(map)
  .bindPopup('<b>Hello from ts-maps</b>')
  .openPopup()
```

## Learn more

- [Layers](/concepts/layers)
- [Symbols example](/examples/08-symbols)
- [Labels demo](/demos/10-labels)
- [Symbols demo](/demos/3-symbols)

---

[← Style spec & expressions](/features/style-spec) · [Data visualization →](/features/data-visualization)
