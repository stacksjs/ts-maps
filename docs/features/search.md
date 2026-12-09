---
title: Search & autocomplete
description: "Search as you type, place cards and Find Nearby."
---

# Search & autocomplete

<p class="feature-lead"><code>control.search()</code> is search as in Apple Maps: suggestions as you type, Find Nearby, a pin for every result and a card for each place, with keyless geocoders by default.</p>

<iframe class="ts-maps-demo" src="/playground/examples/09-search.html" title="Search, running" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>One control</h3><p>Suggestions, categories, results on the map, place cards with hours, directions and saved places.</p></div>
<div class="feature-point"><h3>Address autocomplete</h3><p>A form field that completes and verifies addresses, in every framework binding.</p></div>
<div class="feature-point"><h3>Any geocoder</h3><p>Nominatim and Photon with no key; MapsHQ, Mapbox, MapTiler or Google with yours.</p></div>
<div class="feature-point"><h3>Your own places</h3><p><code>ts-maps/gazetteer</code> builds a place search from your data.</p></div>
</div>

## In code

```ts
import { control, services } from 'ts-maps'

control.search().addTo(map)

// Or ask the geocoder yourself:
const results = await services.defaultGeocoder().search('Tate Modern', { limit: 5 })
```

## Learn more

- [Search](/concepts/search)
- [Autocomplete](/concepts/autocomplete)
- [Search example](/examples/09-search)
- [Search demo](/demos/15-search)

---

[← Camera & gestures](/features/camera) · [Directions & navigation →](/features/directions)
