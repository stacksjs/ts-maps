---
title: Territory games
description: "Claim the ground you run around, for location games."
---

# Territory games

<p class="feature-lead">Everything for a game where running a loop claims the ground inside it: loop detection from live GPS, ownership, capture animations and conflict-free sync.</p>

<iframe class="ts-maps-demo" src="/playground/11-territory.html?embed" title="Territory capture, running" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>LoopDetector</h3><p>Watches a GPS stream and says when the path closes.</p></div>
<div class="feature-point"><h3>TerritoryStore</h3><p>Who owns what, and what each capture changed.</p></div>
<div class="feature-point"><h3>TerritoryLayer & RunTrailLayer</h3><p>Territories with the capture animation, and the live trail.</p></div>
<div class="feature-point"><h3>TerritoryLog</h3><p>Keeps every client's map identical when captures race.</p></div>
</div>

## In code

```ts
import { LoopDetector, Map, TerritoryLayer, TerritoryStore } from 'ts-maps'

const map = new Map('map', { center: [34.02, -118.47], zoom: 16 })
const store = new TerritoryStore()
map.addLayer(new TerritoryLayer({ store, self: 'me' }))
```

## Learn more

- [Territory capture](/concepts/territory-capture)
- [Territory demo](/demos/11-territory)

---

[← Localization](/features/localization) · [All features →](/features/)
