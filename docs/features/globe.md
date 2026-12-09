---
title: Globe projection
description: "A WebGL globe that unrolls into the flat map as you zoom."
---

# Globe projection

<p class="feature-lead"><code>projection: 'globe'</code> draws the world as a sphere, textured with the same tiles as the flat map, with an atmosphere at its edge. Between zoom 5.5 and 6 it fades into the flat map.</p>

<iframe class="ts-maps-demo" src="/playground/examples/12-globe.html" title="Globe, running" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>One option</h3><p>No second renderer, no second style. The globe uses the tiles, labels and markers you already have.</p></div>
<div class="feature-point"><h3>Seamless</h3><p>Zoom in and the sphere unrolls into Web Mercator; zoom out and it curls back up.</p></div>
<div class="feature-point"><h3>Atmosphere</h3><p><code>setFog</code> and <code>setSky</code> colour the halo and the space behind.</p></div>
<div class="feature-point"><h3>Switch at runtime</h3><p><code>setProjection('globe' | 'mercator')</code>, and a <code>projectionchange</code> event.</p></div>
</div>

## In code

```ts
const map = new Map('map', {
  center: [30, 10],
  zoom: 2.5,
  projection: 'globe',
  style: styles.dark({ url: 'https://tiles.openfreemap.org/planet' }),
})

map.setFog({ 'color': '#ffffff', 'space-color': '#0b1026' })
```

## Learn more

- [3D & the Globe](/concepts/3d)
- [Globe example](/examples/12-globe)
- [Globe demo](/demos/8-globe)

---

[← 3D buildings & landmarks](/features/3d) · [Terrain, fog & sky →](/features/terrain)
