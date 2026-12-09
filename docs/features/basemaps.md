---
title: Vector basemaps
description: "Light and dark basemaps from any OpenMapTiles source, no key."
---

# Vector basemaps

<p class="feature-lead">A complete, good-looking basemap in one line. <code>styles.light</code> and <code>styles.dark</code> draw any OpenMapTiles source: our own planet tiles, OpenFreeMap, a PMTiles archive or your own server.</p>

<iframe class="ts-maps-demo" src="/playground/showcase.html?scene=paris&autoplay=0" title="Our planet tiles, styled dark" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>Keyless by default</h3><p>Point it at our planet tiles or OpenFreeMap and you have a world map with no account, no token and no bill.</p></div>
<div class="feature-point"><h3>Light and dark</h3><p>Two hand-tuned themes from the same tiles. Switch with <code>setStyle</code>; the map chrome follows the page's theme.</p></div>
<div class="feature-point"><h3>Decoded off the main thread</h3><p>Vector tiles are parsed and tessellated on worker threads, so panning stays smooth on long pages and slow phones.</p></div>
<div class="feature-point"><h3>Your palette</h3><p>Override any colour with <code>palette</code>, rename source layers with <code>sourceLayers</code>, or start from scratch with a full style.</p></div>
</div>

## In code

```ts
import { Map, styles } from 'ts-maps'

const map = new Map('map', {
  center: [48.8584, 2.2945],
  zoom: 14,
  style: styles.dark({ url: 'https://tiles.openfreemap.org/planet' }),
})
```

## Learn more

- [Styles & Theming](/concepts/styles-and-theming)
- [Vector tiles](/concepts/vector-tiles)
- [Basic map example](/examples/01-basic-map)
- [Basemap demo](/demos/12-basemap)

---

[← All features](/features/) · [Style spec & expressions →](/features/style-spec)
