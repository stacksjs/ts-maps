---
title: Indoor maps
description: "IMDF venues, a floor at a time, searchable by name."
---

# Indoor maps

<p class="feature-lead">Airports, malls and campuses from IMDF venues: one floor at a time with a level picker, and every unit searchable from the same search box.</p>

<iframe class="ts-maps-demo" src="/playground/examples/14-indoor.html" title="Indoor maps, running" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>IMDF</h3><p>Load an IMDF archive and get units, openings, amenities and levels.</p></div>
<div class="feature-point"><h3>Levels</h3><p>A level picker that appears when the venue is in view.</p></div>
<div class="feature-point"><h3>Searchable</h3><p><code>indoor.connect(search)</code> puts shops and gates in the search results.</p></div>
</div>

## In code

```ts
const search = control.search().addTo(map)
const indoor = indoorMap({ venue: '/imdf/terminal.zip' }).addTo(map)
indoor.connect(search)
```

## Learn more

- [Indoor Maps](/concepts/indoor)
- [Indoor example](/examples/14-indoor)

---

[← Map types & traffic](/features/map-types) · [Look Around →](/features/look-around)
