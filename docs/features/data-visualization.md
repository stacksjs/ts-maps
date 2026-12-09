---
title: Data visualization
description: "Heatmaps, clusters, choropleths and 3D prisms."
---

# Data visualization

<p class="feature-lead">Turn your data into a map people understand: heatmaps for density, clusters for thousands of points, and choropleths, flat or extruded into 3D.</p>

<iframe class="ts-maps-demo" src="/playground/examples/18-extruded-choropleth.html" title="Extruded choropleth, running" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>Heatmaps</h3><p><code>HeatmapLayer</code> or a <code>heatmap</code> style layer, with your own radius, blur and gradient.</p></div>
<div class="feature-point"><h3>Clusters</h3><p><code>GeoJSONClusterSource</code> groups thousands of points and expands them as you zoom.</p></div>
<div class="feature-point"><h3>Choropleths in 3D</h3><p><code>fill-extrusion</code> with expressions turns any GeoJSON into prisms, with markers that sit on their roofs.</p></div>
<div class="feature-point"><h3>Interactive</h3><p>Hover and click with <code>queryRenderedFeatures</code> and <code>setFeatureState</code>.</p></div>
</div>

## In code

```ts
map.addSource('cells', { type: 'geojson', data, promoteId: 'code' })
map.addStyleLayer({
  id: 'prisms',
  type: 'fill-extrusion',
  source: 'cells',
  paint: {
    'fill-extrusion-height': ['*', 0.25, ['get', 'value']],
    'fill-extrusion-color': ['interpolate', ['linear'], ['get', 'lean'], -0.5, '#b91c1c', 0.5, '#1d4ed8'],
  },
})
```

## Learn more

- [Heatmap example](/examples/05-heatmap)
- [Clusters example](/examples/07-clusters)
- [Extruded choropleth](/examples/18-extruded-choropleth)
- [Clustering demo](/demos/5-clustering)

---

[← Labels & symbols](/features/labels) · [3D buildings & landmarks →](/features/3d)
