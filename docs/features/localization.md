---
title: Localization
description: "One locale for every control, voice and instruction."
---

# Localization

<p class="feature-lead">One <code>locale</code> option sets the language of every control, turn-by-turn instruction and its voice. English and German built in; <code>addMessages</code> adds another.</p>

<iframe class="ts-maps-demo" src="/playground/examples/17-localization.html" title="Localization, running" loading="lazy" allow="geolocation; fullscreen" style="width: 100%; height: 520px; border: 0; border-radius: 14px; background: #0b1026;"></iframe>

<div class="feature-points">
<div class="feature-point"><h3>Everywhere at once</h3><p>Search, map types, offline maps, place cards and navigation all follow the map's locale.</p></div>
<div class="feature-point"><h3>Sensible fallback</h3><p><code>de-AT</code> falls back to <code>de</code>, then English; the browser's language is the default.</p></div>
<div class="feature-point"><h3>Add your own</h3><p><code>addMessages('fr', { … })</code> and the map speaks French.</p></div>
</div>

## In code

```ts
const map = new Map('map', { center: [52.52, 13.405], zoom: 14, locale: 'de', style })
control.search().addTo(map) // "Karten durchsuchen"
```

## Learn more

- [Localization](/concepts/localization)
- [Localization example](/examples/17-localization)

---

[← Framework bindings](/features/frameworks) · [Territory games →](/features/territory)
