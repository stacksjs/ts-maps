---
title: Offline maps
description: "Download an area; map, search and directions keep working."
---

# Offline maps

<p class="feature-lead">Download an area with <code>control.offlineMaps()</code>. Its tiles, fonts, places and roads are kept in the browser, so the map, search and directions work with no connection.</p>

<iframe class="ts-maps-demo" src="/playground/examples/11-offline.html" title="Offline maps, running" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>Whole areas</h3><p>Pick a region and zoom range; see the size before you download.</p></div>
<div class="feature-point"><h3>Search and routing too</h3><p>Places and the road graph come along, so search and directions work offline.</p></div>
<div class="feature-point"><h3>Managed</h3><p>List, update and delete downloads from the control or <code>map.offline</code>.</p></div>
</div>

## In code

```ts
control.offlineMaps({ resources: ['https://tiles.openfreemap.org/planet'] }).addTo(map)
```

## Learn more

- [Offline Maps](/concepts/offline)
- [Offline example](/examples/11-offline)
- [Offline demo](/demos/14-offline)

---

[← Look Around](/features/look-around) · [Self-hosted tiles →](/features/self-hosting)
