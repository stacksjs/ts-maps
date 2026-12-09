---
title: Camera & gestures
description: "Fractional zoom, rotation, tilt to 85\u00b0 and cinematic flights."
---

# Camera & gestures

<p class="feature-lead">A camera that feels native: fractional zoom, rotation and tilt to 85°, cinematic <code>flyTo</code>, and the gestures people expect on a phone.</p>

<iframe class="ts-maps-demo" src="/playground/examples/02-camera.html" title="Camera, running" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>flyTo, easeTo, jumpTo</h3><p>Animate centre, zoom, bearing and pitch together, or jump instantly.</p></div>
<div class="feature-point"><h3>Touch</h3><p>Pinch to zoom, two-finger twist to rotate and drag to tilt, with inertia.</p></div>
<div class="feature-point"><h3>Cooperative gestures</h3><p>On embedded maps, require Ctrl or two fingers to pan, so the page still scrolls.</p></div>
<div class="feature-point"><h3>Accessible</h3><p>Keyboard navigation, and animation that respects <code>prefers-reduced-motion</code>.</p></div>
</div>

## In code

```ts
map.flyTo([51.5074, -0.1278], 13)
map.easeTo({ bearing: 30, pitch: 50, duration: 900 })
map.jumpTo({ center: [48.8566, 2.3522], zoom: 14, bearing: 20, pitch: 40 })
```

## Learn more

- [The Map](/concepts/map)
- [Camera example](/examples/02-camera)
- [Camera demo](/demos/1-camera)
- [Map API](/api/Map)

---

[← Terrain, fog & sky](/features/terrain) · [Search & autocomplete →](/features/search)
