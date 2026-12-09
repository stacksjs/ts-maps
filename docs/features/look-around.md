---
title: Look Around
description: "Street-level imagery to look around and walk through."
---

# Look Around

<p class="feature-lead">Street-level imagery from Panoramax or Mapillary, opened from the map or from a place card, to look around and walk down the street.</p>

<iframe class="ts-maps-demo" src="/playground/examples/16-look-around.html" title="Look Around, running" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>Open imagery</h3><p>Panoramax with no key, or Mapillary with yours.</p></div>
<div class="feature-point"><h3>Walk through</h3><p>Step from one panorama to the next along the street.</p></div>
<div class="feature-point"><h3>From search</h3><p>Place cards offer Look Around where imagery exists.</p></div>
</div>

## In code

```ts
const look = lookAround().addTo(map)
look.open([48.86145, 2.33458], { heading: 100 })

control.search({ lookAround: look }).addTo(map)
```

## Learn more

- [Look Around](/concepts/look-around)
- [Look Around example](/examples/16-look-around)
- [Look Around demo](/demos/17-look-around)

---

[← Indoor maps](/features/indoor) · [Offline maps →](/features/offline)
