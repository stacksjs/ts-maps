# Changelog

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.7.3...v0.8.0)

## ✨ Features

- **svg-map,stx**: add zero-tile SSR SVG world map renderer and SvgWorldMap STX component ([7d53742](https://github.com/stacksjs/ts-maps/commit/7d53742)) _(by [Chris](https://github.com/chrisbbreuer))_
- add config-driven HQ map integrations (#6304) ([d3c19b0](https://github.com/stacksjs/ts-maps/commit/d3c19b0)) _(by [Glenn Michael Torregosa](https://github.com/glennmichael123))_ ([#6304](https://github.com/stacksjs/ts-maps/issues/6304))

## 🐛 Bug Fixes

- **geometry**: keep NaN-safe Point construction in Bounds, Polyline, and Polygon ([ce83622](https://github.com/stacksjs/ts-maps/commit/ce83622)) _(by [Chris](https://github.com/chrisbbreuer))_

## ⚡ Performance Improvements

- **vector,extrusion,sdf**: speed up hit-testing, segment clipping, Bounds, prism patching, and SDF blits ([df0ba6d](https://github.com/stacksjs/ts-maps/commit/df0ba6d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **expressions**: optimize legacy filter conversion, type assertions, and color coercion ([64d370e](https://github.com/stacksjs/ts-maps/commit/64d370e)) _(by [Chris](https://github.com/chrisbbreuer))_
- **glyphs,tiles,mvt**: speed up glyph PBF decoding, tile URL templating, and flat MVT decoding ([b762402](https://github.com/stacksjs/ts-maps/commit/b762402)) _(by [Chris](https://github.com/chrisbbreuer))_
- **bench**: add runtime benchmark suite and 7 CI latency budgets ([a552452](https://github.com/stacksjs/ts-maps/commit/a552452)) _(by [Chris](https://github.com/chrisbbreuer))_
- **style,themes**: reduce allocations in style validation, string/format ops, and Snazzy theme import ([51c19e4](https://github.com/stacksjs/ts-maps/commit/51c19e4)) _(by [Chris](https://github.com/chrisbbreuer))_
- **offline**: accelerate tile extraction, place deduplication, glyph scanning, and URL planning ([a4b0162](https://github.com/stacksjs/ts-maps/commit/a4b0162)) _(by [Chris](https://github.com/chrisbbreuer))_
- **earcut,mvt,canvas**: add tri/quad earcut fast path and optimize MVT GeoJSON, Canvas bounds, and text sections ([1e022bb](https://github.com/stacksjs/ts-maps/commit/1e022bb)) _(by [Chris](https://github.com/chrisbbreuer))_
- **bench**: add pipeline benchmark suite and 11 CI perf budgets ([22fb94d](https://github.com/stacksjs/ts-maps/commit/22fb94d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols,geo,expressions**: accelerate grapheme/SDF shaping, geodesic math, sweep-line validation, and math ops ([aed47d8](https://github.com/stacksjs/ts-maps/commit/aed47d8)) _(by [Chris](https://github.com/chrisbbreuer))_
- **router,nav**: accelerate offline road graph, A* search, and GPS route snapping ([894cacc](https://github.com/stacksjs/ts-maps/commit/894cacc)) _(by [Chris](https://github.com/chrisbbreuer))_
- **terrain,roofs,heatmap**: accelerate hillshade shading, pitched 3D roofs, and heatmap rendering ([c75f007](https://github.com/stacksjs/ts-maps/commit/c75f007)) _(by [Chris](https://github.com/chrisbbreuer))_
- **bench**: add compute hot-path benchmark suite and 12 CI perf budgets ([aa5b09b](https://github.com/stacksjs/ts-maps/commit/aa5b09b)) _(by [Chris](https://github.com/chrisbbreuer))_
- **geojson,symbols,expressions**: accelerate GeoJSON clipping, clustering, label placement, and expression filters ([9de768a](https://github.com/stacksjs/ts-maps/commit/9de768a)) _(by [Chris](https://github.com/chrisbbreuer))_
- **pmtiles,geo**: accelerate PMTiles decoding, Hilbert tile IDs, and boolean polygon clipping ([9d6db58](https://github.com/stacksjs/ts-maps/commit/9d6db58)) _(by [Chris](https://github.com/chrisbbreuer))_
- **terrain,sdf,webgl**: accelerate SDF rasterization, DEM decoding, terrain meshing, and WebGL draws ([240570b](https://github.com/stacksjs/ts-maps/commit/240570b)) _(by [Chris](https://github.com/chrisbbreuer))_
- **bench**: add rendering hot-path benchmark suite and CI perf budgets ([2466e44](https://github.com/stacksjs/ts-maps/commit/2466e44)) _(by [Chris](https://github.com/chrisbbreuer))_
- **search**: speed up text folding and add benchmark suites with CI budgets ([e92046b](https://github.com/stacksjs/ts-maps/commit/e92046b)) _(by [Chris](https://github.com/chrisbbreuer))_
- **core**: optimize polylabel, collision, spatial indexes, and expressions ([0bd9243](https://github.com/stacksjs/ts-maps/commit/0bd9243)) _(by [Chris](https://github.com/chrisbbreuer))_
- **mvt**: inline varint decoding, direct tag decode, and lazy DataView ([adabace](https://github.com/stacksjs/ts-maps/commit/adabace)) _(by [Chris](https://github.com/chrisbbreuer))_
- **webgl**: speed up 3D building meshing, paint evaluation, and occlusion picking ([d9af268](https://github.com/stacksjs/ts-maps/commit/d9af268)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_
- _[Glenn Michael Torregosa](https://github.com/glennmichael123)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.7.2...v0.7.3)

## 🐛 Bug Fixes

- **zoom,3d**: inject structural core CSS fallback, retain world-anchor backdrop, and pre-warm tilted destination tiles/meshes during flyTo ([4b53b60](https://github.com/stacksjs/ts-maps/commit/4b53b60)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.7.1...v0.7.2)

## 🐛 Bug Fixes

- **attribution**: leave out the prefix when a source already credits the same name ([2b79687](https://github.com/stacksjs/ts-maps/commit/2b79687)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.7.0...v0.7.1)

## 🐛 Bug Fixes

- **3d**: keep tile heightScale exact during per-tile opacity dissolve so rooftop markers stay flush ([38a4919](https://github.com/stacksjs/ts-maps/commit/38a4919)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.6.0...v0.7.0)

## ✨ Features

- **styles**: improve water/shoreline contrast and add 20 curated + Snazzy Maps themes with defineTheme and JSON importer ([cf81552](https://github.com/stacksjs/ts-maps/commit/cf81552)) _(by [Chris](https://github.com/chrisbbreuer))_
- **zoom**: improve zoom-out tile retention, tilted updates, level z-order, and globe pitch taper ([94c8914](https://github.com/stacksjs/ts-maps/commit/94c8914)) _(by [Chris](https://github.com/chrisbbreuer))_
- **3d,symbols**: smooth 3D zoom rise/fade, GPU quadrant clip, tile-zoom draw, and label continuity ([99dd3f5](https://github.com/stacksjs/ts-maps/commit/99dd3f5)) _(by [Chris](https://github.com/chrisbbreuer))_
- **styles**: balance road casings, street zoom ramps, and 2D building footprints ([20c5a16](https://github.com/stacksjs/ts-maps/commit/20c5a16)) _(by [Chris](https://github.com/chrisbbreuer))_

## 📝 Documentation

- default CDN examples to latest ts-maps release ([4738e21](https://github.com/stacksjs/ts-maps/commit/4738e21)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.23...v0.6.0)

## ✨ Features

- **showcase**: add zero-dependency JS/TS syntax highlighting and copy button for code snippets ([571ccb1](https://github.com/stacksjs/ts-maps/commit/571ccb1)) _(by [Chris](https://github.com/chrisbbreuer))_
- **ux,css**: polish popup/layers/zoom-box chrome, add showcase 'R' reset, and pause hidden tabs ([86761f4](https://github.com/stacksjs/ts-maps/commit/86761f4)) _(by [Chris](https://github.com/chrisbbreuer))_
- **controls**: toggle Layers on click/Space, dedupe Fullscreen events, add Geocoder '/' shortcut, and refocus map ([c94aace](https://github.com/stacksjs/ts-maps/commit/c94aace)) _(by [Chris](https://github.com/chrisbbreuer))_
- **overlays,perf**: improve Marker/Popup a11y, reduced-motion autoPan, and memoize overlay DOM writes ([90492a5](https://github.com/stacksjs/ts-maps/commit/90492a5)) _(by [Chris](https://github.com/chrisbbreuer))_
- **gestures**: 4-corner rotated boxZoom, boxzoomcancel, no-op dblclick guard, and Escape rotate cancel ([dac1eaf](https://github.com/stacksjs/ts-maps/commit/dac1eaf)) _(by [Chris](https://github.com/chrisbbreuer))_
- **ux**: prune empty tile containers on settle and add showcase shortcut hints + theme persistence ([f947b6c](https://github.com/stacksjs/ts-maps/commit/f947b6c)) _(by [Chris](https://github.com/chrisbbreuer))_
- **controls,css**: add Search "/" shortcut, MapType arrow nav, attribution dedupe, and smooth CSS polish ([ffaf076](https://github.com/stacksjs/ts-maps/commit/ffaf076)) _(by [Chris](https://github.com/chrisbbreuer))_
- **ux,gestures**: instant cooperative hint dismiss, Alt+Arrow keyboard rotate/pitch, and compass 3D tilt toggle ([73be0f2](https://github.com/stacksjs/ts-maps/commit/73be0f2)) _(by [Chris](https://github.com/chrisbbreuer))_
- **styles**: add waterways, park landuse, rail/path layers, and motorway road hierarchy ([dc8d505](https://github.com/stacksjs/ts-maps/commit/dc8d505)) _(by [Chris](https://github.com/chrisbbreuer))_
- **styles**: differentiate snow/glaciers, alpine rock, sand, and pine forest landcover in built-in palettes ([32ee613](https://github.com/stacksjs/ts-maps/commit/32ee613)) _(by [Chris](https://github.com/chrisbbreuer))_
- **ux**: add SearchControl outside-click collapse + capped flights and showcase keyboard shortcuts ([759df3d](https://github.com/stacksjs/ts-maps/commit/759df3d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **3d,gestures**: richer 3D building lighting + single-pass fast path, and instant drag-release inertia ([becca37](https://github.com/stacksjs/ts-maps/commit/becca37)) _(by [Chris](https://github.com/chrisbbreuer))_
- **attribution**: default attribution branding to MapsHQ and clean up showcase basemap credits ([95bbd35](https://github.com/stacksjs/ts-maps/commit/95bbd35)) _(by [Chris](https://github.com/chrisbbreuer))_
- **terrain**: add 3D alpine relief lighting, aerial perspective haze, Horn hillshade, and eliminate depth readPixels stalls ([9e3d74a](https://github.com/stacksjs/ts-maps/commit/9e3d74a)) _(by [Chris](https://github.com/chrisbbreuer))_
- **motion**: cross-fade theme and style switches, and settle drag inertia ([336206c](https://github.com/stacksjs/ts-maps/commit/336206c)) _(by [Chris](https://github.com/chrisbbreuer))_
- **camera**: add parabolic flyTo pitch relaxation, descent tile prewarming, and frame-locked globe handoff ([c388db8](https://github.com/stacksjs/ts-maps/commit/c388db8)) _(by [Chris](https://github.com/chrisbbreuer))_
- **ux**: add GeocoderControl padded flights + outside-click close and IndoorMap keyboard nav + live zoom reveal ([b0156e2](https://github.com/stacksjs/ts-maps/commit/b0156e2)) _(by [Chris](https://github.com/chrisbbreuer))_
- **wheel-zoom**: instant direction reversal without momentum lag in ScrollWheelZoomHandler ([3a49a2c](https://github.com/stacksjs/ts-maps/commit/3a49a2c)) _(by [Chris](https://github.com/chrisbbreuer))_
- **camera**: add persistent setPadding/getPadding, Mapbox camera helpers, and map ARIA roles ([251cfe4](https://github.com/stacksjs/ts-maps/commit/251cfe4)) _(by [Chris](https://github.com/chrisbbreuer))_
- **overlays**: smooth tooltip fades, Space-key popup activation, focus return, and card transitions ([654e3d2](https://github.com/stacksjs/ts-maps/commit/654e3d2)) _(by [Chris](https://github.com/chrisbbreuer))_
- **controls**: add hold-to-zoom, smooth locate flights, outside-click/Escape dismissal, and ARIA polish ([a9dba17](https://github.com/stacksjs/ts-maps/commit/a9dba17)) _(by [Chris](https://github.com/chrisbbreuer))_
- **gestures**: add magnetic north-snap and bearing inertia to DragRotateHandler ([ff13ee2](https://github.com/stacksjs/ts-maps/commit/ff13ee2)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: asymmetric eased label fades and reduced-motion instant swap in LabelPlacer ([3e5396a](https://github.com/stacksjs/ts-maps/commit/3e5396a)) _(by [Chris](https://github.com/chrisbbreuer))_
- **camera**: animate fitBounds smoothly, support padding in easeTo/flyTo, and prewarm target zoom tiles ([dde9155](https://github.com/stacksjs/ts-maps/commit/dde9155)) _(by [Chris](https://github.com/chrisbbreuer))_
- **ux**: polish keyboard zoom/pan, box zoom, live control limits, and unified compass reset ([c9a504f](https://github.com/stacksjs/ts-maps/commit/c9a504f)) _(by [Chris](https://github.com/chrisbbreuer))_
- **gestures**: add pinch momentum, rubber-band zoom limits, double-tap-drag zoom, and gesture polish ([ab71513](https://github.com/stacksjs/ts-maps/commit/ab71513)) _(by [Chris](https://github.com/chrisbbreuer))_
- **wheel-zoom**: add trackpad smoothing, dynamic re-anchoring, center mode, and clean cancellation ([e1ec2dd](https://github.com/stacksjs/ts-maps/commit/e1ec2dd)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🐛 Bug Fixes

- **ci**: verify packages/stx/dist/index.d.ts matching emitDeclarationOnly build ([f1b98a5](https://github.com/stacksjs/ts-maps/commit/f1b98a5)) _(by [Chris](https://github.com/chrisbbreuer))_
- **camera,tiles**: normalize upright pane transform string and preserve worker fallback ([b62e298](https://github.com/stacksjs/ts-maps/commit/b62e298)) _(by [Chris](https://github.com/chrisbbreuer))_
- **tiles**: skip decoding aborted tiles and avoid main-thread fallback on worker pool shutdown ([6470e71](https://github.com/stacksjs/ts-maps/commit/6470e71)) _(by [Chris](https://github.com/chrisbbreuer))_
- **perf**: prevent 31M-iteration _coveringTiles CPU/RAM explosion during flyTo prewarm and release crossfade canvases ([bf7f1bd](https://github.com/stacksjs/ts-maps/commit/bf7f1bd)) _(by [Chris](https://github.com/chrisbbreuer))_
- **ux**: decode safe attribution entities, prevent map overflow focus scroll, and polish showcase tour ([1bc1b7d](https://github.com/stacksjs/ts-maps/commit/1bc1b7d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **tiles**: prevent opacity-0 freeze, clean up aborted tiles, and throttle flyTo tile storms ([17ac88e](https://github.com/stacksjs/ts-maps/commit/17ac88e)) _(by [Chris](https://github.com/chrisbbreuer))_
- **services**: harden MapsHQ, Valhalla, OSRM, Google, Chain, RouteBuilder, and session token handling ([3a4c44d](https://github.com/stacksjs/ts-maps/commit/3a4c44d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **core-map**: preserve class-field invariants and harden events, MVT, WebGL, expressions, symbols, and storage ([bbc182c](https://github.com/stacksjs/ts-maps/commit/bbc182c)) _(by [Chris](https://github.com/chrisbbreuer))_
- **security**: sanitize AttributionControl HTML, harden RN WebView bridge, and lock down tile/gazetteer servers ([e9a4aad](https://github.com/stacksjs/ts-maps/commit/e9a4aad)) _(by [Chris](https://github.com/chrisbbreuer))_

## ⚡ Performance Improvements

- **layers,controls**: async tile decoding, blob URL cleanup, pause removed videos, center scale, round routes ([bdafab3](https://github.com/stacksjs/ts-maps/commit/bdafab3)) _(by [Chris](https://github.com/chrisbbreuer))_
- **render**: cap Canvas DPR, memoize SVG/dash writes, and skip offscreen Heatmap readback ([0185d33](https://github.com/stacksjs/ts-maps/commit/0185d33)) _(by [Chris](https://github.com/chrisbbreuer))_
- **dom,render**: skip redundant transform writes, zero-opacity tile layers, and hoist translucent line paint ([c173af9](https://github.com/stacksjs/ts-maps/commit/c173af9)) _(by [Chris](https://github.com/chrisbbreuer))_
- **camera**: memoize pane transform writes, hoist upright pane set, and smooth tilted pan tail ([43b5006](https://github.com/stacksjs/ts-maps/commit/43b5006)) _(by [Chris](https://github.com/chrisbbreuer))_
- **render**: hoist Canvas2D fill paint state per layer and clamp CollisionIndex.hits bounds ([322e737](https://github.com/stacksjs/ts-maps/commit/322e737)) _(by [Chris](https://github.com/chrisbbreuer))_
- **render**: cap label sprite cache at 500, reuse symbol filters, and memoize atmosphere DOM updates ([dbcac20](https://github.com/stacksjs/ts-maps/commit/dbcac20)) _(by [Chris](https://github.com/chrisbbreuer))_
- **globe,terrain**: coalesce globe renders per frame, cap 2048px atlas + 90ms throttle, and budget terrain patch builds ([620390f](https://github.com/stacksjs/ts-maps/commit/620390f)) _(by [Chris](https://github.com/chrisbbreuer))_
- **core**: cut tile GPU RAM 50% with keepBuffer 1, cap worker pool & tilted LOD, and stop idle showcase rAF ([70929e0](https://github.com/stacksjs/ts-maps/commit/70929e0)) _(by [Chris](https://github.com/chrisbbreuer))_
- **overlays**: use GPU transform scaling during zoom in ImageOverlay and avoid HTML parsing in ScaleControl ([cdb59a5](https://github.com/stacksjs/ts-maps/commit/cdb59a5)) _(by [Chris](https://github.com/chrisbbreuer))_
- **vector-overlay**: remove fractional zoom jitter, prevent zoom-out edge clipping, and track rotate/pitch in BlanketOverlay ([fc488d7](https://github.com/stacksjs/ts-maps/commit/fc488d7)) _(by [Chris](https://github.com/chrisbbreuer))_
- **tiles**: eliminate per-frame tile thrashing, ease tile fades, and remove marker jitter during zoom ([527b9d2](https://github.com/stacksjs/ts-maps/commit/527b9d2)) _(by [Chris](https://github.com/chrisbbreuer))_

## 📝 Documentation

- **readme**: document camera APIs, gestures, shortcuts, basemap hierarchy, 3D terrain lighting, and live routes ([fb1ffde](https://github.com/stacksjs/ts-maps/commit/fb1ffde)) _(by [Chris](https://github.com/chrisbbreuer))_

## 💄 Styles

- **ux**: polish popup entrance transitions, zoom box, tactile controls, and reduced-motion styles ([89ccc27](https://github.com/stacksjs/ts-maps/commit/89ccc27)) _(by [Chris](https://github.com/chrisbbreuer))_

## ✅ Tests

- **wheel-zoom**: allow the whole-zoom pixel rounding in the re-anchor test ([9d3f784](https://github.com/stacksjs/ts-maps/commit/9d3f784)) _(by [Chris](https://github.com/chrisbbreuer))_
- **bindings**: wait for a followed zoom to land in the Solid and Svelte parity tests ([6cfccab](https://github.com/stacksjs/ts-maps/commit/6cfccab)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🔧 Chores

- **bindings,ci**: harden framework wrappers, include stx in build/publish, and enforce class-field check in CI ([d82d44d](https://github.com/stacksjs/ts-maps/commit/d82d44d)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.22...v0.5.23)

## ✨ Features

- **zoom**: add seamless zoom retargeting, zoom-compensated easeTo, adaptive duration, and reduced-motion ([cea3746](https://github.com/stacksjs/ts-maps/commit/cea3746)) _(by [Chris](https://github.com/chrisbbreuer))_
- **animation**: add smooth easing curves, rAF timestamps in PosAnimation, and re-entrancy guards ([d775040](https://github.com/stacksjs/ts-maps/commit/d775040)) _(by [Chris](https://github.com/chrisbbreuer))_
- **docs**: live showcase map on the homepage, Features mega menu and feature pages ([3954fce](https://github.com/stacksjs/ts-maps/commit/3954fce)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🐛 Bug Fixes

- **atmosphere**: hang sky and fog from the horizon, not a share of the view ([1366e2a](https://github.com/stacksjs/ts-maps/commit/1366e2a)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.21...v0.5.22)

## ✨ Features

- **navigation**: send one session token per trip, so a hosted router bills a trip once ([07a2b94](https://github.com/stacksjs/ts-maps/commit/07a2b94)) _(by [Chris](https://github.com/chrisbbreuer))_
- **services**: MapsHQ directions, matrix, isochrone and elevation providers ([c5bf0d3](https://github.com/stacksjs/ts-maps/commit/c5bf0d3)) _(by [Chris](https://github.com/chrisbbreuer))_ ([#6298](https://github.com/stacksjs/ts-maps/issues/6298))

## 🐛 Bug Fixes

- **build**: build each entry point on its own so bundlers can tree-shake them ([d8a71b1](https://github.com/stacksjs/ts-maps/commit/d8a71b1)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.20...v0.5.21)

## ✨ Features

- **mvt**: export the vector tile decoder as ts-maps/mvt ([d7b0cd6](https://github.com/stacksjs/ts-maps/commit/d7b0cd6)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🐛 Bug Fixes

- map ts-maps/mvt to its source in the tsconfig paths ([45a1ed8](https://github.com/stacksjs/ts-maps/commit/45a1ed8)) _(by [Chris](https://github.com/chrisbbreuer))_
- repair main's typecheck and lint, and the teardown and index bugs behind them ([6798c2a](https://github.com/stacksjs/ts-maps/commit/6798c2a)) _(by [Chris](https://github.com/chrisbbreuer))_
- **memory**: plug Blob URL, canvas, WebGL VBO, and glyph cache leaks on teardown ([7b44cae](https://github.com/stacksjs/ts-maps/commit/7b44cae)) _(by [Chris](https://github.com/chrisbbreuer))_
- **storage**: bound default TileCache and enforce O(1) LRU eviction on put ([c942c12](https://github.com/stacksjs/ts-maps/commit/c942c12)) _(by [Chris](https://github.com/chrisbbreuer))_

## ⚡ Performance Improvements

- **gazetteer,frameworks**: ASCII fast-path gazetteer text normalization and eliminate React/Vue wrapper render churn ([7b1b534](https://github.com/stacksjs/ts-maps/commit/7b1b534)) _(by [Chris](https://github.com/chrisbbreuer))_
- **layers,3d**: reuse HeatmapLayer canvases, byte-budget TerrainSource, abort DEM fetches, and cut tree/roof/panorama RAM ([9eb62af](https://github.com/stacksjs/ts-maps/commit/9eb62af)) _(by [Chris](https://github.com/chrisbbreuer))_
- **expressions,geo**: O(1) match/in tables, RTree GeoJSONTileSource, and zero-alloc projection/GridLayer/Canvas/SVG/KDBush ([948d7ce](https://github.com/stacksjs/ts-maps/commit/948d7ce)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: O(V+G) line placement, binary max-heap polylabel, cached SDF fields, and parallel loadSprite ([68cd256](https://github.com/stacksjs/ts-maps/commit/68cd256)) _(by [Chris](https://github.com/chrisbbreuer))_
- **mvt**: lazy tile R-tree, direct FlatTileFeature property lookup, Pbf ASCII fast path, and canvas-free isFontAvailable ([e95bf3d](https://github.com/stacksjs/ts-maps/commit/e95bf3d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **vue**: ref-guard styleKey and subscribe only to listened map events ([82a72e5](https://github.com/stacksjs/ts-maps/commit/82a72e5)) _(by [Chris](https://github.com/chrisbbreuer))_
- **worker**: push ETag preconditions to R2 via onlyIf in objectResponse ([ce6947e](https://github.com/stacksjs/ts-maps/commit/ce6947e)) _(by [Chris](https://github.com/chrisbbreuer))_
- **3d**: cache MAX_TEXTURE_SIZE, reuse depth/patch buffers, hoist GlobeView basis, and zero-alloc buildingMatrix ([28d6893](https://github.com/stacksjs/ts-maps/commit/28d6893)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: eliminate per-frame GC churn, 3x SDF buffer waste, and uncapped atlas growth ([a8cbcb8](https://github.com/stacksjs/ts-maps/commit/a8cbcb8)) _(by [Chris](https://github.com/chrisbbreuer))_
- **vector-layer**: hoist non-feature expressions, cache gradients, batch constant lines, and pre-parse interpolate stops ([802c1bc](https://github.com/stacksjs/ts-maps/commit/802c1bc)) _(by [Chris](https://github.com/chrisbbreuer))_
- **mvt**: use growable typed arrays and cached DataView in decodeMvtFlat ([825497c](https://github.com/stacksjs/ts-maps/commit/825497c)) _(by [Chris](https://github.com/chrisbbreuer))_
- **core-map**: cache color parses, eliminate hot-loop allocations, and memoize React MapContext ([ad3eb93](https://github.com/stacksjs/ts-maps/commit/ad3eb93)) _(by [Chris](https://github.com/chrisbbreuer))_
- **webgl**: reuse persistent scratch VBOs/IBO, cache active program, and pre-allocate tessellateLine ([1c44bcf](https://github.com/stacksjs/ts-maps/commit/1c44bcf)) _(by [Chris](https://github.com/chrisbbreuer))_
- **workers**: use fast transferable extractors, support input transfer, and speed up MVT decode ([4341212](https://github.com/stacksjs/ts-maps/commit/4341212)) _(by [Chris](https://github.com/chrisbbreuer))_
- **gazetteer**: rank rowids by population, stream GeoNames build, and add grid reverse index ([91658ac](https://github.com/stacksjs/ts-maps/commit/91658ac)) _(by [Chris](https://github.com/chrisbbreuer))_
- **server**: skip tile I/O on 304/HEAD, coalesce reads, memoize TileJSON, and cap zlib output ([d1ec02c](https://github.com/stacksjs/ts-maps/commit/d1ec02c)) _(by [Chris](https://github.com/chrisbbreuer))_
- **worker**: cap archive directory memory, avoid tile clone copies, and stop caching store 404s ([2b79929](https://github.com/stacksjs/ts-maps/commit/2b79929)) _(by [Chris](https://github.com/chrisbbreuer))_
- **pmtiles**: store directories in compact typed arrays and add locateTile ([0e47130](https://github.com/stacksjs/ts-maps/commit/0e47130)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.19...v0.5.20)

## 🐛 Bug Fixes

- **styles**: give the styles.css export types ([956e28c](https://github.com/stacksjs/ts-maps/commit/956e28c)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.18...v0.5.19)

## ✨ Features

- **mapshq**: narrow suggest and search by result type ([cc9e011](https://github.com/stacksjs/ts-maps/commit/cc9e011)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.17...v0.5.18)

## ✨ Features

- **map**: deduplicate setStyle repaints, replace CJS require with ESM, add bindTheme and StyleSpec support ([ffda2fd](https://github.com/stacksjs/ts-maps/commit/ffda2fd)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🐛 Bug Fixes

- **services**: harden Nominatim, Photon, GeocoderChain, and offline-sw fetch handling ([8d830ba](https://github.com/stacksjs/ts-maps/commit/8d830ba)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: disconnect Popup ResizeObserver on remove and support grapheme/RTL ordering in GlyphAtlas ([a009ca8](https://github.com/stacksjs/ts-maps/commit/a009ca8)) _(by [Chris](https://github.com/chrisbbreuer))_
- **webgl**: release WebGL contexts on destroy, handle context loss, and detect live DPR in SymbolOverlay ([d69c759](https://github.com/stacksjs/ts-maps/commit/d69c759)) _(by [Chris](https://github.com/chrisbbreuer))_
- **workers**: handle WorkerPool onerror fallback, add ref-counting, and bounds-check decodeMvtFlat ([56f4238](https://github.com/stacksjs/ts-maps/commit/56f4238)) _(by [Chris](https://github.com/chrisbbreuer))_
- **gestures**: fix PinchZoomHandler listener leaks, div-by-zero, and outside-container release ([dccae3d](https://github.com/stacksjs/ts-maps/commit/dccae3d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **mapshq**: drop the batch webhookUrl option MapsHQ refuses ([1ac9067](https://github.com/stacksjs/ts-maps/commit/1ac9067)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.16...v0.5.17)

## 🐛 Bug Fixes

- **mvt**: decode 64-bit uint64/int64 varints above MAX_SAFE_INTEGER without aborting tile rendering ([1e4f5e7](https://github.com/stacksjs/ts-maps/commit/1e4f5e7)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.15...v0.5.16)

## 🔧 Chores

- **release**: ensure release scripts bump all workspace packages ([a3e77e6](https://github.com/stacksjs/ts-maps/commit/a3e77e6)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.14...v0.5.15)

## ✨ Features

- add delivery basemap style, pin/callout icons, recenter control, and line layout cap/join rendering ([25c1c29](https://github.com/stacksjs/ts-maps/commit/25c1c29)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.13...v0.5.14)

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.12...v0.5.13)

## ✨ Features

- **services**: batch geocoding client for MapsHQ ([e38d199](https://github.com/stacksjs/ts-maps/commit/e38d199)) _(by [Chris](https://github.com/chrisbbreuer))_ ([#6300](https://github.com/stacksjs/ts-maps/issues/6300))

## 🐛 Bug Fixes

- **build**: publish declarations a strict standalone consumer accepts ([fe0f59d](https://github.com/stacksjs/ts-maps/commit/fe0f59d)) _(by [Chris](https://github.com/chrisbbreuer))_ ([#6280](https://github.com/stacksjs/ts-maps/issues/6280))

## 📝 Documentation

- using MapsHQ, and migrating from Mapbox Search Box ([b1ba867](https://github.com/stacksjs/ts-maps/commit/b1ba867)) _(by [Chris](https://github.com/chrisbbreuer))_ ([#6299](https://github.com/stacksjs/ts-maps/issues/6299))

## 💄 Styles

- settle the lint findings pickier 0.1.98 reports ([662036b](https://github.com/stacksjs/ts-maps/commit/662036b)) _(by [Chris](https://github.com/chrisbbreuer))_

## ✅ Tests

- resolve the core from the checkout under test in every binding ([1abca00](https://github.com/stacksjs/ts-maps/commit/1abca00)) _(by [Chris](https://github.com/chrisbbreuer))_ ([#6301](https://github.com/stacksjs/ts-maps/issues/6301))

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.11...v0.5.12)

## 🚀 Features

- **styles**: add a MapsHQ basemap preset ([1554e53](https://github.com/stacksjs/ts-maps/commit/1554e53)) _(by [Chris](https://github.com/chrisbbreuer))_
- **worker**: shared cache-key origin and per-host TileJSON fields ([f3640ea](https://github.com/stacksjs/ts-maps/commit/f3640ea)) _(by [Chris](https://github.com/chrisbbreuer))_
- **worker**: request hooks for authorization and usage accounting ([e27612d](https://github.com/stacksjs/ts-maps/commit/e27612d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **react-native**: named geocoder providers across the WebView bridge ([319d85c](https://github.com/stacksjs/ts-maps/commit/319d85c)) _(by [Chris](https://github.com/chrisbbreuer))_
- **bindings**: AddressAutocomplete in every framework binding, in parity ([8689866](https://github.com/stacksjs/ts-maps/commit/8689866)) _(by [Chris](https://github.com/chrisbbreuer))_
- **autocomplete**: standalone AddressAutocomplete with no map required ([85a8a76](https://github.com/stacksjs/ts-maps/commit/85a8a76)) _(by [Chris](https://github.com/chrisbbreuer))_
- **map**: add a transformRequest hook for tiles, glyphs, sprites and TileJSON ([4852362](https://github.com/stacksjs/ts-maps/commit/4852362)) _(by [Chris](https://github.com/chrisbbreuer))_
- **services**: MapsHQAddressVerifier; pass provider confidence through the verifier ([afeffb4](https://github.com/stacksjs/ts-maps/commit/afeffb4)) _(by [Chris](https://github.com/chrisbbreuer))_
- **services**: add a MapsHQGeocoder provider ([74975cb](https://github.com/stacksjs/ts-maps/commit/74975cb)) _(by [Chris](https://github.com/chrisbbreuer))_
- **testing**: export provider, server and address verifier conformance suites ([921bf77](https://github.com/stacksjs/ts-maps/commit/921bf77)) _(by [Chris](https://github.com/chrisbbreuer))_
- **services**: optional suggest/retrieve with session tokens on GeocoderProvider ([6e837de](https://github.com/stacksjs/ts-maps/commit/6e837de)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.5.12 ([e1a6997](https://github.com/stacksjs/ts-maps/commit/e1a6997)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.11...HEAD)

## 🚀 Features

- **styles**: add a MapsHQ basemap preset ([1554e53](https://github.com/stacksjs/ts-maps/commit/1554e53)) _(by [Chris](https://github.com/chrisbbreuer))_
- **worker**: shared cache-key origin and per-host TileJSON fields ([f3640ea](https://github.com/stacksjs/ts-maps/commit/f3640ea)) _(by [Chris](https://github.com/chrisbbreuer))_
- **worker**: request hooks for authorization and usage accounting ([e27612d](https://github.com/stacksjs/ts-maps/commit/e27612d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **react-native**: named geocoder providers across the WebView bridge ([319d85c](https://github.com/stacksjs/ts-maps/commit/319d85c)) _(by [Chris](https://github.com/chrisbbreuer))_
- **bindings**: AddressAutocomplete in every framework binding, in parity ([8689866](https://github.com/stacksjs/ts-maps/commit/8689866)) _(by [Chris](https://github.com/chrisbbreuer))_
- **autocomplete**: standalone AddressAutocomplete with no map required ([85a8a76](https://github.com/stacksjs/ts-maps/commit/85a8a76)) _(by [Chris](https://github.com/chrisbbreuer))_
- **map**: add a transformRequest hook for tiles, glyphs, sprites and TileJSON ([4852362](https://github.com/stacksjs/ts-maps/commit/4852362)) _(by [Chris](https://github.com/chrisbbreuer))_
- **services**: MapsHQAddressVerifier; pass provider confidence through the verifier ([afeffb4](https://github.com/stacksjs/ts-maps/commit/afeffb4)) _(by [Chris](https://github.com/chrisbbreuer))_
- **services**: add a MapsHQGeocoder provider ([74975cb](https://github.com/stacksjs/ts-maps/commit/74975cb)) _(by [Chris](https://github.com/chrisbbreuer))_
- **testing**: export provider, server and address verifier conformance suites ([921bf77](https://github.com/stacksjs/ts-maps/commit/921bf77)) _(by [Chris](https://github.com/chrisbbreuer))_
- **services**: optional suggest/retrieve with session tokens on GeocoderProvider ([6e837de](https://github.com/stacksjs/ts-maps/commit/6e837de)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.10...v0.5.11)

## ✨ Features

- **services**: add pluggable delivery address verifiers and private OSRM guards ([47d16fe](https://github.com/stacksjs/ts-maps/commit/47d16fe)) _(by [Chris](https://github.com/chrisbbreuer))_

## 📝 Documentation

- pictures of the extruded choropleth example and demo for the galleries ([3fd7d01](https://github.com/stacksjs/ts-maps/commit/3fd7d01)) _(by [Chris](https://github.com/chrisbbreuer))_

## 💚 Continuous Integration

- name the Pantry publish token PANTRY_TOKEN ([cb0c451](https://github.com/stacksjs/ts-maps/commit/cb0c451)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.9...v0.5.10)

## 🚀 Features

- **bindings**: pass dragRotate and pitchWithRotate through every binding ([dd6642d](https://github.com/stacksjs/ts-maps/commit/dd6642d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **map**: turn and tilt the map with a mouse ([e7bad72](https://github.com/stacksjs/ts-maps/commit/e7bad72)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🤖 Continuous Integration

- try the per-commit publish three times ([ec234e5](https://github.com/stacksjs/ts-maps/commit/ec234e5)) _(by [Chris](https://github.com/chrisbbreuer))_
- run the package build from its own directory ([b0d5780](https://github.com/stacksjs/ts-maps/commit/b0d5780)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.5.10 ([c87ef31](https://github.com/stacksjs/ts-maps/commit/c87ef31)) _(by [Chris](https://github.com/chrisbbreuer))_
- bring the lockfiles up to date with package.json ([d92bd0d](https://github.com/stacksjs/ts-maps/commit/d92bd0d)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.8...v0.5.9)

## 🚀 Features

- **bindings**: pass maxPitch and minPitch through every binding ([e81fd09](https://github.com/stacksjs/ts-maps/commit/e81fd09)) _(by [Chris](https://github.com/chrisbbreuer))_
- **3d**: stand your own GeoJSON up as prisms, and pick, label and hover them ([f9645f1](https://github.com/stacksjs/ts-maps/commit/f9645f1)) _(by [Chris](https://github.com/chrisbbreuer))_

## 📚 Documentation

- extruding your own data, with an example and a stress page ([8e77f3b](https://github.com/stacksjs/ts-maps/commit/8e77f3b)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🤖 Continuous Integration

- build the package before the per-commit publish ([ca68c89](https://github.com/stacksjs/ts-maps/commit/ca68c89)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.5.9 ([62d5503](https://github.com/stacksjs/ts-maps/commit/62d5503)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.7...v0.5.8)

## 🚀 Features

- **services**: Valhalla costing options and a shape-only directions type ([542b763](https://github.com/stacksjs/ts-maps/commit/542b763)) _(by [Chris](https://github.com/chrisbbreuer))_

## 📚 Documentation

- format live route usage guidance ([f97f196](https://github.com/stacksjs/ts-maps/commit/f97f196)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.5.8 ([b5eb989](https://github.com/stacksjs/ts-maps/commit/b5eb989)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.6...v0.5.7)

## 🚀 Features

- add live route layers with explicit gaps and position privacy ([13a3aef](https://github.com/stacksjs/ts-maps/commit/13a3aef)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.5.7 ([f622c17](https://github.com/stacksjs/ts-maps/commit/f622c17)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.5...v0.5.6)

## 🐛 Bug Fixes

- **stx**: forward map projection to the globe renderer ([f70c5b2](https://github.com/stacksjs/ts-maps/commit/f70c5b2)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.5.6 ([3fb4f0f](https://github.com/stacksjs/ts-maps/commit/3fb4f0f)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.4...v0.5.5)

## 🐛 Bug Fixes

- generate navigation links in native JavaScript runtimes ([947a1e3](https://github.com/stacksjs/ts-maps/commit/947a1e3)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.5.5 ([42f3cb5](https://github.com/stacksjs/ts-maps/commit/42f3cb5)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.3...v0.5.4)

## 🐛 Bug Fixes

- inherit attribution link colors from map controls ([1620ebe](https://github.com/stacksjs/ts-maps/commit/1620ebe)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.5.4 ([365dc38](https://github.com/stacksjs/ts-maps/commit/365dc38)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.2...v0.5.3)

## 🚀 Features

- support outlined labels in static map exports ([fe470e5](https://github.com/stacksjs/ts-maps/commit/fe470e5)) _(by [Chris Breuer](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.5.3 ([59af909](https://github.com/stacksjs/ts-maps/commit/59af909)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_
- _[Chris Breuer](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.1...v0.5.2)

## 🧹 Chores

- release v0.5.2 ([4f8ca88](https://github.com/stacksjs/ts-maps/commit/4f8ca88)) _(by [Chris Breuer](https://github.com/chrisbbreuer))_
- keep generated local artifacts out of source releases ([47e0247](https://github.com/stacksjs/ts-maps/commit/47e0247)) _(by [Chris Breuer](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris Breuer](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.5.0...v0.5.1)

## 🐛 Bug Fixes

- refresh expired TileJSON archives and resolve relative tiles ([08aa79b](https://github.com/stacksjs/ts-maps/commit/08aa79b)) _(by [Chris Breuer](https://github.com/chrisbbreuer))_

## 🤖 Continuous Integration

- **release**: the GitHub release comes from pantry's action ([083817c](https://github.com/stacksjs/ts-maps/commit/083817c)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.5.1 ([42b6c0d](https://github.com/stacksjs/ts-maps/commit/42b6c0d)) _(by [Chris Breuer](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_
- _[Chris Breuer](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.4.0...v0.5.0)

## 🚀 Features

- **terrain**: the ground stands up in 3D ([1f53e68](https://github.com/stacksjs/ts-maps/commit/1f53e68)) _(by [Chris](https://github.com/chrisbbreuer))_
- **svelte, solid**: the same map, props and events as React and Vue ([2c99946](https://github.com/stacksjs/ts-maps/commit/2c99946)) _(by [Chris](https://github.com/chrisbbreuer))_
- **expressions**: type assertions, and an error for an unknown operator ([ea1586f](https://github.com/stacksjs/ts-maps/commit/ea1586f)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🐛 Bug Fixes

- `version` reads the package's own version ([143ae69](https://github.com/stacksjs/ts-maps/commit/143ae69)) _(by [Chris](https://github.com/chrisbbreuer))_
- **build**: declarations the package builds can read ([eece79d](https://github.com/stacksjs/ts-maps/commit/eece79d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **editor**: examples that import a subpath run in the editor too ([cf09cfd](https://github.com/stacksjs/ts-maps/commit/cf09cfd)) _(by [Chris](https://github.com/chrisbbreuer))_
- **react, vue**: follow the style prop, and stop re-binding events every render ([dfa568f](https://github.com/stacksjs/ts-maps/commit/dfa568f)) _(by [Chris](https://github.com/chrisbbreuer))_
- **style**: TileJSON in addSource, and raster layers that follow their style ([f4ec693](https://github.com/stacksjs/ts-maps/commit/f4ec693)) _(by [Chris](https://github.com/chrisbbreuer))_
- **map**: bounds, queries and feature state as Mapbox code expects them ([9a591f7](https://github.com/stacksjs/ts-maps/commit/9a591f7)) _(by [Chris](https://github.com/chrisbbreuer))_
- **geocoder**: search Photon as you type, and Nominatim only on Enter ([1104bee](https://github.com/stacksjs/ts-maps/commit/1104bee)) _(by [Chris](https://github.com/chrisbbreuer))_
- **examples**: the terrain example does what it says ([3786e81](https://github.com/stacksjs/ts-maps/commit/3786e81)) _(by [Chris](https://github.com/chrisbbreuer))_
- **hillshade**: paint changes reach the hillshade being drawn ([aee7b9a](https://github.com/stacksjs/ts-maps/commit/aee7b9a)) _(by [Chris](https://github.com/chrisbbreuer))_
- **bindings**: load and style.load reach React, Vue and React Native ([1039ef2](https://github.com/stacksjs/ts-maps/commit/1039ef2)) _(by [Chris](https://github.com/chrisbbreuer))_
- **style**: keep what a page adds while its style loads, and say when it's in ([8520b15](https://github.com/stacksjs/ts-maps/commit/8520b15)) _(by [Chris](https://github.com/chrisbbreuer))_

## ♻️ Code Refactoring

- **map**: the map is Map ([d260015](https://github.com/stacksjs/ts-maps/commit/d260015)) _(by [Chris](https://github.com/chrisbbreuer))_

## 📚 Documentation

- **terrain**: the Matterhorn in 3D, as setTerrain now draws it ([76eefa3](https://github.com/stacksjs/ts-maps/commit/76eefa3)) _(by [Chris](https://github.com/chrisbbreuer))_
- bounds, queries, feature state, TileJSON sources, raster layers and type assertions as they now work ([ffd5d8b](https://github.com/stacksjs/ts-maps/commit/ffd5d8b)) _(by [Chris](https://github.com/chrisbbreuer))_
- **readme**: the README and the npm page, accurate and runnable ([01e6572](https://github.com/stacksjs/ts-maps/commit/01e6572)) _(by [Chris](https://github.com/chrisbbreuer))_
- **api**: the reference and migration guides, checked line by line ([1b009cb](https://github.com/stacksjs/ts-maps/commit/1b009cb)) _(by [Chris](https://github.com/chrisbbreuer))_
- **concepts**: every concept checked against the code, and four new pages ([e033fa3](https://github.com/stacksjs/ts-maps/commit/e033fa3)) _(by [Chris](https://github.com/chrisbbreuer))_
- **guide**: every framework binding, as it is ([fadab5b](https://github.com/stacksjs/ts-maps/commit/fadab5b)) _(by [Chris](https://github.com/chrisbbreuer))_
- one way in — introduction, installation, getting started ([380952e](https://github.com/stacksjs/ts-maps/commit/380952e)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.5.0 ([031fa5b](https://github.com/stacksjs/ts-maps/commit/031fa5b)) _(by [Chris](https://github.com/chrisbbreuer))_
- **release**: publish through pantry, not a script of our own ([f5a8de8](https://github.com/stacksjs/ts-maps/commit/f5a8de8)) _(by [Chris](https://github.com/chrisbbreuer))_
- **release**: publish the framework bindings too ([65bf670](https://github.com/stacksjs/ts-maps/commit/65bf670)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.23...v0.4.0)

## 🚀 Features

- **examples**: edit and run any example ([8f97003](https://github.com/stacksjs/ts-maps/commit/8f97003)) _(by [Chris](https://github.com/chrisbbreuer))_
- **docs**: the examples page is a gallery of them ([0191181](https://github.com/stacksjs/ts-maps/commit/0191181)) _(by [Chris](https://github.com/chrisbbreuer))_
- **examples**: every example on a real basemap, and five new ones ([5565b36](https://github.com/stacksjs/ts-maps/commit/5565b36)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: label polygons where they have the most room ([9878ee3](https://github.com/stacksjs/ts-maps/commit/9878ee3)) _(by [Chris](https://github.com/chrisbbreuer))_
- **globe**: draw the globe as a sphere ([e2d04dc](https://github.com/stacksjs/ts-maps/commit/e2d04dc)) _(by [Chris](https://github.com/chrisbbreuer))_
- **style**: read sources named by a TileJSON url ([b7d955c](https://github.com/stacksjs/ts-maps/commit/b7d955c)) _(by [Chris](https://github.com/chrisbbreuer))_
- **docs**: every playground demo opens inside the docs ([8a003d3](https://github.com/stacksjs/ts-maps/commit/8a003d3)) _(by [Chris](https://github.com/chrisbbreuer))_
- **playground**: demos that look like Mapbox's, and a sidebar that lists them ([0495b5d](https://github.com/stacksjs/ts-maps/commit/0495b5d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **docs**: send /page.md links on to their page ([5376156](https://github.com/stacksjs/ts-maps/commit/5376156)) _(by [Chris](https://github.com/chrisbbreuer))_
- **docs**: every example runs on its page, and the links between pages work ([2f11e37](https://github.com/stacksjs/ts-maps/commit/2f11e37)) _(by [Chris](https://github.com/chrisbbreuer))_
- **docs**: ship the docs and playground to ts-maps.stacksjs.com on the Stacks box ([1eb1b8d](https://github.com/stacksjs/ts-maps/commit/1eb1b8d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **lookaround**: street-level pictures to turn in and walk through ([ba781ea](https://github.com/stacksjs/ts-maps/commit/ba781ea)) _(by [Chris](https://github.com/chrisbbreuer))_
- **i18n**: the built-in UI and turn-by-turn in the reader's language ([6d89eb9](https://github.com/stacksjs/ts-maps/commit/6d89eb9)) _(by [Chris](https://github.com/chrisbbreuer))_
- **react-native**: keep offline maps in the app's own files ([eb250ba](https://github.com/stacksjs/ts-maps/commit/eb250ba)) _(by [Chris](https://github.com/chrisbbreuer))_
- **3d**: landmarks, trees and pitched roofs, after Apple Maps ([41a56f4](https://github.com/stacksjs/ts-maps/commit/41a56f4)) _(by [Chris](https://github.com/chrisbbreuer))_
- **indoor**: IMDF venues, a level picker, and the gates and shops in search ([114b948](https://github.com/stacksjs/ts-maps/commit/114b948)) _(by [Chris](https://github.com/chrisbbreuer))_
- **a11y**: search, Offline Maps and turn-by-turn for screen readers and keyboards ([2210798](https://github.com/stacksjs/ts-maps/commit/2210798)) _(by [Chris](https://github.com/chrisbbreuer))_
- **directions**: transit, planned by OpenTripPlanner or Google, and a Transit map ([1e2b3ea](https://github.com/stacksjs/ts-maps/commit/1e2b3ea)) _(by [Chris](https://github.com/chrisbbreuer))_
- **search**: Favorites and Guides, saved from the place card ([0129822](https://github.com/stacksjs/ts-maps/commit/0129822)) _(by [Chris](https://github.com/chrisbbreuer))_
- **maps**: Explore, Driving and Satellite with a map type picker, and live traffic ([d55d227](https://github.com/stacksjs/ts-maps/commit/d55d227)) _(by [Chris](https://github.com/chrisbbreuer))_
- **search**: hours, phone, website and Share on the place card ([f4d47d6](https://github.com/stacksjs/ts-maps/commit/f4d47d6)) _(by [Chris](https://github.com/chrisbbreuer))_
- **search**: gather overlapping result pins into numbered bubbles ([7fe45fc](https://github.com/stacksjs/ts-maps/commit/7fe45fc)) _(by [Chris](https://github.com/chrisbbreuer))_
- **offline**: routes that cost their turns, respect access, and say less on foot ([a109ff0](https://github.com/stacksjs/ts-maps/commit/a109ff0)) _(by [Chris](https://github.com/chrisbbreuer))_
- **offline**: search and route over Protomaps, Shortbread and Mapbox Streets tiles ([8075b29](https://github.com/stacksjs/ts-maps/commit/8075b29)) _(by [Chris](https://github.com/chrisbbreuer))_
- **offline**: ts-maps/offline-sw, and downloads that carry on with the tab closed ([098cca7](https://github.com/stacksjs/ts-maps/commit/098cca7)) _(by [Chris](https://github.com/chrisbbreuer))_
- **offline**: automatic updates, interrupted downloads that resume, persistent storage and quota ([b9a1f8d](https://github.com/stacksjs/ts-maps/commit/b9a1f8d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **offline**: download terrain with the map, and draw it from an ancestor past the DEM ([11cd523](https://github.com/stacksjs/ts-maps/commit/11cd523)) _(by [Chris](https://github.com/chrisbbreuer))_
- **bindings**: OfflineMaps, Search and TurnByTurn follow every prop after mount ([fe5bb29](https://github.com/stacksjs/ts-maps/commit/fe5bb29)) _(by [Chris](https://github.com/chrisbbreuer))_
- **services**: back off on 429s, chain geocoders, and say how to run search in production ([a694233](https://github.com/stacksjs/ts-maps/commit/a694233)) _(by [Chris](https://github.com/chrisbbreuer))_
- **styles**: resolveTileJSON, fonts and offlineCache, from what Wildloop works around ([a321951](https://github.com/stacksjs/ts-maps/commit/a321951)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🐛 Bug Fixes

- **indoor**: colour the rooms, and clear the building under the plan ([16ec62d](https://github.com/stacksjs/ts-maps/commit/16ec62d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **hillshade**: shade the slopes, not the whole ground ([a0572c1](https://github.com/stacksjs/ts-maps/commit/a0572c1)) _(by [Chris](https://github.com/chrisbbreuer))_
- **style**: draw GeoJSON sources added after the style ([7285054](https://github.com/stacksjs/ts-maps/commit/7285054)) _(by [Chris](https://github.com/chrisbbreuer))_
- **heatmap**: scale to the data, rather than one red blob ([6f99ce8](https://github.com/stacksjs/ts-maps/commit/6f99ce8)) _(by [Chris](https://github.com/chrisbbreuer))_
- **i18n**: read POSIX locales, and fall back to English for any Intl can't ([cace810](https://github.com/stacksjs/ts-maps/commit/cace810)) _(by [Chris](https://github.com/chrisbbreuer))_
- **react-native**: type the offline store reply so the package typechecks on its own ([44a41fe](https://github.com/stacksjs/ts-maps/commit/44a41fe)) _(by [Chris](https://github.com/chrisbbreuer))_
- **lint**: do not ask for dist files before anything is built ([5e59d06](https://github.com/stacksjs/ts-maps/commit/5e59d06)) _(by [Chris](https://github.com/chrisbbreuer))_
- **offline-sw**: files kept as they load come from the network first ([921ff80](https://github.com/stacksjs/ts-maps/commit/921ff80)) _(by [Chris](https://github.com/chrisbbreuer))_
- **offline**: download the glyph ranges an area's names are written in ([e566eb3](https://github.com/stacksjs/ts-maps/commit/e566eb3)) _(by [Chris](https://github.com/chrisbbreuer))_
- **docs**: the site builds again, with the playground at /playground/ ([1caef2c](https://github.com/stacksjs/ts-maps/commit/1caef2c)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.4.0 ([197a4be](https://github.com/stacksjs/ts-maps/commit/197a4be)) _(by [Chris](https://github.com/chrisbbreuer))_
- add release:minor beside release:patch ([61d9851](https://github.com/stacksjs/ts-maps/commit/61d9851)) _(by [Chris](https://github.com/chrisbbreuer))_
- **deps**: bunpress 0.2.18, which escapes titles once ([a797ebe](https://github.com/stacksjs/ts-maps/commit/a797ebe)) _(by [Chris](https://github.com/chrisbbreuer))_
- **deps**: very-happy-dom 0.4, where toggle(name, false) removes ([e3fd92f](https://github.com/stacksjs/ts-maps/commit/e3fd92f)) _(by [Chris](https://github.com/chrisbbreuer))_
- **lint**: clean lint, and keep it clean in CI ([85a9b3e](https://github.com/stacksjs/ts-maps/commit/85a9b3e)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.22...v0.3.23)

## 🚀 Features

- **stx**: a route map in a few lines - tiles that fall back, a route that redraws ([c97614c](https://github.com/stacksjs/ts-maps/commit/c97614c)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧪 Tests

- **worker**: type the tile tier's mocked origin ([48fd96f](https://github.com/stacksjs/ts-maps/commit/48fd96f)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.23 ([db922c4](https://github.com/stacksjs/ts-maps/commit/db922c4)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.21...v0.3.22)

## 🚀 Features

- **worker**: a second cache tier every data center shares ([062542a](https://github.com/stacksjs/ts-maps/commit/062542a)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.22 ([1d6f52f](https://github.com/stacksjs/ts-maps/commit/1d6f52f)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.20...v0.3.21)

## 🐛 Bug Fixes

- **worker**: the rewritten tiles.json has its own ETag ([4c47f5f](https://github.com/stacksjs/ts-maps/commit/4c47f5f)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.21 ([d0dc2f1](https://github.com/stacksjs/ts-maps/commit/d0dc2f1)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.19...v0.3.20)

## 🐛 Bug Fixes

- **worker**: a cached tile keeps its Content-Encoding ([063e061](https://github.com/stacksjs/ts-maps/commit/063e061)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.20 ([e0411e0](https://github.com/stacksjs/ts-maps/commit/e0411e0)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.18...v0.3.19)

## 🚀 Features

- **worker**: edge-cached vector tiles from R2 on Cloudflare Workers ([684441b](https://github.com/stacksjs/ts-maps/commit/684441b)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.19 ([5f20023](https://github.com/stacksjs/ts-maps/commit/5f20023)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.17...v0.3.18)

## 🚀 Features

- **pmtiles**: read pmtiles:// archives directly in the map, static renderer and offline caches ([4fd33dd](https://github.com/stacksjs/ts-maps/commit/4fd33dd)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🐛 Bug Fixes

- **pmtiles**: share one header reload, version the leaf cache, never download a whole archive ([9655a08](https://github.com/stacksjs/ts-maps/commit/9655a08)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.18 ([546daf0](https://github.com/stacksjs/ts-maps/commit/546daf0)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.16...v0.3.17)

## 🚀 Features

- **scripts**: build OpenMapTiles-schema archives with planetiler ([efd5541](https://github.com/stacksjs/ts-maps/commit/efd5541)) _(by [Chris](https://github.com/chrisbbreuer))_
- **server**: self-hosted vector tile server over a PMTiles archive ([59e7c54](https://github.com/stacksjs/ts-maps/commit/59e7c54)) _(by [Chris](https://github.com/chrisbbreuer))_
- **pmtiles**: zero-dependency PMTiles v3 reader and writer ([9f0bb5d](https://github.com/stacksjs/ts-maps/commit/9f0bb5d)) _(by [Chris](https://github.com/chrisbbreuer))_
- **static**: reserved areas, and label widths that count capitals ([c151f01](https://github.com/stacksjs/ts-maps/commit/c151f01)) _(by [Chris](https://github.com/chrisbbreuer))_
- **static**: export the static renderer from the main entry ([acba761](https://github.com/stacksjs/ts-maps/commit/acba761)) _(by [Chris](https://github.com/chrisbbreuer))_

## 📚 Documentation

- self-hosting vector tiles with ts-maps/server ([8d40b8b](https://github.com/stacksjs/ts-maps/commit/8d40b8b)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.17 ([dabe78b](https://github.com/stacksjs/ts-maps/commit/dabe78b)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.15...v0.3.16)

## 🚀 Features

- **static**: draw a style to SVG from its vector tiles, with no browser ([5667a28](https://github.com/stacksjs/ts-maps/commit/5667a28)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.16 ([e5f0283](https://github.com/stacksjs/ts-maps/commit/e5f0283)) _(by [Chris](https://github.com/chrisbbreuer))_
- run @stacksjs/logsmith, not the unrelated npm 'logsmith' ([bad5ecd](https://github.com/stacksjs/ts-maps/commit/bad5ecd)) _(by [Chris](https://github.com/chrisbbreuer))_
- release through @stacksjs/bumpx, not the unrelated npm 'bumpx' ([d1e9711](https://github.com/stacksjs/ts-maps/commit/d1e9711)) _(by [Chris](https://github.com/chrisbbreuer))_
- drop the duplicated v0.3.15 changelog entry ([efd3b57](https://github.com/stacksjs/ts-maps/commit/efd3b57)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.14...v0.3.15)

## 🐛 Bug Fixes

- **map**: theme auto follows the host page, and hosts keep their background ([7cd114b](https://github.com/stacksjs/ts-maps/commit/7cd114b)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.15 ([1d27526](https://github.com/stacksjs/ts-maps/commit/1d27526)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.13...v0.3.14)

## 🧹 Chores

- release v0.3.14 ([87ae508](https://github.com/stacksjs/ts-maps/commit/87ae508)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.12...v0.3.13)

## 🚀 Features

- **routes**: drag a route into shape on the map ([a9b486d](https://github.com/stacksjs/ts-maps/commit/a9b486d)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.13 ([8be4ff5](https://github.com/stacksjs/ts-maps/commit/8be4ff5)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.11...v0.3.12)

## 💥 Breaking Changes

- fix(camera)!: bearing is the direction at the top of the screen ([3476fd9](https://github.com/stacksjs/ts-maps/commit/3476fd9)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🚀 Features

- **map**: cooperative gestures for maps embedded in a page ([2c38db5](https://github.com/stacksjs/ts-maps/commit/2c38db5)) _(by [Chris](https://github.com/chrisbbreuer))_
- **bindings**: Search in every framework binding ([51a25c4](https://github.com/stacksjs/ts-maps/commit/51a25c4)) _(by [Chris](https://github.com/chrisbbreuer))_
- **search**: search like Apple Maps ([4b69504](https://github.com/stacksjs/ts-maps/commit/4b69504)) _(by [Chris](https://github.com/chrisbbreuer))_
- **bindings**: OfflineMaps in every framework binding ([ed9e82f](https://github.com/stacksjs/ts-maps/commit/ed9e82f)) _(by [Chris](https://github.com/chrisbbreuer))_
- **offline**: offline maps like Apple ([2764005](https://github.com/stacksjs/ts-maps/commit/2764005)) _(by [Chris](https://github.com/chrisbbreuer))_
- **bindings**: TurnByTurn in every framework binding ([b2d0e18](https://github.com/stacksjs/ts-maps/commit/b2d0e18)) _(by [Chris](https://github.com/chrisbbreuer))_
- **navigation**: lane guidance like Apple Maps ([2963aba](https://github.com/stacksjs/ts-maps/commit/2963aba)) _(by [Chris](https://github.com/chrisbbreuer))_
- **navigation**: turn-by-turn directions like Apple Maps ([5981bbf](https://github.com/stacksjs/ts-maps/commit/5981bbf)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: POI icons like Apple Maps ([92056b2](https://github.com/stacksjs/ts-maps/commit/92056b2)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: hide labels behind 3D buildings like Apple Maps ([4c2b61a](https://github.com/stacksjs/ts-maps/commit/4c2b61a)) _(by [Chris](https://github.com/chrisbbreuer))_
- **buildings**: 3D buildings like Apple Maps ([7b57e76](https://github.com/stacksjs/ts-maps/commit/7b57e76)) _(by [Chris](https://github.com/chrisbbreuer))_
- **camera**: tilt to 85° like Apple Maps, with a sky at the horizon ([28b1366](https://github.com/stacksjs/ts-maps/commit/28b1366)) _(by [Chris](https://github.com/chrisbbreuer))_
- **tiles**: coarser tiles in the distance on a tilted map ([49c3bfc](https://github.com/stacksjs/ts-maps/commit/49c3bfc)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: place labels every frame, Apple Maps–style ([081bd8e](https://github.com/stacksjs/ts-maps/commit/081bd8e)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🐛 Bug Fixes

- **symbols**: keep labels still through a slow zoom ([7ef6b2f](https://github.com/stacksjs/ts-maps/commit/7ef6b2f)) _(by [Chris](https://github.com/chrisbbreuer))_
- **camera**: true perspective under pitch, with upright labels and markers ([087d557](https://github.com/stacksjs/ts-maps/commit/087d557)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.12 ([c9ebce7](https://github.com/stacksjs/ts-maps/commit/c9ebce7)) _(by [Chris](https://github.com/chrisbbreuer))_
- wip ([1733ab5](https://github.com/stacksjs/ts-maps/commit/1733ab5)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.10...v0.3.11)

## 🐛 Bug Fixes

- **route-builder**: judge a loop by the drawn line, not the waypoints ([487f4df](https://github.com/stacksjs/ts-maps/commit/487f4df)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.11 ([5377986](https://github.com/stacksjs/ts-maps/commit/5377986)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.9...v0.3.10)

## 🚀 Features

- **services**: draw routes by tapping, with elevation and climb ([3a87b94](https://github.com/stacksjs/ts-maps/commit/3a87b94)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.10 ([7fa8b5b](https://github.com/stacksjs/ts-maps/commit/7fa8b5b)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.8...v0.3.9)

## 🐛 Bug Fixes

- **package**: publish the source the bun export condition points at ([db5172b](https://github.com/stacksjs/ts-maps/commit/db5172b)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.9 ([d1e7d90](https://github.com/stacksjs/ts-maps/commit/d1e7d90)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.7...v0.3.8)

## 🚀 Features

- **gazetteer**: self-hosted place search from GeoNames ([258d304](https://github.com/stacksjs/ts-maps/commit/258d304)) _(by [Chris](https://github.com/chrisbbreuer))_
- **services**: hand directions off to Apple Maps and Google Maps ([c85a43e](https://github.com/stacksjs/ts-maps/commit/c85a43e)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🐛 Bug Fixes

- **stx**: annotate the plugin's components array for isolatedDeclarations ([a39a552](https://github.com/stacksjs/ts-maps/commit/a39a552)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.8 ([ff81722](https://github.com/stacksjs/ts-maps/commit/ff81722)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.6...v0.3.7)

## 🐛 Bug Fixes

- **zoom**: make scroll-wheel zoom continuous instead of debounced steps ([653bcac](https://github.com/stacksjs/ts-maps/commit/653bcac)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.7 ([4adacf0](https://github.com/stacksjs/ts-maps/commit/4adacf0)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.5...v0.3.6)

## 🐛 Bug Fixes

- **style**: legacy filters compared the key, not the property ([eb05276](https://github.com/stacksjs/ts-maps/commit/eb05276)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.6 ([e1e08d8](https://github.com/stacksjs/ts-maps/commit/e1e08d8)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.4...v0.3.5)

## 🚀 Features

- **symbols**: honour text-letter-spacing ([4f038b9](https://github.com/stacksjs/ts-maps/commit/4f038b9)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.5 ([3dfade0](https://github.com/stacksjs/ts-maps/commit/3dfade0)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.3...v0.3.4)

## 🐛 Bug Fixes

- **expressions**: implement the modern form of `in` ([5296f65](https://github.com/stacksjs/ts-maps/commit/5296f65)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.4 ([71156f9](https://github.com/stacksjs/ts-maps/commit/71156f9)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.2...v0.3.3)

## 🚀 Features

- **style**: let a style's sources use the offline tile cache ([fce5130](https://github.com/stacksjs/ts-maps/commit/fce5130)) _(by [Chris](https://github.com/chrisbbreuer))_
- **bindings**: territory components in every binding ([a005bb4](https://github.com/stacksjs/ts-maps/commit/a005bb4)) _(by [Chris](https://github.com/chrisbbreuer))_
- **game**: converge on one map across clients ([e285bb4](https://github.com/stacksjs/ts-maps/commit/e285bb4)) _(by [Chris](https://github.com/chrisbbreuer))_
- **layer**: draw territories and the live run trail ([01a2a93](https://github.com/stacksjs/ts-maps/commit/01a2a93)) _(by [Chris](https://github.com/chrisbbreuer))_
- **game**: loop detection and territory ownership ([0e2b355](https://github.com/stacksjs/ts-maps/commit/0e2b355)) _(by [Chris](https://github.com/chrisbbreuer))_
- **geo**: geodesic area and polygon boolean operations ([900bbcd](https://github.com/stacksjs/ts-maps/commit/900bbcd)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: draw from the glyph server when a font is missing ([2c1668e](https://github.com/stacksjs/ts-maps/commit/2c1668e)) _(by [Chris](https://github.com/chrisbbreuer))_
- **style**: reach heatmap and hillshade from a style document ([6ec9e68](https://github.com/stacksjs/ts-maps/commit/6ec9e68)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: draw the sections of a format expression ([5303f95](https://github.com/stacksjs/ts-maps/commit/5303f95)) _(by [Chris](https://github.com/chrisbbreuer))_
- **sprite**: render SDF icons, and load styles that ship several sheets ([9e10ea9](https://github.com/stacksjs/ts-maps/commit/9e10ea9)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: draw labels on an overlay, in screen space ([722d013](https://github.com/stacksjs/ts-maps/commit/722d013)) _(by [Chris](https://github.com/chrisbbreuer))_
- **playground**: add label rendering and incident map demos ([9aac7f5](https://github.com/stacksjs/ts-maps/commit/9aac7f5)) _(by [Chris](https://github.com/chrisbbreuer))_
- **stx**: add the stx binding ([b4c90e0](https://github.com/stacksjs/ts-maps/commit/b4c90e0)) _(by [Chris](https://github.com/chrisbbreuer))_
- **react-native**: declare controls and markers as props ([72ca2b9](https://github.com/stacksjs/ts-maps/commit/72ca2b9)) _(by [Chris](https://github.com/chrisbbreuer))_
- **nuxt**: auto-register the control components ([eb09f7b](https://github.com/stacksjs/ts-maps/commit/eb09f7b)) _(by [Chris](https://github.com/chrisbbreuer))_
- **solid**: add control components and useMapEvent ([fcf94a1](https://github.com/stacksjs/ts-maps/commit/fcf94a1)) _(by [Chris](https://github.com/chrisbbreuer))_
- **svelte**: add control components and useMapEvent ([375b0f1](https://github.com/stacksjs/ts-maps/commit/375b0f1)) _(by [Chris](https://github.com/chrisbbreuer))_
- **vue**: add control components ([9d87241](https://github.com/stacksjs/ts-maps/commit/9d87241)) _(by [Chris](https://github.com/chrisbbreuer))_
- **react**: add control components ([daf0210](https://github.com/stacksjs/ts-maps/commit/daf0210)) _(by [Chris](https://github.com/chrisbbreuer))_
- **map**: theme the chrome, load styles by URL, switch projection ([fe84975](https://github.com/stacksjs/ts-maps/commit/fe84975)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: load style sprites and glyph ranges ([a88a187](https://github.com/stacksjs/ts-maps/commit/a88a187)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: place labels along lines, with viewport-global collision ([b78ab05](https://github.com/stacksjs/ts-maps/commit/b78ab05)) _(by [Chris](https://github.com/chrisbbreuer))_
- **layer**: render geojson sources through the vector tile pipeline ([71e5445](https://github.com/stacksjs/ts-maps/commit/71e5445)) _(by [Chris](https://github.com/chrisbbreuer))_
- **expressions**: add within and distance ([3ab5793](https://github.com/stacksjs/ts-maps/commit/3ab5793)) _(by [Chris](https://github.com/chrisbbreuer))_
- **expressions**: add trigonometry, let/var and string operators ([5bf6ee0](https://github.com/stacksjs/ts-maps/commit/5bf6ee0)) _(by [Chris](https://github.com/chrisbbreuer))_
- **styles**: add dark and light basemap presets ([d49870e](https://github.com/stacksjs/ts-maps/commit/d49870e)) _(by [Chris](https://github.com/chrisbbreuer))_
- **control**: add geocoder, navigation and fullscreen controls ([aba4762](https://github.com/stacksjs/ts-maps/commit/aba4762)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🐛 Bug Fixes

- **layers**: make a hillshade actually shade ([ad72b61](https://github.com/stacksjs/ts-maps/commit/ad72b61)) _(by [Chris](https://github.com/chrisbbreuer))_
- **game**: keep the log's store identity stable across replays ([60cfa6a](https://github.com/stacksjs/ts-maps/commit/60cfa6a)) _(by [Chris](https://github.com/chrisbbreuer))_
- **geo**: handle the geometry a real GPS receiver produces ([027395e](https://github.com/stacksjs/ts-maps/commit/027395e)) _(by [Chris](https://github.com/chrisbbreuer))_
- **scripts**: run each package's own test command ([0885f3b](https://github.com/stacksjs/ts-maps/commit/0885f3b)) _(by [Chris](https://github.com/chrisbbreuer))_
- **layer**: cancel tile requests the map has zoomed past ([642b9fa](https://github.com/stacksjs/ts-maps/commit/642b9fa)) _(by [Chris](https://github.com/chrisbbreuer))_
- **map**: overzoom past a source's top zoom instead of blanking the map ([1d7602b](https://github.com/stacksjs/ts-maps/commit/1d7602b)) _(by [Chris](https://github.com/chrisbbreuer))_
- **map**: paint the backdrop the colour the style paints its tiles ([9b0c0a0](https://github.com/stacksjs/ts-maps/commit/9b0c0a0)) _(by [Chris](https://github.com/chrisbbreuer))_
- **symbols**: render labels with the canvas text engine ([08b7b80](https://github.com/stacksjs/ts-maps/commit/08b7b80)) _(by [Chris](https://github.com/chrisbbreuer))_
- **control**: draw the locate control's position dot and accuracy halo ([74a1397](https://github.com/stacksjs/ts-maps/commit/74a1397)) _(by [Chris](https://github.com/chrisbbreuer))_

## ⚡ Performance Improvements

- **workers**: decode tiles off the main thread ([90d157e](https://github.com/stacksjs/ts-maps/commit/90d157e)) _(by [Chris](https://github.com/chrisbbreuer))_
- **layer**: decode a shared ancestor once, not once per child ([f7c3303](https://github.com/stacksjs/ts-maps/commit/f7c3303)) _(by [Chris](https://github.com/chrisbbreuer))_
- **layer**: render overzoomed tiles at native resolution ([c5c3071](https://github.com/stacksjs/ts-maps/commit/c5c3071)) _(by [Chris](https://github.com/chrisbbreuer))_
- **layer**: rasterise vector tiles at the device pixel ratio ([6f3d4a8](https://github.com/stacksjs/ts-maps/commit/6f3d4a8)) _(by [Chris](https://github.com/chrisbbreuer))_

## ♻️ Code Refactoring

- **mvt**: describe a decoded tile by interface, not by decoder ([12602cd](https://github.com/stacksjs/ts-maps/commit/12602cd)) _(by [Chris](https://github.com/chrisbbreuer))_

## 📚 Documentation

- **territory**: document and demo the capture loop ([06a1102](https://github.com/stacksjs/ts-maps/commit/06a1102)) _(by [Chris](https://github.com/chrisbbreuer))_
- cover controls, theming, bindings and the new operators ([bafbe58](https://github.com/stacksjs/ts-maps/commit/bafbe58)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧪 Tests

- **layers**: cover the hillshade and offline-cache fixes ([839ea10](https://github.com/stacksjs/ts-maps/commit/839ea10)) _(by [Chris](https://github.com/chrisbbreuer))_
- **nuxt**: exercise the module's registrations ([2630745](https://github.com/stacksjs/ts-maps/commit/2630745)) _(by [Chris](https://github.com/chrisbbreuer))_
- **svelte**: compile and run the components ([196e38a](https://github.com/stacksjs/ts-maps/commit/196e38a)) _(by [Chris](https://github.com/chrisbbreuer))_
- **solid**: run the components, and fix the bug that surfaced ([8b9d811](https://github.com/stacksjs/ts-maps/commit/8b9d811)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.3 ([5c7b859](https://github.com/stacksjs/ts-maps/commit/5c7b859)) _(by [Chris](https://github.com/chrisbbreuer))_

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.3.1...v0.3.2)

## 🚀 Features

- **control**: add LocateControl, and modernise the map chrome ([532a9d2](https://github.com/stacksjs/ts-maps/commit/532a9d2)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🐛 Bug Fixes

- **docs**: use the config keys bunpress actually has ([2b7498e](https://github.com/stacksjs/ts-maps/commit/2b7498e)) _(by [Chris](https://github.com/chrisbbreuer))_

## 🧹 Chores

- release v0.3.2 ([f942923](https://github.com/stacksjs/ts-maps/commit/f942923)) _(by [Chris](https://github.com/chrisbbreuer))_
- **deps**: move the whole workspace to TypeScript 7 ([0c3d714](https://github.com/stacksjs/ts-maps/commit/0c3d714)) _(by [Chris](https://github.com/chrisbbreuer))_
- **deps**: update shivammathur/setup-php action to v2.37.1 [security] (#6210) ([284d0b5](https://github.com/stacksjs/ts-maps/commit/284d0b5)) _(by [renovate[bot] <29139614+renovate[bot]@users.noreply.github.com>](https://github.com/renovate[bot]))_ ([#6210](https://github.com/stacksjs/ts-maps/issues/6210), [#6210](https://github.com/stacksjs/ts-maps/issues/6210))

## Contributors

- _[Chris](https://github.com/chrisbbreuer)_
- _[renovate[bot] <29139614+renovate[bot]@users.noreply.github.com>](https://github.com/renovate[bot])_

## v0.2.7

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.6...v0.2.7)

### 🧹 Chores (v0.2.7)

- release v0.2.7 ([82a8a28](https://github.com/stacksjs/ts-maps/commit/82a8a28)) _(by [glennmichael123](https://github.com/glennmichael123))_
- wip ([5d4b080](https://github.com/stacksjs/ts-maps/commit/5d4b080)) _(by [glennmichael123](https://github.com/glennmichael123))_
- wip ([9b05087](https://github.com/stacksjs/ts-maps/commit/9b05087)) _(by [glennmichael123](https://github.com/glennmichael123))_
- **deps**: update dependency @happy-dom/global-registrator to 20.0.8 (#410) ([758638e](https://github.com/stacksjs/ts-maps/commit/758638e)) _(by [Chris](https://github.com/chrisbbreuer))_ ([#410](https://github.com/stacksjs/ts-maps/issues/410), [#410](https://github.com/stacksjs/ts-maps/issues/410))
- **deps**: update all non-major dependencies (#411) ([eccc828](https://github.com/stacksjs/ts-maps/commit/eccc828)) _(by [Chris](https://github.com/chrisbbreuer))_ ([#411](https://github.com/stacksjs/ts-maps/issues/411), [#411](https://github.com/stacksjs/ts-maps/issues/411))
- **deps**: update dependency actions/checkout to v5.0.0 (#406) ([75de3c3](https://github.com/stacksjs/ts-maps/commit/75de3c3)) _(by [Chris](https://github.com/chrisbbreuer))_ ([#406](https://github.com/stacksjs/ts-maps/issues/406), [#406](https://github.com/stacksjs/ts-maps/issues/406))
- wip ([33f2888](https://github.com/stacksjs/ts-maps/commit/33f2888)) _(by [glennmichael123](https://github.com/glennmichael123))_

### Contributors (v0.2.7)

- _[Chris](https://github.com/chrisbbreuer)_
- _[glennmichael123](https://github.com/glennmichael123)_

## v0.2.6...HEAD

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.6...HEAD)

### 🧹 Chores (v0.2.6...HEAD)

- wip ([5d4b080](https://github.com/stacksjs/ts-maps/commit/5d4b080)) _(by [glennmichael123](https://github.com/glennmichael123))_
- wip ([9b05087](https://github.com/stacksjs/ts-maps/commit/9b05087)) _(by [glennmichael123](https://github.com/glennmichael123))_
- **deps**: update dependency @happy-dom/global-registrator to 20.0.8 (#410) ([758638e](https://github.com/stacksjs/ts-maps/commit/758638e)) _(by [Chris](https://github.com/chrisbbreuer))_ ([#410](https://github.com/stacksjs/ts-maps/issues/410), [#410](https://github.com/stacksjs/ts-maps/issues/410))
- **deps**: update all non-major dependencies (#411) ([eccc828](https://github.com/stacksjs/ts-maps/commit/eccc828)) _(by [Chris](https://github.com/chrisbbreuer))_ ([#411](https://github.com/stacksjs/ts-maps/issues/411), [#411](https://github.com/stacksjs/ts-maps/issues/411))
- **deps**: update dependency actions/checkout to v5.0.0 (#406) ([75de3c3](https://github.com/stacksjs/ts-maps/commit/75de3c3)) _(by [Chris](https://github.com/chrisbbreuer))_ ([#406](https://github.com/stacksjs/ts-maps/issues/406), [#406](https://github.com/stacksjs/ts-maps/issues/406))
- wip ([33f2888](https://github.com/stacksjs/ts-maps/commit/33f2888)) _(by [glennmichael123](https://github.com/glennmichael123))_

### Contributors (v0.2.6...HEAD)

- _[Chris](https://github.com/chrisbbreuer)_
- _[glennmichael123](https://github.com/glennmichael123)_

## v0.2.5...v0.2.6

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.5...v0.2.6)

### 🧹 Chores (v0.2.5...v0.2.6)

- release v0.2.6 ([96630a3](https://github.com/stacksjs/ts-maps/commit/96630a3))
- wip ([5b2930d](https://github.com/stacksjs/ts-maps/commit/5b2930d))
- wip ([f78303d](https://github.com/stacksjs/ts-maps/commit/f78303d))
- wip ([0ec7c92](https://github.com/stacksjs/ts-maps/commit/0ec7c92))
- wip ([985c16c](https://github.com/stacksjs/ts-maps/commit/985c16c))

### Contributors (v0.2.5...v0.2.6)

- [glennmichael123](https://github.com/glennmichael123)

## v0.2.5...HEAD

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.5...HEAD)

### 🧹 Chores (v0.2.5...HEAD)

- wip ([5b2930d](https://github.com/stacksjs/ts-maps/commit/5b2930d))
- wip ([f78303d](https://github.com/stacksjs/ts-maps/commit/f78303d))
- wip ([0ec7c92](https://github.com/stacksjs/ts-maps/commit/0ec7c92))
- wip ([985c16c](https://github.com/stacksjs/ts-maps/commit/985c16c))

### Contributors (v0.2.5...HEAD)

- [glennmichael123](https://github.com/glennmichael123)

## v0.2.4...v0.2.5

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.4...v0.2.5)

### 🧹 Chores (v0.2.4...v0.2.5)

- release v0.2.5 ([3ecf0f1](https://github.com/stacksjs/ts-maps/commit/3ecf0f1))
- wip ([18fee6b](https://github.com/stacksjs/ts-maps/commit/18fee6b))

### Contributors (v0.2.4...v0.2.5)

- [Chris](https://github.com/chrisbbreuer)
- [glennmichael123](https://github.com/glennmichael123)

## v0.2.4...HEAD

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.4...HEAD)

### 🧹 Chores (v0.2.4...HEAD)

- wip ([18fee6b](https://github.com/stacksjs/ts-maps/commit/18fee6b))

### Contributors (v0.2.4...HEAD)

- [Chris](https://github.com/chrisbbreuer)

## v0.2.4...HEAD (rpx)

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.4...HEAD)

### 🧹 Chores (v0.2.4...HEAD) #2

- wip ([18fee6b](https://github.com/stacksjs/ts-maps/commit/18fee6b))

### Contributors (v0.2.4...HEAD) #2

- [Chris](https://github.com/chrisbbreuer)

## v0.2.3...v0.2.4

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.3...v0.2.4)

### 🧹 Chores (v0.2.3...v0.2.4)

- release v0.2.4 ([470ddb9](https://github.com/stacksjs/ts-maps/commit/470ddb9))
- wip ([bddfa65](https://github.com/stacksjs/ts-maps/commit/bddfa65))

### Contributors (v0.2.3...v0.2.4)

- [glennmichael123](https://github.com/glennmichael123)

## v0.2.3...HEAD

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.3...HEAD)

### 🧹 Chores (v0.2.3...HEAD)

- wip ([bddfa65](https://github.com/stacksjs/ts-maps/commit/bddfa65))

### Contributors (v0.2.3...HEAD)

- [glennmichael123](https://github.com/glennmichael123)

## v0.2.2...v0.2.3

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.2...v0.2.3)

### 🧹 Chores (v0.2.2...v0.2.3)

- release v0.2.3 ([56d2376](https://github.com/stacksjs/ts-maps/commit/56d2376))

### Contributors (v0.2.2...v0.2.3)

- [glennmichael123](https://github.com/glennmichael123)

## v0.2.1...v0.2.2

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.1...v0.2.2)

### 🧹 Chores (v0.2.1...v0.2.2)

- release v0.2.2 ([91b2235](https://github.com/stacksjs/ts-maps/commit/91b2235))
- wip ([058de5b](https://github.com/stacksjs/ts-maps/commit/058de5b))

### Contributors (v0.2.1...v0.2.2)

- [glennmichael123](https://github.com/glennmichael123)

## v0.2.1...HEAD

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.1...HEAD)

### 🧹 Chores (v0.2.1...HEAD)

- wip ([058de5b](https://github.com/stacksjs/ts-maps/commit/058de5b))

### Contributors (v0.2.1...HEAD)

- [glennmichael123](https://github.com/glennmichael123)

## v0.2.0...v0.2.1

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.0...v0.2.1)

### 🧹 Chores (v0.2.0...v0.2.1)

- release v0.2.1 ([6b3ed4b](https://github.com/stacksjs/ts-maps/commit/6b3ed4b))
- wip ([d83f21e](https://github.com/stacksjs/ts-maps/commit/d83f21e))
- wip ([1a4b1c3](https://github.com/stacksjs/ts-maps/commit/1a4b1c3))
- wip ([ea557fc](https://github.com/stacksjs/ts-maps/commit/ea557fc))
- wip ([7fcda2a](https://github.com/stacksjs/ts-maps/commit/7fcda2a))
- wip ([9eb18d5](https://github.com/stacksjs/ts-maps/commit/9eb18d5))
- wip ([669e584](https://github.com/stacksjs/ts-maps/commit/669e584))
- wip ([704300f](https://github.com/stacksjs/ts-maps/commit/704300f))
- wip ([2d9af77](https://github.com/stacksjs/ts-maps/commit/2d9af77))
- wip ([ef7e1aa](https://github.com/stacksjs/ts-maps/commit/ef7e1aa))
- wip ([55d88f1](https://github.com/stacksjs/ts-maps/commit/55d88f1))
- wip ([47927e2](https://github.com/stacksjs/ts-maps/commit/47927e2))
- wip ([6829394](https://github.com/stacksjs/ts-maps/commit/6829394))
- wip ([dd13c27](https://github.com/stacksjs/ts-maps/commit/dd13c27))
- wip ([4fb7f88](https://github.com/stacksjs/ts-maps/commit/4fb7f88))
- wip ([235b281](https://github.com/stacksjs/ts-maps/commit/235b281))
- wip ([81901e7](https://github.com/stacksjs/ts-maps/commit/81901e7))
- wip ([1061a74](https://github.com/stacksjs/ts-maps/commit/1061a74))
- wip ([32825de](https://github.com/stacksjs/ts-maps/commit/32825de))
- wip ([d094bc1](https://github.com/stacksjs/ts-maps/commit/d094bc1))
- **deps**: update dependency happy-dom to 20.0.0 (#401) ([71993b3](https://github.com/stacksjs/ts-maps/commit/71993b3)) ([#401](https://github.com/stacksjs/ts-maps/issues/401), [#401](https://github.com/stacksjs/ts-maps/issues/401))
- wip ([6358cf7](https://github.com/stacksjs/ts-maps/commit/6358cf7))
- **deps**: update dependency vite to 7.1.9 (#66) ([425ce88](https://github.com/stacksjs/ts-maps/commit/425ce88)) ([#66](https://github.com/stacksjs/ts-maps/issues/66), [#66](https://github.com/stacksjs/ts-maps/issues/66))
- **deps**: update actions/setup-node action to v5 (#81) ([db5cf2b](https://github.com/stacksjs/ts-maps/commit/db5cf2b)) ([#81](https://github.com/stacksjs/ts-maps/issues/81), [#81](https://github.com/stacksjs/ts-maps/issues/81))
- **deps**: update dependency actions/checkout to v5.0.0 (updated) (#68) ([5a1ed73](https://github.com/stacksjs/ts-maps/commit/5a1ed73)) ([#68](https://github.com/stacksjs/ts-maps/issues/68), [#68](https://github.com/stacksjs/ts-maps/issues/68))
- **deps**: update dependency @microsoft/api-extractor to 8.0.0 (updated) (#74) ([d08d83a](https://github.com/stacksjs/ts-maps/commit/d08d83a)) ([#74](https://github.com/stacksjs/ts-maps/issues/74), [#74](https://github.com/stacksjs/ts-maps/issues/74))
- **deps**: update dependency vue-tsc to 3.1.0 (#243) ([f60d2aa](https://github.com/stacksjs/ts-maps/commit/f60d2aa)) ([#243](https://github.com/stacksjs/ts-maps/issues/243), [#243](https://github.com/stacksjs/ts-maps/issues/243))
- add clarity ([0cb5bf1](https://github.com/stacksjs/ts-maps/commit/0cb5bf1))
- **deps**: update dependency @happy-dom/global-registrator to 19.0.2 (#338) ([b753ec0](https://github.com/stacksjs/ts-maps/commit/b753ec0)) ([#338](https://github.com/stacksjs/ts-maps/issues/338), [#338](https://github.com/stacksjs/ts-maps/issues/338))
- **deps**: update all non-major dependencies (#327) ([dca5e4d](https://github.com/stacksjs/ts-maps/commit/dca5e4d)) ([#327](https://github.com/stacksjs/ts-maps/issues/327), [#327](https://github.com/stacksjs/ts-maps/issues/327))
- **deps**: update dependency happy-dom to 19.0.2 (#339) ([9db51d4](https://github.com/stacksjs/ts-maps/commit/9db51d4)) ([#339](https://github.com/stacksjs/ts-maps/issues/339), [#339](https://github.com/stacksjs/ts-maps/issues/339))
- **deps**: update all non-major dependencies (#397) ([9ca78a1](https://github.com/stacksjs/ts-maps/commit/9ca78a1)) ([#397](https://github.com/stacksjs/ts-maps/issues/397), [#397](https://github.com/stacksjs/ts-maps/issues/397))
- **deps**: update happy-dom monorepo to v19 (#341) ([391e958](https://github.com/stacksjs/ts-maps/commit/391e958)) ([#341](https://github.com/stacksjs/ts-maps/issues/341), [#341](https://github.com/stacksjs/ts-maps/issues/341))
- **deps**: update dependency bunfig to 0.15.0 (#78) ([933ef5f](https://github.com/stacksjs/ts-maps/commit/933ef5f)) ([#78](https://github.com/stacksjs/ts-maps/issues/78), [#78](https://github.com/stacksjs/ts-maps/issues/78))
- **deps**: update dependency buddy-bot to 0.9.4 (#79) ([3e39a99](https://github.com/stacksjs/ts-maps/commit/3e39a99)) ([#79](https://github.com/stacksjs/ts-maps/issues/79), [#79](https://github.com/stacksjs/ts-maps/issues/79))
- update tooling ([f1a63f9](https://github.com/stacksjs/ts-maps/commit/f1a63f9))

### 📄 Miscellaneous (v0.2.0...v0.2.1)

- Update package.json ([b133f4d](https://github.com/stacksjs/ts-maps/commit/b133f4d))
- Update ci.yml ([7e9164a](https://github.com/stacksjs/ts-maps/commit/7e9164a))

### Contributors (v0.2.0...v0.2.1)

- [Adelino Ngomacha](https://github.com/iamzjohn)
- [Chris](https://github.com/chrisbbreuer)
- [cab-mikee](https://github.com/cab-mikee)
- [glennmichael123](https://github.com/glennmichael123)
- `renovate[bot]`

## v0.2.0...HEAD

[Compare changes](https://github.com/stacksjs/ts-maps/compare/v0.2.0...HEAD)

### 🧹 Chores (v0.2.0...HEAD)

- wip ([d83f21e](https://github.com/stacksjs/ts-maps/commit/d83f21e))
- wip ([1a4b1c3](https://github.com/stacksjs/ts-maps/commit/1a4b1c3))
- wip ([ea557fc](https://github.com/stacksjs/ts-maps/commit/ea557fc))
- wip ([7fcda2a](https://github.com/stacksjs/ts-maps/commit/7fcda2a))
- wip ([9eb18d5](https://github.com/stacksjs/ts-maps/commit/9eb18d5))
- wip ([669e584](https://github.com/stacksjs/ts-maps/commit/669e584))
- wip ([704300f](https://github.com/stacksjs/ts-maps/commit/704300f))
- wip ([2d9af77](https://github.com/stacksjs/ts-maps/commit/2d9af77))
- wip ([ef7e1aa](https://github.com/stacksjs/ts-maps/commit/ef7e1aa))
- wip ([55d88f1](https://github.com/stacksjs/ts-maps/commit/55d88f1))
- wip ([47927e2](https://github.com/stacksjs/ts-maps/commit/47927e2))
- wip ([6829394](https://github.com/stacksjs/ts-maps/commit/6829394))
- wip ([dd13c27](https://github.com/stacksjs/ts-maps/commit/dd13c27))
- wip ([4fb7f88](https://github.com/stacksjs/ts-maps/commit/4fb7f88))
- wip ([235b281](https://github.com/stacksjs/ts-maps/commit/235b281))
- wip ([81901e7](https://github.com/stacksjs/ts-maps/commit/81901e7))
- wip ([1061a74](https://github.com/stacksjs/ts-maps/commit/1061a74))
- wip ([32825de](https://github.com/stacksjs/ts-maps/commit/32825de))
- wip ([d094bc1](https://github.com/stacksjs/ts-maps/commit/d094bc1))
- **deps**: update dependency happy-dom to 20.0.0 (#401) ([71993b3](https://github.com/stacksjs/ts-maps/commit/71993b3)) ([#401](https://github.com/stacksjs/ts-maps/issues/401), [#401](https://github.com/stacksjs/ts-maps/issues/401))
- wip ([6358cf7](https://github.com/stacksjs/ts-maps/commit/6358cf7))
- **deps**: update dependency vite to 7.1.9 (#66) ([425ce88](https://github.com/stacksjs/ts-maps/commit/425ce88)) ([#66](https://github.com/stacksjs/ts-maps/issues/66), [#66](https://github.com/stacksjs/ts-maps/issues/66))
- **deps**: update actions/setup-node action to v5 (#81) ([db5cf2b](https://github.com/stacksjs/ts-maps/commit/db5cf2b)) ([#81](https://github.com/stacksjs/ts-maps/issues/81), [#81](https://github.com/stacksjs/ts-maps/issues/81))
- **deps**: update dependency actions/checkout to v5.0.0 (updated) (#68) ([5a1ed73](https://github.com/stacksjs/ts-maps/commit/5a1ed73)) ([#68](https://github.com/stacksjs/ts-maps/issues/68), [#68](https://github.com/stacksjs/ts-maps/issues/68))
- **deps**: update dependency @microsoft/api-extractor to 8.0.0 (updated) (#74) ([d08d83a](https://github.com/stacksjs/ts-maps/commit/d08d83a)) ([#74](https://github.com/stacksjs/ts-maps/issues/74), [#74](https://github.com/stacksjs/ts-maps/issues/74))
- **deps**: update dependency vue-tsc to 3.1.0 (#243) ([f60d2aa](https://github.com/stacksjs/ts-maps/commit/f60d2aa)) ([#243](https://github.com/stacksjs/ts-maps/issues/243), [#243](https://github.com/stacksjs/ts-maps/issues/243))
- add clarity ([0cb5bf1](https://github.com/stacksjs/ts-maps/commit/0cb5bf1))
- **deps**: update dependency @happy-dom/global-registrator to 19.0.2 (#338) ([b753ec0](https://github.com/stacksjs/ts-maps/commit/b753ec0)) ([#338](https://github.com/stacksjs/ts-maps/issues/338), [#338](https://github.com/stacksjs/ts-maps/issues/338))
- **deps**: update all non-major dependencies (#327) ([dca5e4d](https://github.com/stacksjs/ts-maps/commit/dca5e4d)) ([#327](https://github.com/stacksjs/ts-maps/issues/327), [#327](https://github.com/stacksjs/ts-maps/issues/327))
- **deps**: update dependency happy-dom to 19.0.2 (#339) ([9db51d4](https://github.com/stacksjs/ts-maps/commit/9db51d4)) ([#339](https://github.com/stacksjs/ts-maps/issues/339), [#339](https://github.com/stacksjs/ts-maps/issues/339))
- **deps**: update all non-major dependencies (#397) ([9ca78a1](https://github.com/stacksjs/ts-maps/commit/9ca78a1)) ([#397](https://github.com/stacksjs/ts-maps/issues/397), [#397](https://github.com/stacksjs/ts-maps/issues/397))
- **deps**: update happy-dom monorepo to v19 (#341) ([391e958](https://github.com/stacksjs/ts-maps/commit/391e958)) ([#341](https://github.com/stacksjs/ts-maps/issues/341), [#341](https://github.com/stacksjs/ts-maps/issues/341))
- **deps**: update dependency bunfig to 0.15.0 (#78) ([933ef5f](https://github.com/stacksjs/ts-maps/commit/933ef5f)) ([#78](https://github.com/stacksjs/ts-maps/issues/78), [#78](https://github.com/stacksjs/ts-maps/issues/78))
- **deps**: update dependency buddy-bot to 0.9.4 (#79) ([3e39a99](https://github.com/stacksjs/ts-maps/commit/3e39a99)) ([#79](https://github.com/stacksjs/ts-maps/issues/79), [#79](https://github.com/stacksjs/ts-maps/issues/79))
- update tooling ([f1a63f9](https://github.com/stacksjs/ts-maps/commit/f1a63f9))

### 📄 Miscellaneous (v0.2.0...HEAD)

- Update package.json ([b133f4d](https://github.com/stacksjs/ts-maps/commit/b133f4d))
- Update ci.yml ([7e9164a](https://github.com/stacksjs/ts-maps/commit/7e9164a))

### Contributors (v0.2.0...HEAD)

- [Adelino Ngomacha](https://github.com/iamzjohn)
- [Chris](https://github.com/chrisbbreuer)
- [cab-mikee](https://github.com/cab-mikee)
- [glennmichael123](https://github.com/glennmichael123)
- `renovate[bot]`

## v0.1.9...main

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.1.9...main)

### 🩹 Fixes (v0.1.9...main)

- Runtime plugin ([427d7e2](https://github.com/stacksjs/ts-maps/commit/427d7e2))

### ❤️ Contributors (v0.1.9...main)

- Glennmichael123 ([@glennmichael123](https://github.com/glennmichael123))

## v0.1.8...main

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.1.8...main)

### 🩹 Fixes (v0.1.8...main)

- Lints ([69f7e06](https://github.com/stacksjs/ts-maps/commit/69f7e06))

### 🏡 Chore (v0.1.8...main)

- Wip ([1992755](https://github.com/stacksjs/ts-maps/commit/1992755))
- Wip ([7822d1f](https://github.com/stacksjs/ts-maps/commit/7822d1f))
- Wip ([a448918](https://github.com/stacksjs/ts-maps/commit/a448918))
- Wip ([e85f2e1](https://github.com/stacksjs/ts-maps/commit/e85f2e1))

### ❤️ Contributors (v0.1.8...main)

- Glennmichael123 ([@glennmichael123](https://github.com/glennmichael123))

## v0.1.7...main

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.1.7...main)

### 🏡 Chore (v0.1.7...main)

- Wip ([b0b3369](https://github.com/stacksjs/ts-maps/commit/b0b3369))
- Wip ([a9dbfdd](https://github.com/stacksjs/ts-maps/commit/a9dbfdd))
- Wip ([53d340d](https://github.com/stacksjs/ts-maps/commit/53d340d))
- Wip ([3a7b5ba](https://github.com/stacksjs/ts-maps/commit/3a7b5ba))
- Wip ([81f298f](https://github.com/stacksjs/ts-maps/commit/81f298f))

### ❤️ Contributors (v0.1.7...main)

- Glennmichael123 ([@glennmichael123](https://github.com/glennmichael123))

## v0.1.6...main

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.1.6...main)

### 🏡 Chore (v0.1.6...main)

- Wip ([82d08f2](https://github.com/stacksjs/ts-maps/commit/82d08f2))
- Wip ([a098844](https://github.com/stacksjs/ts-maps/commit/a098844))
- Wip ([8ba52ea](https://github.com/stacksjs/ts-maps/commit/8ba52ea))
- Wip ([b5e6f41](https://github.com/stacksjs/ts-maps/commit/b5e6f41))

### ❤️ Contributors (v0.1.6...main)

- Glennmichael123 ([@glennmichael123](https://github.com/glennmichael123))

## v0.1.5...v0.1.5

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.1.5...v0.1.5)

## v0.1.4

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.1.4...v0.1.4)

## v0.1.3...main

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.1.3...main)

### 🏡 Chore (v0.1.3...main)

- Wip ([24005ca](https://github.com/stacksjs/ts-maps/commit/24005ca))

### ❤️ Contributors (v0.1.3...main)

- Glennmichael123 ([@glennmichael123](https://github.com/glennmichael123))

## v0.1.2...main

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.1.2...main)

### 🏡 Chore (v0.1.2...main)

- Wip ([4fe0dc8](https://github.com/stacksjs/ts-maps/commit/4fe0dc8))
- Wip ([e81434e](https://github.com/stacksjs/ts-maps/commit/e81434e))
- Wip ([c6f2e6d](https://github.com/stacksjs/ts-maps/commit/c6f2e6d))
- Wip ([a982f76](https://github.com/stacksjs/ts-maps/commit/a982f76))
- Wip ([8c164a4](https://github.com/stacksjs/ts-maps/commit/8c164a4))
- Wip ([ba57a22](https://github.com/stacksjs/ts-maps/commit/ba57a22))
- Wip ([01ca3b0](https://github.com/stacksjs/ts-maps/commit/01ca3b0))

### ❤️ Contributors (v0.1.2...main)

- Glennmichael123 ([@glennmichael123](https://github.com/glennmichael123))

## v0.1.1...main

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.1.1...main)

### 🏡 Chore (v0.1.1...main)

- Wip ([f7c0e2d](https://github.com/stacksjs/ts-maps/commit/f7c0e2d))
- Wip ([dbf0e4b](https://github.com/stacksjs/ts-maps/commit/dbf0e4b))
- Wip ([7a9c774](https://github.com/stacksjs/ts-maps/commit/7a9c774))
- Wip ([f581b23](https://github.com/stacksjs/ts-maps/commit/f581b23))
- Wip ([8a5d334](https://github.com/stacksjs/ts-maps/commit/8a5d334))
- Wip ([af8ae39](https://github.com/stacksjs/ts-maps/commit/af8ae39))
- Wip ([64a8ad0](https://github.com/stacksjs/ts-maps/commit/64a8ad0))
- Wip ([05e1d71](https://github.com/stacksjs/ts-maps/commit/05e1d71))
- Wip ([89ccd8b](https://github.com/stacksjs/ts-maps/commit/89ccd8b))
- Wip ([cbab5b5](https://github.com/stacksjs/ts-maps/commit/cbab5b5))
- Wip ([0e21726](https://github.com/stacksjs/ts-maps/commit/0e21726))

### ❤️ Contributors (v0.1.1...main)

- Glennmichael123 ([@glennmichael123](https://github.com/glennmichael123))

## v0.1.0...main

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.1.0...main)

### 🏡 Chore (v0.1.0...main)

- Wip ([9454b24](https://github.com/stacksjs/ts-maps/commit/9454b24))
- Wip ([d4fd023](https://github.com/stacksjs/ts-maps/commit/d4fd023))

### ❤️ Contributors (v0.1.0...main)

- Chris ([@chrisbbreuer](https://github.com/chrisbbreuer))

## v0.0.5...main

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.0.5...main)

### 🩹 Fixes (v0.0.5...main)

- Hide tooltip via prevent default ([9ab3663](https://github.com/stacksjs/ts-maps/commit/9ab3663))
- Marker issue ([e8434f4](https://github.com/stacksjs/ts-maps/commit/e8434f4))
- Marker issue ([f4a0b21](https://github.com/stacksjs/ts-maps/commit/f4a0b21))

### 🏡 Chore (v0.0.5...main)

- Docs improvements ([2484e6a](https://github.com/stacksjs/ts-maps/commit/2484e6a))
- Improve readme ([29e8bc5](https://github.com/stacksjs/ts-maps/commit/29e8bc5))
- More docs improvement ([544671b](https://github.com/stacksjs/ts-maps/commit/544671b))
- More docs improvements ([029184b](https://github.com/stacksjs/ts-maps/commit/029184b))
- Wip marker issue ([180f98e](https://github.com/stacksjs/ts-maps/commit/180f98e))
- Wip ([8d2c413](https://github.com/stacksjs/ts-maps/commit/8d2c413))
- Wip ([d17b1b5](https://github.com/stacksjs/ts-maps/commit/d17b1b5))
- Wip ([794b0de](https://github.com/stacksjs/ts-maps/commit/794b0de))
- Wip ([3dd28a7](https://github.com/stacksjs/ts-maps/commit/3dd28a7))
- Wip ([3c347fe](https://github.com/stacksjs/ts-maps/commit/3c347fe))
- Wip ([83bfbaa](https://github.com/stacksjs/ts-maps/commit/83bfbaa))
- Wip ([6cf5bcc](https://github.com/stacksjs/ts-maps/commit/6cf5bcc))
- Wip ([f3f5bd9](https://github.com/stacksjs/ts-maps/commit/f3f5bd9))
- Readme enhances ([2b412ea](https://github.com/stacksjs/ts-maps/commit/2b412ea))
- Enhance readme ([9585f25](https://github.com/stacksjs/ts-maps/commit/9585f25))
- Readme enhance ([9d810b1](https://github.com/stacksjs/ts-maps/commit/9d810b1))
- Enhance vue package ([c8090c5](https://github.com/stacksjs/ts-maps/commit/c8090c5))
- Lint fix ([d32fe5e](https://github.com/stacksjs/ts-maps/commit/d32fe5e))
- React package wip ([694f7d3](https://github.com/stacksjs/ts-maps/commit/694f7d3))
- Wip ([f80b334](https://github.com/stacksjs/ts-maps/commit/f80b334))
- Wip ([733e517](https://github.com/stacksjs/ts-maps/commit/733e517))
- Wip ([7a53390](https://github.com/stacksjs/ts-maps/commit/7a53390))
- Readme ([4d71ae0](https://github.com/stacksjs/ts-maps/commit/4d71ae0))
- Remove playground ([3a27c98](https://github.com/stacksjs/ts-maps/commit/3a27c98))
- Add api reference ([48b9381](https://github.com/stacksjs/ts-maps/commit/48b9381))
- Add stargazers ([301a16e](https://github.com/stacksjs/ts-maps/commit/301a16e))
- More docs improvements ([6b83ee9](https://github.com/stacksjs/ts-maps/commit/6b83ee9))
- Improve ts-maps docs ([63fdba3](https://github.com/stacksjs/ts-maps/commit/63fdba3))
- Enhance sponsors ([e04ed15](https://github.com/stacksjs/ts-maps/commit/e04ed15))
- Wip ([edeb97e](https://github.com/stacksjs/ts-maps/commit/edeb97e))
- Wip ([5244894](https://github.com/stacksjs/ts-maps/commit/5244894))
- Wip ([71d4c8d](https://github.com/stacksjs/ts-maps/commit/71d4c8d))
- Wip ([0e4092f](https://github.com/stacksjs/ts-maps/commit/0e4092f))
- Wip ([7a13d91](https://github.com/stacksjs/ts-maps/commit/7a13d91))
- Wip ([5b3b3e9](https://github.com/stacksjs/ts-maps/commit/5b3b3e9))
- Wip ([228b313](https://github.com/stacksjs/ts-maps/commit/228b313))
- Wip ([5f6d8dd](https://github.com/stacksjs/ts-maps/commit/5f6d8dd))
- Wip ([50da683](https://github.com/stacksjs/ts-maps/commit/50da683))
- Wip ([1caa655](https://github.com/stacksjs/ts-maps/commit/1caa655))
- Restore release ([59ec78e](https://github.com/stacksjs/ts-maps/commit/59ec78e))
- Wip ([88a109d](https://github.com/stacksjs/ts-maps/commit/88a109d))
- Wip ([c339e82](https://github.com/stacksjs/ts-maps/commit/c339e82))
- Wip ([35651b7](https://github.com/stacksjs/ts-maps/commit/35651b7))
- Wip ([e53e7b3](https://github.com/stacksjs/ts-maps/commit/e53e7b3))

### ❤️ Contributors (v0.0.5...main)

- Chris ([@chrisbbreuer](https://github.com/chrisbbreuer))
- Glennmichael123 ([@glennmichael123](https://github.com/glennmichael123))
- Cab-mikee ([@cab-mikee](https://github.com/cab-mikee))

## v0.0.4...main

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.0.4...main)

### 🏡 Chore (v0.0.4...main)

- Wip ([a92b1ae](https://github.com/stacksjs/ts-maps/commit/a92b1ae))

### ❤️ Contributors (v0.0.4...main)

- Chris ([@chrisbbreuer](https://github.com/chrisbbreuer))

## v0.0.3...main

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.0.3...main)

### 🏡 Chore (v0.0.3...main)

- Wip ([0b0339c](https://github.com/stacksjs/ts-maps/commit/0b0339c))

### ❤️ Contributors (v0.0.3...main)

- Chris ([@chrisbbreuer](https://github.com/chrisbbreuer))

## v0.0.2...main

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.0.2...main)

### 🏡 Chore (v0.0.2...main)

- Wip ([1f30108](https://github.com/stacksjs/ts-maps/commit/1f30108))

### ❤️ Contributors (v0.0.2...main)

- Chris ([@chrisbbreuer](https://github.com/chrisbbreuer))

## v0.0.1...main

[compare changes](https://github.com/stacksjs/ts-maps/compare/v0.0.1...main)

### 🏡 Chore (v0.0.1...main)

- Wip ([a39d4eb](https://github.com/stacksjs/ts-maps/commit/a39d4eb))

### ❤️ Contributors (v0.0.1...main)

- Chris ([@chrisbbreuer](https://github.com/chrisbbreuer))

## ...main

### 🏡 Chore (...main)

- Initial commit ([2cd2c50](https://github.com/stacksjs/post/commit/2cd2c50))
- Wip ([9de05f9](https://github.com/stacksjs/post/commit/9de05f9))
- Wip ([da46e1c](https://github.com/stacksjs/post/commit/da46e1c))
- Wip ([2da8e2f](https://github.com/stacksjs/post/commit/2da8e2f))
- Wip ([ae13c71](https://github.com/stacksjs/post/commit/ae13c71))
- Wip ([1218687](https://github.com/stacksjs/post/commit/1218687))
- Wip ([3ef2901](https://github.com/stacksjs/post/commit/3ef2901))
- Wip ([7986d40](https://github.com/stacksjs/post/commit/7986d40))
- Wip ([bd084a2](https://github.com/stacksjs/post/commit/bd084a2))
- Wip ([29ae778](https://github.com/stacksjs/post/commit/29ae778))
- Wip ([63d320d](https://github.com/stacksjs/post/commit/63d320d))
- Wip ([bf04469](https://github.com/stacksjs/post/commit/bf04469))
- Lint ([6cec102](https://github.com/stacksjs/post/commit/6cec102))
- Wip ([e893c87](https://github.com/stacksjs/post/commit/e893c87))
- Wip ([035f220](https://github.com/stacksjs/post/commit/035f220))

### ❤️ Contributors (...main)

- Chris ([@chrisbbreuer](https://github.com/chrisbbreuer))

## v0.9.1...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.9.1...main)

### 🚀 Enhancements (v0.9.1...main)

- Add start option ([6ce8217](https://github.com/stacksjs/rpx/commit/6ce8217))
- **ci:** Add `publish-commit` workflow ([ac87fba](https://github.com/stacksjs/rpx/commit/ac87fba))

### 📖 Documentation (v0.9.1...main)

- Update unocss ([374424a](https://github.com/stacksjs/rpx/commit/374424a))
- Add analytics ([6ee18ef](https://github.com/stacksjs/rpx/commit/6ee18ef))
- Update intro, usage and install ([847c33e](https://github.com/stacksjs/rpx/commit/847c33e))
- Enhance install docs ([8a1415a](https://github.com/stacksjs/rpx/commit/8a1415a))
- Enhance docs context ([3475b27](https://github.com/stacksjs/rpx/commit/3475b27))
- Enhance docs config ([0f95a37](https://github.com/stacksjs/rpx/commit/0f95a37))
- Improve docs config ([040ab86](https://github.com/stacksjs/rpx/commit/040ab86))
- Update install section ([ed08896](https://github.com/stacksjs/rpx/commit/ed08896))
- Add doc blocks ([401f2df](https://github.com/stacksjs/rpx/commit/401f2df))
- Adjust keywords ([33962ae](https://github.com/stacksjs/rpx/commit/33962ae))
- Adjust code theme ([3e8244e](https://github.com/stacksjs/rpx/commit/3e8244e))
- Improve showcase ([1340e58](https://github.com/stacksjs/rpx/commit/1340e58))
- Improve showcase ([6c5566e](https://github.com/stacksjs/rpx/commit/6c5566e))
- Improve sponsor docs ([c872a22](https://github.com/stacksjs/rpx/commit/c872a22))
- Adjust title ([f001b98](https://github.com/stacksjs/rpx/commit/f001b98))

### 🏡 Chore (v0.9.1...main)

- Enhance team css ([4680bf8](https://github.com/stacksjs/rpx/commit/4680bf8))
- Enahnce css ([2252a82](https://github.com/stacksjs/rpx/commit/2252a82))
- Enhance team description ([bc85d49](https://github.com/stacksjs/rpx/commit/bc85d49))
- Minor updates ([53d4957](https://github.com/stacksjs/rpx/commit/53d4957))
- Update readme ([7092c72](https://github.com/stacksjs/rpx/commit/7092c72))
- Add bunfig ([eb129dd](https://github.com/stacksjs/rpx/commit/eb129dd))
- Revert unconfig ([7ae9314](https://github.com/stacksjs/rpx/commit/7ae9314))
- Adjust renovate config ([fc109ec](https://github.com/stacksjs/rpx/commit/fc109ec))
- Update eslint ([87d9090](https://github.com/stacksjs/rpx/commit/87d9090))
- Improve sponsor.md ([771089a](https://github.com/stacksjs/rpx/commit/771089a))
- Add dev deps ([b7599ea](https://github.com/stacksjs/rpx/commit/b7599ea))
- Lint ([db1f1de](https://github.com/stacksjs/rpx/commit/db1f1de))
- Adjust lockfile name ([54dc1d2](https://github.com/stacksjs/rpx/commit/54dc1d2))
- Update bun ([b564405](https://github.com/stacksjs/rpx/commit/b564405))
- Improve ctrl c exit handling ([22acca6](https://github.com/stacksjs/rpx/commit/22acca6))
- Update eslint config ([a9c0a78](https://github.com/stacksjs/rpx/commit/a9c0a78))

### ❤️ Contributors (v0.9.1...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))
- Cab-mikee ([@cab-mikee](http://github.com/cab-mikee))

## v0.9.0...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.9.0...main)

### 🏡 Chore (v0.9.0...main)

- Update bun version ([13d6955](https://github.com/stacksjs/rpx/commit/13d6955))
- Improve node support ([bba6f59](https://github.com/stacksjs/rpx/commit/bba6f59))
- Remove include option ([631c382](https://github.com/stacksjs/rpx/commit/631c382))
- Lint ([67d36c8](https://github.com/stacksjs/rpx/commit/67d36c8))

### ❤️ Contributors (v0.9.0...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.8.1...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.8.1...main)

### 🩹 Fixes (v0.8.1...main)

- Properly utilize cleanup ([2128973](https://github.com/stacksjs/rpx/commit/2128973))

### 🏡 Chore (v0.8.1...main)

- Config changes ([51d56d2](https://github.com/stacksjs/rpx/commit/51d56d2))
- Minor adjustments ([5d81278](https://github.com/stacksjs/rpx/commit/5d81278))
- Update tlsx ([31581b8](https://github.com/stacksjs/rpx/commit/31581b8))

### ❤️ Contributors (v0.8.1...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))
- Cab-mikee ([@cab-mikee](http://github.com/cab-mikee))

## v0.8.0...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.8.0...main)

### 🏡 Chore (v0.8.0...main)

- Update eslint ([ac666c7](https://github.com/stacksjs/rpx/commit/ac666c7))
- Enhance docs ([05f937b](https://github.com/stacksjs/rpx/commit/05f937b))
- Enhance docs ([ce6ee4b](https://github.com/stacksjs/rpx/commit/ce6ee4b))
- Added iconify-json/carbon ([5fe085d](https://github.com/stacksjs/rpx/commit/5fe085d))
- Change unocss version ([c9d2481](https://github.com/stacksjs/rpx/commit/c9d2481))
- Enhance contributor content ([1a80f1f](https://github.com/stacksjs/rpx/commit/1a80f1f))
- Readme and lint  changes ([b91147d](https://github.com/stacksjs/rpx/commit/b91147d))
- Enhance config ([0892893](https://github.com/stacksjs/rpx/commit/0892893))
- Add bun lock text file ([f3a4fc9](https://github.com/stacksjs/rpx/commit/f3a4fc9))
- Build for node ([303473b](https://github.com/stacksjs/rpx/commit/303473b))
- Use only dev deps ([d1b7c9d](https://github.com/stacksjs/rpx/commit/d1b7c9d))
- Lint ([4b6b191](https://github.com/stacksjs/rpx/commit/4b6b191))

### ❤️ Contributors (v0.8.0...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))
- Cab-mikee ([@cab-mikee](http://github.com/cab-mikee))

## v0.7.1...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.7.1...main)

### 🚀 Enhancements (v0.7.1...main)

- Allow for cleaning up certificates ([a22b7d7](https://github.com/stacksjs/rpx/commit/a22b7d7))

### 🏡 Chore (v0.7.1...main)

- Update bun ([434a163](https://github.com/stacksjs/rpx/commit/434a163))

### ❤️ Contributors (v0.7.1...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.7.0...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.7.0...main)

### 🩹 Fixes (v0.7.0...main)

- Properly pass vitePluginUsage ([f5b520b](https://github.com/stacksjs/rpx/commit/f5b520b))

### ❤️ Contributors (v0.7.0...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.6.5...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.6.5...main)

### 🚀 Enhancements (v0.6.5...main)

- Allow for vite plugin usage ([64d7852](https://github.com/stacksjs/rpx/commit/64d7852))

### 🏡 Chore (v0.6.5...main)

- Docs updates ([5672ee8](https://github.com/stacksjs/rpx/commit/5672ee8))
- Docs updates ([79ce3c6](https://github.com/stacksjs/rpx/commit/79ce3c6))
- Add default docs theme ([eadc187](https://github.com/stacksjs/rpx/commit/eadc187))
- Wip ([a8566e0](https://github.com/stacksjs/rpx/commit/a8566e0))

### ❤️ Contributors (v0.6.5...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.6.4...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.6.4...main)

### 🏡 Chore (v0.6.4...main)

- Update tlsx ([b5f1fc8](https://github.com/stacksjs/rpx/commit/b5f1fc8))

### ❤️ Contributors (v0.6.4...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.6.3...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.6.3...main)

### 🏡 Chore (v0.6.3...main)

- Remove ununsed import ([3facd5f](https://github.com/stacksjs/rpx/commit/3facd5f))

### ❤️ Contributors (v0.6.3...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.6.2...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.6.2...main)

### 🩹 Fixes (v0.6.2...main)

- Paths after splitting ([bb64b43](https://github.com/stacksjs/rpx/commit/bb64b43))

### ❤️ Contributors (v0.6.2...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.6.1...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.6.1...main)

### 🏡 Chore (v0.6.1...main)

- Add splitting to build ([e74cdaf](https://github.com/stacksjs/rpx/commit/e74cdaf))

### ❤️ Contributors (v0.6.1...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.6.0...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.6.0...main)

### 🏡 Chore (v0.6.0...main)

- Update readme examples ([4284e7e](https://github.com/stacksjs/rpx/commit/4284e7e))
- Minify build ([a00f9e6](https://github.com/stacksjs/rpx/commit/a00f9e6))
- Add bun options ([96bbef6](https://github.com/stacksjs/rpx/commit/96bbef6))

### ❤️ Contributors (v0.6.0...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.5.1...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.5.1...main)

### 🚀 Enhancements (v0.5.1...main)

- Add cleanUrls option ([52ab5f8](https://github.com/stacksjs/rpx/commit/52ab5f8))

### 🏡 Chore (v0.5.1...main)

- Add eslint comments ([cd13a99](https://github.com/stacksjs/rpx/commit/cd13a99))

### ❤️ Contributors (v0.5.1...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.5.0...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.5.0...main)

### 🏡 Chore (v0.5.0...main)

- Move some functionality to utils ([5d1effc](https://github.com/stacksjs/rpx/commit/5d1effc))
- Adjust sudo handling ([dd194be](https://github.com/stacksjs/rpx/commit/dd194be))

### ❤️ Contributors (v0.5.0...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.4.1...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.4.1...main)

### 🏡 Chore (v0.4.1...main)

- Wip ([022f58e](https://github.com/stacksjs/rpx/commit/022f58e))
- Several improvements ([1e6266c](https://github.com/stacksjs/rpx/commit/1e6266c))

### ❤️ Contributors (v0.4.1...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.4.0...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.4.0...main)

### 🏡 Chore (v0.4.0...main)

- Update readme ([08e61e8](https://github.com/stacksjs/rpx/commit/08e61e8))
- Ensure verbose is configurable ([0c2bb22](https://github.com/stacksjs/rpx/commit/0c2bb22))
- Add default export ([c064d8d](https://github.com/stacksjs/rpx/commit/c064d8d))
- Ensure verbose is false by default ([ee341b2](https://github.com/stacksjs/rpx/commit/ee341b2))

### ❤️ Contributors (v0.4.0...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.3.1...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.3.1...main)

### 🚀 Enhancements (v0.3.1...main)

- Ensure multiple proxies work ([7420091](https://github.com/stacksjs/rpx/commit/7420091))

### 🩹 Fixes (v0.3.1...main)

- Ensure /etc/hosts is cleaned if configured ([501027c](https://github.com/stacksjs/rpx/commit/501027c))

### 🏡 Chore (v0.3.1...main)

- Several updates ([b519c5b](https://github.com/stacksjs/rpx/commit/b519c5b))
- Lint ([c47d212](https://github.com/stacksjs/rpx/commit/c47d212))

### ❤️ Contributors (v0.3.1...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.3.0...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.3.0...main)

### 🏡 Chore (v0.3.0...main)

- Adjust readme ([8fd4f68](https://github.com/stacksjs/rpx/commit/8fd4f68))
- Some cleanup ([d8bf326](https://github.com/stacksjs/rpx/commit/d8bf326))

### ❤️ Contributors (v0.3.0...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.2.0...main

[compare changes](https://github.com/stacksjs/rpx/compare/v0.2.0...main)

### 🚀 Enhancements (v0.2.0...main)

- /etc/hosts management ([53c930f](https://github.com/stacksjs/rpx/commit/53c930f))

### 🏡 Chore (v0.2.0...main)

- Update tlsx ([562613d](https://github.com/stacksjs/rpx/commit/562613d))
- Improve httpsConfig handling ([5d62350](https://github.com/stacksjs/rpx/commit/5d62350))

### ❤️ Contributors (v0.2.0...main)

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.1.1...main (rpx)

[compare changes](https://github.com/stacksjs/rpx/compare/v0.1.1...main)

### 🚀 Enhancements (v0.1.1...main)

- Allow for `https` boolean ([6153960](https://github.com/stacksjs/rpx/commit/6153960))

### 🏡 Chore (v0.1.1...main) #2

- Export cleanup ([5565a04](https://github.com/stacksjs/rpx/commit/5565a04))
- Reset tests ([a758d40](https://github.com/stacksjs/rpx/commit/a758d40))
- Update readme ([10bdade](https://github.com/stacksjs/rpx/commit/10bdade))

### ❤️ Contributors (v0.1.1...main) #2

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.1.0...main (rpx)

[compare changes](https://github.com/stacksjs/rpx/compare/v0.1.0...main)

### 🚀 Enhancements (v0.1.0...main)

- Attach binaries ([a2453d1](https://github.com/stacksjs/rpx/commit/a2453d1))
- Auto generate ssl certs ([7f50167](https://github.com/stacksjs/rpx/commit/7f50167))

### 🏡 Chore (v0.1.0...main) #2

- Adjust lint:fix ([bfb06a4](https://github.com/stacksjs/rpx/commit/bfb06a4))
- Add stacks/biome-config ([553492b](https://github.com/stacksjs/rpx/commit/553492b))
- Add test to handle whether port 80 is in use ([b0c494c](https://github.com/stacksjs/rpx/commit/b0c494c))
- Adjust readme ([92e5fa2](https://github.com/stacksjs/rpx/commit/92e5fa2))
- Adjust cover ([d1fcac8](https://github.com/stacksjs/rpx/commit/d1fcac8))
- Adjust readme ([ecd9b5c](https://github.com/stacksjs/rpx/commit/ecd9b5c))
- Wip ([2ab3250](https://github.com/stacksjs/rpx/commit/2ab3250))
- Several improvements ([f33d379](https://github.com/stacksjs/rpx/commit/f33d379))
- Housekeeping ([1cdf696](https://github.com/stacksjs/rpx/commit/1cdf696))
- Core refactor ([8996c0c](https://github.com/stacksjs/rpx/commit/8996c0c))
- Get https to work ([4782f43](https://github.com/stacksjs/rpx/commit/4782f43))
- Resolve type errors ([4e30d5d](https://github.com/stacksjs/rpx/commit/4e30d5d))
- Lint ([1529f60](https://github.com/stacksjs/rpx/commit/1529f60))
- Adjust vscode settings ([c095ad1](https://github.com/stacksjs/rpx/commit/c095ad1))

### ❤️ Contributors (v0.1.0...main) #2

- Chris ([@chrisbbreuer](http://github.com/chrisbbreuer))

## v0.0.1...main (rpx)

[compare changes](https://github.com/stacksjs/rpx/compare/v0.0.1...main)

### 🏡 Chore (v0.0.1...main) #2

- Wip ([c5e31d5](https://github.com/stacksjs/rpx/commit/c5e31d5))
- Wip ([6020df1](https://github.com/stacksjs/rpx/commit/6020df1))
- Wip ([be3dde1](https://github.com/stacksjs/rpx/commit/be3dde1))
- Wip ([e9e0feb](https://github.com/stacksjs/rpx/commit/e9e0feb))
- Wip ([383854c](https://github.com/stacksjs/rpx/commit/383854c))
- Wip ([363445b](https://github.com/stacksjs/rpx/commit/363445b))
- Add `rp` ([beced3c](https://github.com/stacksjs/rpx/commit/beced3c))
- Wip ([99cf0df](https://github.com/stacksjs/rpx/commit/99cf0df))
- Wip ([c9341a4](https://github.com/stacksjs/rpx/commit/c9341a4))
- Use `bun publish` ([6f6ae9d](https://github.com/stacksjs/rpx/commit/6f6ae9d))
- Add tests ([da19c51](https://github.com/stacksjs/rpx/commit/da19c51))
- Ignore docs cache ([81f2296](https://github.com/stacksjs/rpx/commit/81f2296))
- Use bunx ([ec65717](https://github.com/stacksjs/rpx/commit/ec65717))
- Adjust examples ([d4745fc](https://github.com/stacksjs/rpx/commit/d4745fc))
- Adjust build process ([1e5c63c](https://github.com/stacksjs/rpx/commit/1e5c63c))
- Remove postcompile ([52a9bc6](https://github.com/stacksjs/rpx/commit/52a9bc6))
- Remove lint:fix-unsafe ([91ad947](https://github.com/stacksjs/rpx/commit/91ad947))

### ❤️ Contributors (v0.0.1...main) #2

- [Chris](https://github.com/chrisbbreuer)

## ...main (rpx)

### 🏡 Chore (...main) #2

- Initial commit ([beb4d96](https://github.com/stacksjs/rpx/commit/beb4d96))
- Wip ([8e3fce6](https://github.com/stacksjs/rpx/commit/8e3fce6))
- Wip ([bbb6783](https://github.com/stacksjs/rpx/commit/bbb6783))
- Wip ([2cfb363](https://github.com/stacksjs/rpx/commit/2cfb363))
- Wip ([6bb85ac](https://github.com/stacksjs/rpx/commit/6bb85ac))
- Wip ([602c9e1](https://github.com/stacksjs/rpx/commit/602c9e1))
- Wip ([5986105](https://github.com/stacksjs/rpx/commit/5986105))
- Wip ([c2bfec6](https://github.com/stacksjs/rpx/commit/c2bfec6))
- Wip ([454dd58](https://github.com/stacksjs/rpx/commit/454dd58))
- Wip ([b55ae41](https://github.com/stacksjs/rpx/commit/b55ae41))
- Wip ([e2f1350](https://github.com/stacksjs/rpx/commit/e2f1350))
- Wip ([61b2aa5](https://github.com/stacksjs/rpx/commit/61b2aa5))
- Wip ([a80283b](https://github.com/stacksjs/rpx/commit/a80283b))
- Wip ([97b9b16](https://github.com/stacksjs/rpx/commit/97b9b16))
- Wip ([fc8d633](https://github.com/stacksjs/rpx/commit/fc8d633))
- Wip ([e924f9c](https://github.com/stacksjs/rpx/commit/e924f9c))
- Wip ([249e8fa](https://github.com/stacksjs/rpx/commit/249e8fa))
- Wip ([1045bb1](https://github.com/stacksjs/rpx/commit/1045bb1))
- Wip ([c0a8bad](https://github.com/stacksjs/rpx/commit/c0a8bad))
- Wip ([f28b118](https://github.com/stacksjs/rpx/commit/f28b118))
- Wip ([712a5bf](https://github.com/stacksjs/rpx/commit/712a5bf))
- Wip ([2786e8d](https://github.com/stacksjs/rpx/commit/2786e8d))
- Wip ([1290366](https://github.com/stacksjs/rpx/commit/1290366))
- Wip ([030a8b7](https://github.com/stacksjs/rpx/commit/030a8b7))
- Wip ([2116f75](https://github.com/stacksjs/rpx/commit/2116f75))
- Wip ([5352f7a](https://github.com/stacksjs/rpx/commit/5352f7a))
- Wip ([1b99dd0](https://github.com/stacksjs/rpx/commit/1b99dd0))

### ❤️ Contributors (...main) #2

- [Chris](https://github.com/chrisbbreuer)
