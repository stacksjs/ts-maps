---
title: Terrain, fog & sky
description: "Real elevation, hillshading, fog and a sky at the horizon."
---

# Terrain, fog & sky

<p class="feature-lead">Raise the ground from elevation tiles and the mountains stand up. Hillshade the slopes, fog the distance and paint the sky, all from a few calls.</p>

<iframe class="ts-maps-demo" src="/playground/examples/06-terrain.html" title="Terrain and hillshade, running" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>setTerrain</h3><p>One <code>raster-dem</code> source raises the ground, with an exaggeration you can change live.</p></div>
<div class="feature-point"><h3>Hillshade</h3><p>A <code>hillshade</code> layer shades the slopes from the same tiles.</p></div>
<div class="feature-point"><h3>Things stand on it</h3><p>Labels, markers and popups sit on the surface, and labels behind a ridge are hidden.</p></div>
<div class="feature-point"><h3>Elevation queries</h3><p><code>queryTerrainElevation(latlng)</code> gives you the height of any point.</p></div>
</div>

## In code

```ts
map.on('style.load', () => {
  map.addSource('dem', {
    type: 'raster-dem',
    tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
    tileSize: 256,
    encoding: 'terrarium',
  })
  map.addStyleLayer({ id: 'hillshade', type: 'hillshade', source: 'dem' }, 'water')
  map.setTerrain({ source: 'dem', exaggeration: 1.2 })
})

map.setSky({ 'sky-color': '#87ceeb', 'horizon-color': '#ffd580' })
map.setFog({ 'color': '#f5f7fa', 'horizon-blend': 0.15 })
```

## Learn more

- [Terrain](/concepts/terrain)
- [Terrain example](/examples/06-terrain)
- [Sky & fog demo](/demos/7-3d)

---

[← Globe projection](/features/globe) · [Camera & gestures →](/features/camera)
