---
title: Style spec & expressions
description: "Mapbox GL style spec sources, layers and data-driven expressions."
---

# Style spec & expressions

<p class="feature-lead">Bring a Mapbox GL style or write your own. Sources and style layers, with data-driven expressions, filters, feature state and <code>queryRenderedFeatures</code>.</p>

<iframe class="ts-maps-demo" src="/playground/examples/04-style-spec.html" title="Style spec, running" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>Every common layer type</h3><p><code>fill</code>, <code>line</code>, <code>circle</code>, <code>symbol</code>, <code>fill-extrusion</code>, <code>heatmap</code>, <code>hillshade</code>, <code>raster</code> and <code>background</code>.</p></div>
<div class="feature-point"><h3>Expressions</h3><p><code>match</code>, <code>interpolate</code>, <code>step</code>, <code>case</code>, <code>coalesce</code> and the rest, evaluated per feature and per zoom.</p></div>
<div class="feature-point"><h3>Live edits</h3><p><code>setPaintProperty</code>, <code>setLayoutProperty</code>, <code>setFilter</code> and <code>setFeatureState</code> repaint without reloading tiles.</p></div>
<div class="feature-point"><h3>Querying</h3><p><code>queryRenderedFeatures</code> tells you what is under the pointer, by layer.</p></div>
</div>

## In code

```ts
map.on('style.load', () => {
  map.addSource('midtown', { type: 'geojson', data: polygon })
  map.addStyleLayer({
    id: 'midtown-fill',
    type: 'fill',
    source: 'midtown',
    paint: { 'fill-color': ['match', ['get', 'kind'], 'park', '#22c55e', '#4f46e5'], 'fill-opacity': 0.25 },
  })
})

map.setPaintProperty('midtown-fill', 'fill-color', '#e11d48')
```

## Learn more

- [Style spec](/concepts/style-spec)
- [Expressions API](/api/expressions)
- [Vector tiles from scratch](/examples/03-vector-tile)
- [Style spec example](/examples/04-style-spec)

---

[← Vector basemaps](/features/basemaps) · [Labels & symbols →](/features/labels)
