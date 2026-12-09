---
title: Framework bindings
description: "React, Vue, Svelte, Solid, Nuxt, React Native and stx."
---

# Framework bindings

<p class="feature-lead">Official bindings for React, Vue, Svelte, Solid, Nuxt, React Native and stx, with the same component names, props and events in each. Zero dependencies underneath.</p>

<div class="feature-points">
<div class="feature-point"><h3>Same API everywhere</h3><p><code>Map</code>, <code>Marker</code>, <code>Popup</code>, layers and controls, with identical props and events.</p></div>
<div class="feature-point"><h3>React Native</h3><p>The full map in a WebView, with the same components and events.</p></div>
<div class="feature-point"><h3>Nuxt module</h3><p>Registers the components and auto-imports <code>useMap</code> and <code>useMapEvent</code>.</p></div>
<div class="feature-point"><h3>Typed</h3><p>Written in TypeScript, with types for every option, event and style property.</p></div>
</div>

## In code

```tsx
import { Map, Marker } from '@ts-maps/react'
import { styles } from 'ts-maps'
import '@ts-maps/react/styles.css'

const basemap = styles.light({ url: 'https://tiles.openfreemap.org/planet' })

export function App() {
  return (
    <Map center={[40.758, -73.9855]} zoom={13} style={basemap} containerStyle={{ height: 480 }}>
      <Marker position={[40.758, -73.9855]} />
    </Map>
  )
}
```

## Learn more

- [Overview](/guide/framework-bindings)
- [React](/guide/react)
- [Vue](/guide/vue)
- [Svelte](/guide/svelte)
- [Solid](/guide/solid)
- [React Native](/guide/react-native)
- [Nuxt](/guide/nuxt)
- [stx](/guide/stx)

---

[← Self-hosted tiles](/features/self-hosting) · [Localization →](/features/localization)
