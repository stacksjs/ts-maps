---
# The homepage: the hero, then the live map, then the tour of features.
layout: home

hero:
  name: "ts-maps"
  text: "Beautiful maps, in pure TypeScript"
  tagline: "Vector basemaps, 3D buildings, a globe, terrain, search, directions and offline maps. Zero dependencies, no key required, with Leaflet's API and the Mapbox style spec."
  announcement:
    tag: "New"
    text: "A Features tour of everything ts-maps does"
    link: /features/
  actions:
    - theme: brand
      text: Get Started
      link: /intro
    - theme: alt
      text: Explore features
      link: /features/
    - theme: alt
      text: View on GitHub
      link: https://github.com/stacksjs/ts-maps
---

<section class="home-showcase">
  <div class="home-showcase-frame">
    <iframe src="/playground/showcase.html" title="ts-maps, live: a tour on our own planet tiles" allow="geolocation; fullscreen"></iframe>
  </div>
  <p class="home-showcase-caption"><span class="home-live-dot"></span> Live, not a video. Drawn by ts-maps from <a href="/features/self-hosting">our own planet tiles</a>. Drag, zoom, tilt, or search for anywhere. <a href="/playground/showcase.html" target="_blank" rel="noopener">Open full screen ↗</a></p>
</section>

<div class="home-stats">
  <div><strong>0</strong><span>runtime dependencies</span></div>
  <div><strong>No key</strong><span>needed to start</span></div>
  <div><strong>7</strong><span>framework bindings</span></div>
  <div><strong>MIT</strong><span>open source</span></div>
</div>

<div class="home-section-head">
  <p class="home-eyebrow">Everything in the box</p>
  <h2>A Mapbox-class feature set, with an API you already know</h2>
  <p>From the first tile to turn-by-turn, it is one library, written in TypeScript, with nothing else to install.</p>
</div>

<div class="home-bento">
  <a class="home-tile home-tile-wide" href="/features/3d">
    <img src="/playground/thumbs/16-landmarks.jpg" alt="" loading="lazy" />
    <div class="home-tile-body"><span class="home-tile-kicker">3D</span><h3>Buildings, landmarks and trees</h3><p>Extruded buildings with roofs, glTF landmarks and trees, drawn together in WebGL.</p></div>
  </a>
  <a class="home-tile" href="/features/globe">
    <img src="/playground/examples/thumbs/12-globe.jpg" alt="" loading="lazy" />
    <div class="home-tile-body"><span class="home-tile-kicker">Globe</span><h3>The whole planet</h3><p>A WebGL globe that unrolls into the flat map as you zoom.</p></div>
  </a>
  <a class="home-tile" href="/features/terrain">
    <img src="/playground/examples/thumbs/06-terrain.jpg" alt="" loading="lazy" />
    <div class="home-tile-body"><span class="home-tile-kicker">Terrain</span><h3>Real elevation</h3><p>Mountains, hillshading, fog and a sky at the horizon.</p></div>
  </a>
  <a class="home-tile" href="/features/search">
    <img src="/playground/examples/thumbs/09-search.jpg" alt="" loading="lazy" />
    <div class="home-tile-body"><span class="home-tile-kicker">Search</span><h3>Search as in Apple Maps</h3><p>Suggestions as you type, place cards and Find Nearby.</p></div>
  </a>
  <a class="home-tile" href="/features/directions">
    <img src="/playground/examples/thumbs/10-turn-by-turn.jpg" alt="" loading="lazy" />
    <div class="home-tile-body"><span class="home-tile-kicker">Navigation</span><h3>Turn-by-turn</h3><p>Routes, lane guidance, a voice and a camera that follows.</p></div>
  </a>
  <a class="home-tile home-tile-wide" href="/features/data-visualization">
    <img src="/playground/examples/thumbs/18-extruded-choropleth.jpg" alt="" loading="lazy" />
    <div class="home-tile-body"><span class="home-tile-kicker">Data</span><h3>Heatmaps, clusters and 3D choropleths</h3><p>Turn your data into a map people understand, flat or extruded.</p></div>
  </a>
</div>

<div class="home-feature-list">
  <a href="/features/basemaps"><strong>Vector basemaps</strong><span>Light and dark, from any OpenMapTiles source.</span></a>
  <a href="/features/style-spec"><strong>Style spec & expressions</strong><span>Sources, layers, filters and feature state.</span></a>
  <a href="/features/labels"><strong>Labels & symbols</strong><span>Never overlapping, always upright.</span></a>
  <a href="/features/camera"><strong>Camera & gestures</strong><span>Tilt to 85°, twist, flyTo.</span></a>
  <a href="/features/map-types"><strong>Map types & traffic</strong><span>Explore, Driving, Transit, Satellite.</span></a>
  <a href="/features/offline"><strong>Offline maps</strong><span>Map, search and directions with no signal.</span></a>
  <a href="/features/indoor"><strong>Indoor maps</strong><span>IMDF venues, a floor at a time.</span></a>
  <a href="/features/look-around"><strong>Look Around</strong><span>Street-level imagery to walk through.</span></a>
  <a href="/features/self-hosting"><strong>Self-hosted tiles</strong><span>PMTiles, Bun or Cloudflare Workers.</span></a>
  <a href="/features/localization"><strong>Localization</strong><span>Every control in the reader's language.</span></a>
  <a href="/features/territory"><strong>Territory games</strong><span>Claim the ground you run around.</span></a>
  <a href="/features/"><strong>All features →</strong><span>The full tour.</span></a>
</div>

<div class="home-split">
  <div class="home-split-copy">
    <p class="home-eyebrow">Five lines to a map</p>
    <h2>Familiar on day one</h2>
    <p>If you have used Leaflet, you already know the API: <code>Map</code>, <code>Marker</code>, <code>Popup</code>, <code>addTo</code>. Under it is a WebGL renderer that speaks the Mapbox GL style spec.</p>
    <p>Install it, point it at a basemap, and you are done. No account, no token, no build plugin.</p>
    <div class="home-frameworks">
      <a href="/guide/react">React</a><a href="/guide/vue">Vue</a><a href="/guide/svelte">Svelte</a><a href="/guide/solid">Solid</a><a href="/guide/nuxt">Nuxt</a><a href="/guide/react-native">React Native</a><a href="/guide/stx">stx</a>
    </div>
  </div>
  <div class="home-split-code">

```ts
import { Map, Marker, styles } from 'ts-maps'

const tiles = 'https://tiles.openfreemap.org/planet'

const map = new Map('map', {
  center: [40.758, -73.9855],
  zoom: 15,
  pitch: 55,
  style: styles.dark({ url: tiles }),
})

new Marker([40.758, -73.9855])
  .addTo(map)
  .bindPopup('Times Square')
```

  </div>
</div>

<div class="home-cta">
  <h2>Put a beautiful map in your app today</h2>
  <p>Free, open source and dependency-free.</p>
  <div class="home-cta-actions">
    <a class="home-btn home-btn-brand" href="/intro">Get started</a>
    <a class="home-btn" href="/examples/">Browse examples</a>
    <a class="home-btn" href="/demos/">Open the playground</a>
  </div>
</div>
