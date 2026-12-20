import type { EasingFunction } from '../dom/Animation'
import Browser from '../core/Browser'
import * as Util from '../core/Util'
import * as DomEvent from '../dom/DomEvent'
import * as PointerEvents from '../dom/DomEvent.PointerEvents'
import * as DomUtil from '../dom/DomUtil'
import { Evented } from '../core/Events'
import { Animation } from '../dom/Animation'
import { easeInOutCubic, easeSmooth } from '../dom/easing'
import { PosAnimation } from '../dom/PosAnimation'
import { EPSG3857 } from '../geo/crs/EPSG3857'
import { LatLng } from '../geo/LatLng'
import { LatLngBounds } from '../geo/LatLngBounds'
import { Bounds } from '../geometry/Bounds'
import { Point } from '../geometry/Point'
import type { GlobeCamera } from './GlobeView'
import { GlobeView, globeProject, globeRadius, globeUnproject } from './GlobeView'
import { Style } from './Style'
import type { LayerSpecification, RasterLayerSpecification, SourceSpecification, Style as StyleSpec } from '../style-spec/types'
import { diffStyles } from '../style-spec/diff'
import type { OfflineMaps } from '../offline/OfflineMaps'
import type { RequestHeaders, RequestTransformFunction, ResourceType } from './transformRequest'
import type { Control } from '../control/Control'
import { activeOfflineMaps, existingOfflineMaps, offlineFetch, offlineMaps } from '../offline/OfflineMaps'
import { resolveStyleSources, tileJSONSources } from '../styles/tilejson'
import { composeTransform, mergeRequestHeaders, needsFetch, requestInitFor, styleRequestHeaders, transformingFetch, transformRequestFor } from './transformRequest'
import type { Layer } from '../layer/Layer'
import { GeoJSONClusterSource } from '../layer/GeoJSONClusterSource'
import { clusterTileSource, GeoJSONTileSource } from '../layer/GeoJSONTileSource'
import { HeatmapLayer } from '../layer/HeatmapLayer'
import { hillshadeShading, RasterDEMLayer } from '../layer/tile/RasterDEMLayer'
import { StyleRasterLayer } from '../layer/tile/StyleRasterLayer'
import { VectorTileMapLayer } from '../layer/tile/VectorTileMapLayer'
import { evaluate as evaluateStyleExpression } from '../style-spec/expressions'
import { resolveFontStack } from '../symbols/GlyphAtlas'

const EMPTY_FEATURE_STATE: Record<string, unknown> = Object.freeze({})
import { GlyphSource } from '../symbols/loadGlyphs'
import { addSpriteToAtlas, loadSprite } from '../symbols/loadSprite'
import { heatmapGradient, heatmapPoints, heatmapWeightKey } from './heatmapStyle'
import { TerrainSource } from '../geo/TerrainSource'
import type { WebGLTileRenderer } from '../renderer/webgl/WebGLTileRenderer'
import { TerrainView } from './TerrainView'
import { attachHQIntegrations } from './hqIntegrations'
import type { HQIntegrations, HQTelemetry } from './hqIntegrations'

/**
 * Visibility ceiling for a layer built from a style source.
 *
 * Above any zoom a map is usable at, so the source's own `maxNativeZoom`
 * decides where overzooming starts and nothing hides the layer prematurely.
 */
const STYLE_LAYER_MAX_ZOOM = 24
const UPRIGHT_PANES = new Set(['buildingPane', 'symbolPane', 'markerPane', 'popupPane', 'tooltipPane'])

export interface MapOptions {
  integrations?: HQIntegrations | false
  /**
   * Change the requests the map makes for its resources: tiles, glyphs,
   * sprites, TileJSON and the style. Return `{ url, headers?, credentials? }`
   * to add a key header, send cookies or rewrite the URL; return nothing to
   * leave a request alone. Caches and downloaded maps are keyed on the URL
   * before the hook. `setTransformRequest` changes it later.
   */
  transformRequest?: RequestTransformFunction
  /**
   * Headers to add to resource requests by URL prefix, as plain data:
   * `{ 'https://tiles.mapshq.org/': { 'X-MapsHQ-Key': key } }`. Applied under
   * what `transformRequest` returns. `setRequestHeaders` changes them later.
   */
  requestHeaders?: RequestHeaders
  crs?: any
  center?: any
  zoom?: number
  minZoom?: number
  maxZoom?: number
  layers?: any[]
  maxBounds?: any
  renderer?: any
  zoomAnimation?: boolean
  zoomAnimationThreshold?: number
  /**
  * Milliseconds for an animated zoom — the zoom buttons, a double-click, the
  * keyboard, or `setZoom` with animation. Default 320, eased out: quick to
  * respond, and settling rather than stopping.
  */
  zoomAnimationDuration?: number
  /**
  * Milliseconds to cross-fade the basemap when its style changes in place —
  * a light/dark theme switch, or any `setStyle` the map can apply as a diff.
  * The old picture fades out over the new one instead of the whole map
  * changing colour in a single frame. Default 300; 0 switches at once, as
  * does a reduced-motion preference.
  */
  styleTransition?: number
  fadeAnimation?: boolean
  markerZoomAnimation?: boolean
  transform3DLimit?: number
  /**
  * Initial bearing (rotation) of the map in degrees, in the range `[0, 360)`.
  * `0` = north up (default). `90` = east is up. Mirrors Mapbox GL JS's
  * `bearing` camera property.
  */
  bearing?: number
  /**
  * Initial pitch (camera tilt) of the map in degrees. `0` = looking straight
  * down (default). Positive values tilt the horizon toward the viewer.
  * Mirrors Mapbox GL JS's `pitch` camera property. Clamped to
  * `[minPitch, maxPitch]` on `setPitch()`.
  */
  pitch?: number
  /**
  * Maximum allowed pitch in degrees. Default 85, as in Apple Maps; past about
  * 72° the horizon comes into view and a sky is drawn above it.
  */
  maxPitch?: number
  /**
  * Minimum allowed pitch in degrees. Default 0.
  */
  minPitch?: number
  /**
  * Turn and tilt the map with a mouse: drag with the right button, or with
  * the left button while Alt (Option) is held. Sideways turns the map, up and
  * down tilts it. Default `true`. While it is on, a right-click on the map
  * does not open the browser's context menu; the map's own `contextmenu`
  * event still fires for a right-click that did not drag. See
  * `DragRotateHandler`.
  */
  dragRotate?: boolean
  /**
  * Whether the `dragRotate` gesture also tilts the map. Default `true`;
  * `false` leaves the pitch alone, so the drag only turns.
  */
  pitchWithRotate?: boolean
  /**
  * Forces the map's zoom level to always be a multiple of this. A value of
  * `0` (the default) means no snapping — zoom can take any fractional value,
  * which yields a continuous, Mapbox-style zoom experience for wheel and
  * pinch interactions. A value of `1` would restrict zoom to integer levels
  * (the classic Leaflet behavior).
  */
  zoomSnap?: number
  /**
  * Colour scheme for the map's own chrome — controls, popups, tooltips,
  * attribution and the pan background behind the tiles.
  *
  * `'light'` (default) and `'dark'` are explicit, because the right chrome
  * follows the *basemap being displayed* rather than the operating system: a
  * dark style on a machine set to light mode still needs dark controls, and
  * white cards over a near-black map glare. `'auto'` follows the page: an
  * explicit theme the host declares on `<html>` (`data-theme="dark|light"`,
  * `data-color-mode`, or a `dark` / `light` class, which is what most site
  * toggles write) and otherwise the OS `prefers-color-scheme`, tracking changes
  * to either.
  */
  theme?: 'light' | 'dark' | 'auto'
  /**
   * HTML attribute observed on `document.documentElement` when `theme` is
   * `'auto'`. Defaults to `'data-theme'`.
   */
  themeAttribute?: string
  /**
   * Optional callback invoked whenever the resolved dark mode state changes.
   */
  onThemeChange?: (dark: boolean) => void
  /**
  * The language the built-in controls speak: search, Offline Maps, the map
  * type picker, turn-by-turn and its voice. A control's own `locale` wins.
  * Default the browser's (`navigator.language`); English where a language
  * has no words.
  */
  locale?: string
  /**
  * A style to apply at construction — a `StyleSpec` object, a URL to one, or
  * one of the built-in presets from `styles`. Equivalent to calling
  * `setStyle()` immediately after the map is created.
  */
  style?: any
  /**
  * Controls how much the map's zoom level will change after a `zoomIn()`,
  * `zoomOut()`, pressing `+` or `-` on the keyboard, or using the zoom
  * controls. Values smaller than `1` (e.g. `0.5`) allow for greater granularity.
  */
  zoomDelta?: number
  /**
  * Pixels of wheel travel per zoom level. Lower zooms faster.
  *
  * A notched mouse wheel reports roughly 53px per notch in Chrome; the default
  * of `60` therefore puts one notch a little under a full level, which is what
  * every other slippy map does.
  */
  wheelPxPerZoomLevel?: number
  /**
  * Seconds for the camera to catch up with the wheel.
  *
  * The wheel sets a target zoom and the camera converges on it exponentially,
  * so this is a time constant rather than an animation duration: a gesture
  * that keeps going never waits for a previous step to finish. `0.13` is the
  * default; smaller is snappier, larger is floatier. See
  * `ScrollWheelZoomHandler`.
  */
  wheelSmoothing?: number
  /**
  * Deprecated. The scroll handler no longer waits for the wheel to stop before
  * it moves, so this has no effect; it is accepted so an existing config still
  * loads.
  */
  wheelDebounceTime?: number
  /**
  * Share gestures with the page the map sits in. A plain scroll wheel and a
  * one-finger swipe scroll the page; ⌘/Ctrl + scroll, a trackpad pinch and
  * two fingers move the map, and a short hint says so. For a map embedded
  * among other content — the Google Maps embed behaviour. Off by default;
  * pass an object to reword the hint. Ignored in fullscreen. See
  * `CooperativeGesturesHandler`.
  */
  cooperativeGestures?: boolean | { wheelHint?: string, touchHint?: string }
  trackResize?: boolean
  [key: string]: any
}

// Atmospheric fog settings. Applied by the WebGL renderer when present;
// ignored by the Canvas2D path. Mirrors the property naming used by Mapbox
// GL JS (`map.setFog(...)`) so existing muscle-memory transfers.
export interface FogOptions {
  color?: string
  'horizon-blend'?: number
  range?: [number, number]
  'high-color'?: string
  'star-intensity'?: number
  /** Round the globe: the colour of space. */
  'space-color'?: string
}

// Sky-layer settings. Same WebGL-only caveat as FogOptions.
export interface SkyOptions {
  'sky-color'?: string
  'horizon-color'?: string
  'fog-ground-blend'?: number
  'sun-position'?: [number, number]
  'sun-intensity'?: number
}

// Pluggable 3D layer contract. A `CustomLayerInterface` object can be handed
// to `map.addCustomLayer(...)`; the renderer will call `render()` each frame
// alongside the tile-layer draw calls with the current GL context and
// projection matrix. `onAdd` / `onRemove` bracket the layer's lifetime and
// are invoked only when a GL context is available.
export interface CustomLayerInterface {
  id: string
  type: 'custom'
  renderingMode?: '2d' | '3d'
  onAdd?: (map: Map, gl: WebGL2RenderingContext) => void
  onRemove?: (map: Map, gl: WebGL2RenderingContext) => void
  render: (gl: WebGL2RenderingContext, projectionMatrix: Float32Array) => void
}

// Terrain (3D DEM mesh warping) settings. The map keeps an in-memory
// `TerrainSource` populated from a raster-dem source; the WebGL renderer
// consumes it to build per-tile warped ground meshes. The API shape mirrors
// Mapbox GL JS's `setTerrain()` — `source` names a raster-dem source (added
// via `addSource()`), `exaggeration` scales vertical relief.
export interface TerrainOptions {
  /** Name of a raster-dem source previously added via `addSource`. */
  source: string
  /** Vertical exaggeration applied to elevation. Default `1`. */
  exaggeration?: number
}

export interface BindThemeOptions {
  /** Theme mode to apply. Defaults to `'auto'`. */
  theme?: 'light' | 'dark' | 'auto'
  /** Root HTML attribute observed in `'auto'` mode. Defaults to `'data-theme'`. */
  attribute?: string
  /** Optional callback invoked immediately and whenever resolved dark state changes. */
  onThemeChange?: (dark: boolean) => void
  /** Optional light and dark styles to swap via `setStyle()` whenever dark state changes. */
  styles?: { light: StyleSpec | string, dark: StyleSpec | string }
}

/** Whether the reader has asked the system for less motion. */
export function prefersReducedMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  }
  catch {
    return false
  }
}

// The central class of the API — used to create a map on a page and manipulate it.
export class Map extends Evented {
  static _pointerEvents: string[] = ['click', 'dblclick', 'pointerover', 'pointerout', 'contextmenu']

  // Runtime slots populated by initialize / hooks.
  declare options: MapOptions
  // Mixed in by control/Control.ts with `Map.include`; declared here so they
  // are on the type, not only on the prototype at runtime.
  declare addControl: (control: Control) => this
  declare removeControl: (control: Control) => this
  declare _handlers: any[]
  declare _layers: Record<number, any>
  declare _zoomBoundLayers: Record<number, any>
  _sizeChanged = true
  // Map rotation in degrees, normalized to `[0, 360)`. `0` = north up. Updated
  // via `setBearing()` / `rotateTo()`. Purely a viewport transform — does not
  // affect the underlying CRS projection. Populated in `initialize()` from
  // `options.bearing` (the class-field `declare` keeps `isolatedDeclarations`
  // happy without introducing a field initializer that would run AFTER
  // `Class.constructor` → `this.initialize()`).
  declare _bearing: number
  // Camera pitch (tilt) in degrees. `0` = looking straight down (default).
  // Clamped to `[minPitch, maxPitch]` on `setPitch()`. Populated in
  // `initialize()` from `options.pitch`. `declare`-only so the emitted
  // class field doesn't wipe the value set from `super()`.
  declare _pitch: number
  declare _container: HTMLElement & { _tsmap_id?: number }
  declare _containerId?: number
  // A plain record, not a Map: this module exports `Map` as an alias of Map
  // (see the bottom of the file), so `new globalThis.Map()` here builds a map of the
  // cartographic kind.
  declare _geoJSONSources?: Record<string, {
    index: any
    layer: any
    clustered: boolean
    /** A `heatmap` style layer over this source, fed the same data. */
    heatmap?: any
    /** The property a simple `["get", k]` weight reads, if that is what it is. */
    heatmapWeightKey?: string
  }>
  declare _styleLoadToken?: number
  // Sources and layers added while a style is still on its way (a URL, or
  // TileJSON sources being read), to carry onto it when it lands.
  declare _styleCarry?: Array<{ kind: 'source', id: string, spec: SourceSpecification } | { kind: 'layer', layer: LayerSpecification, before?: string }>
  declare _spriteToken?: number
  declare _glyphSource?: any
  /** The hook every resource request goes through. See `setTransformRequest`. */
  declare _transformRequest?: RequestTransformFunction
  /** Headers the current style carries in its metadata (`styles.mapshq({ key })`). */
  declare _styleRequestHeaders?: RequestHeaders
  // eslint-disable-next-line no-unused-vars
  declare _archiveFetcher?: (url: string, init: RequestInit) => Promise<Response>
  declare _theme?: 'light' | 'dark' | 'auto'
  declare _themeQuery?: MediaQueryList
  declare _themeQueryListener?: (event: MediaQueryListEvent) => void
  declare _themeObserver?: MutationObserver
  declare _hostBackground?: string
  declare _loaded?: boolean
  declare _zoom: number
  declare _lastCenter?: LatLng | null
  declare _pixelOrigin?: Point
  declare _mapPane: HTMLElement
  declare _panes: Record<string, HTMLElement>
  declare _paneRenderers: Record<string, any>
  declare _targets: Record<number, any>
  declare _fadeAnimated?: boolean
  declare _zoomAnimated?: boolean
  declare _animatingZoom?: boolean
  /** Where a script-driven zoom animation is heading, while one runs. */
  declare _zoomAnimTarget?: number
  declare _zoomAnimActive?: boolean
  declare _zoomRetargeting?: boolean
  /** The pitch and bearing the pane transforms currently show. */
  declare _appliedPitch?: number
  declare _appliedBearing?: number
  declare _appliedGroundCss?: string
  declare _appliedOriginCss?: string
  declare _animateToCenter?: LatLng
  declare _animateToZoom?: number
  declare _tempFireZoomEvent?: boolean
  // Legacy pan-only animation, used by `panBy`. Kept alongside `_camAnim`
  // for the classic tile-pan flow.
  declare _panAnim?: PosAnimation
  // Unified camera animation engine. Drives `flyTo`, `easeTo`, and animated
  // `rotateTo` / `pitchTo`. Created lazily on first use.
  declare _camAnim?: Animation
  declare _flyToFrame?: number
  declare _resizeRequest?: number | null
  declare _sizeTimer?: ReturnType<typeof setTimeout>
  declare _transitionEndTimer?: ReturnType<typeof setTimeout>
  declare _resizeObserver?: ResizeObserver
  declare _proxy?: HTMLElement
  declare _size?: Point
  declare _locateOptions?: any
  declare _locationWatchId?: number
  declare _layersMinZoom?: number
  declare _layersMaxZoom?: number
  declare _enforcingBounds?: boolean
  _initControlPos?: () => void
  _clearControlPos?: () => void
  declare _renderer?: any
  declare dragging?: any
  declare boxZoom?: any
  declare touchZoom?: any
  declare pinchZoom?: any
  declare doubleClickZoom?: any
  declare scrollWheelZoom?: any
  declare cooperativeGestures?: any
  declare keyboard?: any
  declare tapHold?: any
  declare touchRotate?: any
  declare touchPitch?: any
  declare dragRotate?: any
  declare _popup?: any
  declare _style?: Style
  declare _featureState?: globalThis.Map<string, Record<string, unknown>>
  // Layer-scoped DOM-event handlers registered via `map.on(type, layerId, fn)`.
  // Keyed by event type (e.g. `'click'`); each inner map maps the listener
  // back to its wrapping handler so `map.off(...)` can remove the right one.
  declare _layerHandlers?: globalThis.Map<string, Array<{
    layerId: string
    listener: (e: any) => void
    wrapped: (e: any) => void
    context?: any
  }>>
  // Atmospheric fog state. `null`/unset means no fog. Stored verbatim and
  // surfaced via `getFog()`; the renderer pulls it off when assembling frame
  // uniforms.
  declare _fog?: FogOptions | null
  // Sky-layer state. Same storage pattern as `_fog`.
  declare _sky?: SkyOptions | null
  // Registered custom 3D layers keyed by `layer.id`. `declare` keeps the field
  // type-only so it doesn't get re-initialised by the class-field semantics
  // after the base `Class` constructor runs (see class-field invariant).
  declare _customLayers?: globalThis.Map<string, CustomLayerInterface>
  // Active terrain configuration. `null` / undefined: the ground is flat.
  declare _terrain?: TerrainOptions | null
  // In-memory DEM tile cache: the heights the terrain is drawn from, and what
  // `queryTerrainElevation` answers with. Lazy-created on the first
  // `setTerrain()` call.
  declare _terrainSource?: TerrainSource
  // DOM overlay host for atmospheric effects (sky + fog). The overlay lives
  // inside the map's container and is driven entirely via inline CSS
  // gradients so it works identically on Canvas2D and WebGL backends.
  declare _atmosphereOverlay?: HTMLElement
  declare _atmosphereMemo?: { w: number, h: number, bg: string, opacity: string, display: string }
  declare _globeView?: GlobeView
  // Pending DEM fetches keyed by tile URL — used to debounce repeated
  // fetches for the same tile during camera movement.
  declare _terrainFetchInFlight?: globalThis.Map<string, Promise<void>>
  // DEM tiles the source has none of (the sea, past its edge), by `z/x/y`:
  // asked for once, not again every frame.
  declare _terrainMissing?: Set<string>
  // The raised ground, drawn in WebGL while terrain is on (TerrainView.ts).
  // Created with `setTerrain`; without WebGL it never draws and the map
  // stays flat.
  declare _terrainView?: TerrainView
  // The URL the style was loaded from, when it was — kept with a downloaded map.
  declare _styleUrl?: string
  declare _padding?: { top: number, bottom: number, left: number, right: number }

  initialize(id: string | HTMLElement, options?: MapOptions): void {
    options = Util.setOptions(this as any, options) as MapOptions

    this._handlers = []
    this._layers = {}
    this._zoomBoundLayers = {}
    this._sizeChanged = true
    this._recomposeRequests()
    this._bearing = typeof options.bearing === 'number'
    ? ((options.bearing % 360) + 360) % 360
    : 0
    this._pitch = typeof options.pitch === 'number'
    ? this._clampPitch(options.pitch)
    : 0

    this._initContainer(id)
    this._hqTelemetry = attachHQIntegrations(this, options.integrations)
    this._initLayout()
    this._initEvents()
    // The globe draws itself, where WebGL allows (GlobeView.ts).
    this._syncGlobeView()

    if (options.maxBounds)
    this.setMaxBounds(options.maxBounds)

    if (options.zoom !== undefined)
    this._zoom = this._limitZoom(options.zoom)

    if (options.center && options.zoom !== undefined)
    this.setView(new LatLng(options.center), options.zoom, { reset: true })

    if (this._bearing || this._pitch)
    this._applyCameraTransform()

    this.callInitHooks()

    this._zoomAnimated = this.options.zoomAnimation

    if (this._zoomAnimated)
    this._createAnimProxy()

    this._addLayers(this.options.layers)

    // Last, so the style's sources are added over a map that already has its
    // panes, view and layers in place.
    if (options.style !== undefined)
      this.setStyle(options.style)
  }

  setView(center: any, zoom?: number, options?: any): this {
    zoom = zoom === undefined ? this._zoom : this._limitZoom(zoom as number)
    center = this._limitCenter(new LatLng(center), zoom as number, this.options.maxBounds)
    options ??= {}

    const willAnimatedZoom = this._loaded && !options.reset && options !== true && this._zoom !== zoom
    // Keep an active animated zoom alive so `_animateZoomAround` can retarget
    // seamlessly without firing a spurious `zoomend` + `zoomstart` stutter.
    if (!willAnimatedZoom || !this._zoomAnimActive)
      this._stop()

    if (this._loaded && !options.reset && options !== true) {
      if (options.animate !== undefined) {
        options.zoom = { animate: options.animate, ...options.zoom }
        options.pan = { animate: options.animate, duration: options.duration, ...options.pan }
      }

      const moved = this._zoom !== zoom
      ? this._tryAnimatedZoom && this._tryAnimatedZoom(center, zoom as number, options.zoom)
      : this._tryAnimatedPan(center, options.pan)

      if (moved) {
        clearTimeout(this._sizeTimer as any)
        return this
      }
    }

    if (this._zoomAnimActive)
      this._stop()
    this._resetView(center, zoom as number, options.pan?.noMoveStart)
    return this
  }

  setZoom(zoom: number, options?: any): this {
    if (!this._loaded) {
      this._zoom = zoom
      return this
    }
    return this.setView(this.getCenter(), zoom, { zoom: options })
  }

  // Counted from where a running zoom is heading rather than where it has got
  // to, so pressing + three times quickly goes three levels, not two and a
  // bit.
  zoomIn(delta?: number, options?: any): this {
    delta ??= this.options.zoomDelta
    return this.setZoom((this._zoomAnimTarget ?? this._zoom) + (delta as number), options)
  }

  zoomOut(delta?: number, options?: any): this {
    delta ??= this.options.zoomDelta
    return this.setZoom((this._zoomAnimTarget ?? this._zoom) - (delta as number), options)
  }

  setZoomAround(latlng: any, zoom: number, options?: any): this {
    const scale = this.getZoomScale(zoom)
    const viewHalf = this.getSize().divideBy(2)
    const containerPoint = latlng instanceof Point ? latlng : this.latLngToContainerPoint(latlng)
    const zoomOpts = { around: containerPoint, ...options }
    // Measured on the ground, so the point stays put on a rotated or tilted
    // map too, not only a flat north-up one.
    if (this._bearing || this._pitch) {
      // From layer points, like the flat path below: the view is laid out
      // from the whole-pixel origin, which `getCenter()` does not see.
      const offset = this._groundOffset(containerPoint).multiplyBy(1 - 1 / scale)
      const newCenter = this.layerPointToLatLng(this._getCenterLayerPoint().add(offset))
      return this.setView(newCenter, zoom, { zoom: zoomOpts })
    }
    const centerOffset = containerPoint.subtract(viewHalf).multiplyBy(1 - 1 / scale)
    const newCenter = this.containerPointToLatLng(viewHalf.add(centerOffset))
    return this.setView(newCenter, zoom, { zoom: zoomOpts })
  }

  _getBoundsCenterZoom(bounds: any, options?: any): { center: LatLng, zoom: number } {
    options ??= {}
    bounds = bounds.getBounds ? bounds.getBounds() : new LatLngBounds(bounds)

    const sides = this._resolvePaddingSides(options)
    const paddingTL = new Point(sides.left, sides.top)
    const paddingBR = new Point(sides.right, sides.bottom)

    let zoom = this.getBoundsZoom(bounds, false, paddingTL.add(paddingBR))
    zoom = typeof options.maxZoom === 'number' ? Math.min(options.maxZoom, zoom) : zoom

    if (zoom === Infinity)
      return { center: bounds.getCenter(), zoom }

    const paddingOffset = paddingBR.subtract(paddingTL).divideBy(2)
    const projectedBounds = this._projectBounds(bounds, zoom)
    const center = this.unproject(projectedBounds.getCenter().add(paddingOffset), zoom)
    return { center, zoom }
  }

  /**
   * Computes the `{ center, zoom }` camera pose that fits `bounds` inside the
   * viewport (respecting per-call or persistent `setPadding()` padding and
   * `maxZoom`) without moving the map. Mirrors Mapbox GL JS `cameraForBounds`.
   */
  cameraForBounds(bounds: any, options?: any): { center: LatLng, zoom: number } {
    const b = bounds?.getBounds ? bounds.getBounds() : new LatLngBounds(bounds)
    if (!b.isValid())
      throw new Error('Bounds are not valid.')
    return this._getBoundsCenterZoom(b, options)
  }

  /**
   * Sets persistent viewport padding (in pixels) used by camera methods
   * (`easeTo`, `flyTo`, `fitBounds`, `flyToBounds`, `cameraForBounds`) when
   * no per-call padding is supplied. Ideal when a sidebar or bottom sheet
   * overlays part of the map.
   */
  setPadding(padding: number | { top?: number, bottom?: number, left?: number, right?: number }): this {
    if (typeof padding === 'number') {
      const v = Number.isFinite(padding) ? Math.max(0, padding) : 0
      this._padding = { top: v, bottom: v, left: v, right: v }
    }
    else if (padding && typeof padding === 'object') {
      const clamp = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, n) : 0)
      this._padding = {
        top: clamp(padding.top),
        bottom: clamp(padding.bottom),
        left: clamp(padding.left),
        right: clamp(padding.right),
      }
    }
    else {
      this._padding = { top: 0, bottom: 0, left: 0, right: 0 }
    }
    return this
  }

  /**
   * Returns the current persistent viewport padding in pixels.
   */
  getPadding(): { top: number, bottom: number, left: number, right: number } {
    return this._padding
      ? { ...this._padding }
      : { top: 0, bottom: 0, left: 0, right: 0 }
  }

  fitBounds(bounds: any, options?: any): this {
    const b = new LatLngBounds(bounds)
    if (!b.isValid())
      throw new Error('Bounds are not valid.')
    const target = this._getBoundsCenterZoom(b, options)
    // Default to smooth animated transitions on loaded maps even when the
    // bounds sit outside the current viewport (unless explicitly disabled).
    const viewOpts = this._loaded && options?.animate !== false && this.options.zoomAnimation !== false
      ? { animate: true, ...options }
      : options
    return this.setView(target.center, target.zoom, viewOpts)
  }

  fitWorld(options?: any): this {
    return this.fitBounds([[-90, -180], [90, 180]], options)
  }

  panTo(center: any, options?: any): this {
    return this.setView(center, this._zoom, { pan: options })
  }

  panBy(offset: any, options?: any): this {
    offset = new Point(offset).round()
    options ??= {}

    if (this._groundCamera() && this._loaded)
    return this._panGround(offset, options)

    if (!offset.x && !offset.y)
    return this.fire('moveend')

    if (options.animate !== true && !this.getSize().contains(offset)) {
      this._resetView(this.unproject(this.project(this.getCenter()).add(offset)), this.getZoom())
      return this
    }

    if (!this._panAnim) {
      this._panAnim = new PosAnimation()
      this._panAnim.on( {
        step: this._onPanTransitionStep,
        end: this._onPanTransitionEnd,
      }, this)
    }

    if (!options.noMoveStart)
    this.fire('movestart')

    if (options.animate !== false) {
      this._mapPane.classList.add('tsmap-pan-anim')
      const newPos = this._getMapPanePos().subtract(offset).round()
      this._panAnim.run(this._mapPane, newPos, options.duration || 0.25, options.easeLinearity)
    }
    else {
      this._rawPanBy(offset)
      this.fire('move').fire('moveend')
    }
    return this
  }

  /**
   * `panBy` for a pitched camera: move the ground under a fixed camera.
   *
   * A flat map pans by sliding the pane, which is exact because every point
   * moves by the same screen distance. Tilted, it is not — slide the pane and
   * the horizon and vanishing point slide with it, which reads as the whole
   * picture lifting off the screen. So the centre moves instead, by however
   * far on the ground the offset reaches from `options.around` (the view
   * centre, or where a drag let go), and the pane stays put.
   */
  _panGround(offset: Point, options: any): this {
    const size = this.getSize()
    const around: Point = this._clampToGround(options.around ? new Point(options.around) : size.divideBy(2), 1 / 8)
    // Kept on screen, and short of the horizon, where a few pixels cover
    // kilometres.
    const target = this._clampToGround(new Point(
      Math.min(size.x, Math.max(0, around.x + offset.x)),
      Math.min(size.y, Math.max(0, around.y + offset.y)),
    ), 1 / 8)
    const zoom = this._zoom
    const shift = this.project(this.containerPointToLatLng(target), zoom)
      .subtract(this.project(this.containerPointToLatLng(around), zoom))
    if (!shift.x && !shift.y)
    return this.fire('moveend')

    const from = this.project(this.getCenter(), zoom)
    return this._glideCenter(from, from.add(shift), options)
  }

  /**
   * Move the centre from one world point to another at the current zoom, in
   * the curve a flat pan eases along — the pan of a camera that moves over
   * the ground rather than sliding the pane.
   */
  _glideCenter(from: Point, to: Point, options: any): this {
    const zoom = this._zoom
    this._stop()

    if (!options.noMoveStart)
    this.fire('movestart')

    if (options.animate === false || (prefersReducedMotion() && !options.essential)) {
      this._move(this.unproject(to, zoom), zoom, { relayout: true })
      return this.fire('moveend')
    }

    // The same deceleration curve `PosAnimation` gives a flat pan, with
    // sub-pixel precision during the glide so tilted/globe inertia settles
    // without a 1px staircase in the tail.
    const power = 1 / Math.max(options.easeLinearity ?? 0.25, 0.2)
    this._getCamAnim().run({
      duration: (options.duration || 0.25) * 1000,
      easing: t => 1 - (1 - t) ** power,
      onFrame: ({ t }) => {
        this._move(this.unproject(from.add(to.subtract(from).multiplyBy(t)), zoom), zoom, { relayout: true, round: false })
      },
      onEnd: (completed) => {
        if (completed)
          this._move(this.unproject(to, zoom), zoom)
        this.fire('moveend')
      },
    })
    return this
  }

  flyTo(targetCenter: any, targetZoom?: number, options?: any): this {
    options ??= {}
    if (options.animate === false || (prefersReducedMotion() && !options.essential))
      return this.setView(targetCenter, targetZoom, { ...options, animate: false })

    this._stop()

    const startZoom = this._zoom
    const startBearing = this._bearing
    const startPitch = this._pitch

    targetCenter = new LatLng(targetCenter)
    const tz = targetZoom === undefined ? startZoom : this._limitZoom(targetZoom)
    const padOffset = this._resolvePaddingOffset(options)
    if (padOffset.x !== 0 || padOffset.y !== 0)
      targetCenter = this.unproject(this.project(targetCenter, tz).add(padOffset), tz)
    const from = this.project(this.getCenter())
    const to = this.project(targetCenter)
    const size = this.getSize()
    const targetBearing = typeof options.bearing === 'number'
    ? ((options.bearing % 360) + 360) % 360
    : startBearing
    const targetPitch = typeof options.pitch === 'number' ? this._clampPitch(options.pitch) : startPitch

    const w0 = Math.max(size.x, size.y) || 1
    const w1 = w0 * this.getZoomScale(startZoom, tz)
    const dist = to.distanceTo(from)
    const rho = typeof options.curve === 'number' && options.curve > 0 ? options.curve : 1.42
    const rho2 = rho * rho
    const speed = typeof options.speed === 'number' && options.speed > 0 ? options.speed : 1.2

    const bearingChanged = Math.abs(((targetBearing - startBearing + 540) % 360) - 180) > 1e-6
    const pitchChanged = Math.abs(targetPitch - startPitch) > 1e-6
    const zoomChanged = Math.abs(tz - startZoom) > 1e-6

    // Pure in-place move (zero ground travel): skip hyperbolic arc singularity
    // and smoothly ease zoom/bearing/pitch directly.
    if (dist < 1e-3) {
      return this.easeTo({
        center: targetCenter,
        zoom: tz,
        bearing: targetBearing,
        pitch: targetPitch,
        duration: typeof options.duration === 'number' ? options.duration : undefined,
        easing: options.easing ?? easeSmooth,
        noMoveStart: options.noMoveStart,
        essential: options.essential,
        _paddingApplied: true,
      } as any)
    }

    const u1 = dist

    function r(i: number): number {
      const s1 = i ? -1 : 1
      const s2 = i ? w1 : w0
      const t1 = w1 * w1 - w0 * w0 + s1 * rho2 * rho2 * u1 * u1
      const b1 = 2 * s2 * rho2 * u1
      const b = t1 / b1
      const sq = Math.sqrt(b * b + 1) - b
      return sq < 0.000000015 ? -18 : Math.log(sq)
    }

    function sinh(n: number): number { return (Math.exp(n) - Math.exp(-n)) / 2 }
    function cosh(n: number): number { return (Math.exp(n) + Math.exp(-n)) / 2 }
    function tanh(n: number): number { return sinh(n) / cosh(n) }

    const r0 = r(0)
    function w(s: number): number { return w0 * (cosh(r0) / cosh(r0 + rho * s)) }
    function u(s: number): number { return w0 * (cosh(r0) * tanh(r0 + rho * s) - sinh(r0)) / rho2 }

    const S = (r(1) - r0) / rho
    if (!Number.isFinite(S) || S <= 1e-6) {
      return this.easeTo({
        center: targetCenter,
        zoom: tz,
        bearing: targetBearing,
        pitch: targetPitch,
        duration: typeof options.duration === 'number' ? options.duration : undefined,
        easing: options.easing ?? easeSmooth,
        noMoveStart: options.noMoveStart,
        essential: options.essential,
        _paddingApplied: true,
      } as any)
    }

    // Check whether the hyperbolic flight climbs significantly above the
    // lower endpoint. On long high-altitude flights between tilted scenes
    // (e.g. London at 48° -> Paris at 56°), relaxing pitch toward top-down at
    // the apex prevents awkward CSS-perspective horizon wedges and cuts
    // mid-flight tile demand while swooping back into targetPitch on descent.
    const sApex = -r0 / rho
    const apexZoom = sApex > 0 && sApex < S
      ? this.getScaleZoom(w0 / (w0 * cosh(r0)), startZoom)
      : Math.min(startZoom, tz)
    const zoomDip = Math.max(0, Math.min(startZoom, tz) - apexZoom)
    const pitchArcActive = zoomDip > 1.5 && (startPitch > 0 || targetPitch > 0)
    const pitchAnimates = pitchChanged || pitchArcActive

    // Duration is in **milliseconds**. Scale from hyperbolic path length `S`
    // and `speed` (matching van Wijk & Nuij / Mapbox GL JS) with optional cap.
    let duration = typeof options.duration === 'number' ? options.duration : 1000 * (S / speed)
    if (typeof options.maxDuration === 'number' && duration > options.maxDuration)
      duration = options.maxDuration

    const anim = this._getCamAnim()

    this._moveStart(true, options.noMoveStart)
    if (bearingChanged)
      this.fire('rotatestart', { bearing: startBearing })
    if (pitchAnimates)
      this.fire('pitchstart', { pitch: startPitch })

    let prewarmed = false
    let flyPrewarmed = false
    const shouldPrewarm = zoomDip > 1.2 || tz > startZoom
    const shouldEarlyPrewarm = shouldPrewarm && (tz >= 11 || zoomDip > 1.5)

    anim.run({
      duration,
      easing: options.easing ?? easeInOutCubic,
      onFrame: ({ t }) => {
        const s = t * S
        const center = this.unproject(from.add(to.subtract(from).multiplyBy(u(s) / u1)), startZoom)
        const zoom = this.getScaleZoom(w0 / w(s), startZoom)
        if (bearingChanged)
          this._bearing = Map._lerpBearing(startBearing, targetBearing, t)
        if (pitchAnimates) {
          const basePitch = startPitch + (targetPitch - startPitch) * t
          if (pitchArcActive) {
            const linearZoom = startZoom + (tz - startZoom) * t
            const altitudeDrop = Math.max(0, linearZoom - zoom)
            const uPitch = Math.max(0, 1 - Math.min(1, altitudeDrop / 3.5))
            const smoothFactor = uPitch * uPitch * (3 - 2 * uPitch)
            this._pitch = basePitch * smoothFactor
          }
          else {
            this._pitch = basePitch
          }
        }
        // Silently pre-fetch, decode, and mesh the destination's source tiles
        // early in the flight (without disturbing mid-flight zoom levels) so
        // 3D skylines and street tiles are ready in memory before descent.
        if (shouldEarlyPrewarm && !flyPrewarmed && t >= 0.15) {
          flyPrewarmed = true
          this.fire('flyprewarm', { center: targetCenter, zoom: tz, bearing: targetBearing, pitch: targetPitch })
        }
        // Once past the apex and descending within ~3 zooms of the destination,
        // promote the destination tile level using its exact final bearing &
        // pitch so every tilted foreground/horizon tile is ready before touchdown.
        if (shouldPrewarm && !prewarmed && t >= 0.50 && Math.abs(tz - zoom) <= 3.0) {
          prewarmed = true
          this.fire('zoomtarget', { center: targetCenter, zoom: tz, bearing: targetBearing, pitch: targetPitch, force: true })
        }
        this._move(center, zoom, { flyTo: true, round: false })
        if (bearingChanged || pitchAnimates)
          this._applyCameraTransform()
        if (bearingChanged)
          this.fire('rotate', { bearing: this._bearing })
        if (pitchAnimates)
          this.fire('pitch', { pitch: this._pitch })
      },
      onEnd: (completed) => {
        if (completed) {
          if (bearingChanged)
            this._bearing = targetBearing
          if (pitchAnimates)
            this._pitch = targetPitch
          this._move(targetCenter, tz)
          if (bearingChanged || pitchAnimates)
            this._applyCameraTransform()
          this._moveEnd(zoomChanged)
          if (bearingChanged)
            this.fire('rotateend', { bearing: targetBearing })
          if (pitchAnimates)
            this.fire('pitchend', { pitch: targetPitch })
        }
        else {
          this._moveEnd(zoomChanged)
          if (bearingChanged)
            this.fire('rotateend', { bearing: this._bearing })
          if (pitchAnimates)
            this.fire('pitchend', { pitch: this._pitch })
        }
      },
    })
    return this
  }

  flyToBounds(bounds: any, options?: any): this {
    const target = this._getBoundsCenterZoom(bounds, options)
    return this.flyTo(target.center, target.zoom, { ...options, _paddingApplied: true })
  }

  setMaxBounds(bounds: any): this {
    const b = new LatLngBounds(bounds)
    if (this.listens('moveend', this._panInsideMaxBounds))
    this.off('moveend', this._panInsideMaxBounds)

    if (!b.isValid()) {
      this.options.maxBounds = null
      return this
    }

    this.options.maxBounds = b

    if (this._loaded)
    this._panInsideMaxBounds()

    return this.on('moveend', this._panInsideMaxBounds, this)
  }

  setMinZoom(zoom: number): this {
    const oldZoom = this.options.minZoom
    this.options.minZoom = zoom
    if (this._loaded && oldZoom !== zoom) {
      this.fire('zoomlevelschange')
      if (this.getZoom() < (this.options.minZoom as number))
      return this.setZoom(zoom)
    }
    return this
  }

  setMaxZoom(zoom: number): this {
    const oldZoom = this.options.maxZoom
    this.options.maxZoom = zoom
    if (this._loaded && oldZoom !== zoom) {
      this.fire('zoomlevelschange')
      if (this.getZoom() > (this.options.maxZoom as number))
      return this.setZoom(zoom)
    }
    return this
  }

  panInsideBounds(bounds: any, options?: any): this {
    this._enforcingBounds = true
    const center = this.getCenter()
    const newCenter = this._limitCenter(center, this._zoom, new LatLngBounds(bounds))
    if (!center.equals(newCenter))
    this.panTo(newCenter, options)
    this._enforcingBounds = false
    return this
  }

  panInside(latlng: any, options?: any): this {
    options ??= {}
    const paddingTL = new Point(options.paddingTopLeft || options.padding || [0, 0])
    const paddingBR = new Point(options.paddingBottomRight || options.padding || [0, 0])
    const pixelCenter = this.project(this.getCenter())
    const pixelPoint = this.project(latlng)
    const pixelBounds = this.getPixelBounds()
    const paddedBounds = new Bounds([pixelBounds.min.add(paddingTL), pixelBounds.max.subtract(paddingBR)])
    const paddedSize = paddedBounds.getSize()

    if (!paddedBounds.contains(pixelPoint)) {
      this._enforcingBounds = true
      const centerOffset = pixelPoint.subtract(paddedBounds.getCenter())
      const offset = paddedBounds.extend(pixelPoint).getSize().subtract(paddedSize)
      pixelCenter.x += centerOffset.x < 0 ? -offset.x : offset.x
      pixelCenter.y += centerOffset.y < 0 ? -offset.y : offset.y
      this.panTo(this.unproject(pixelCenter), options)
      this._enforcingBounds = false
    }
    return this
  }

  invalidateSize(options?: any): this {
    if (!this._loaded)
    return this

    options = { animate: false, pan: true, ...(options === true ? { animate: true } : options) }

    const oldSize = this.getSize()
    this._sizeChanged = true
    this._lastCenter = null

    const newSize = this.getSize()
    const oldCenter = oldSize.divideBy(2).round()
    const newCenter = newSize.divideBy(2).round()
    const offset = oldCenter.subtract(newCenter)

    if (!offset.x && !offset.y)
    return this

    if (options.animate && options.pan) {
      this.panBy(offset)
    }
    else {
      if (options.pan)
      this._rawPanBy(offset)
      this.fire('move')

      if (options.debounceMoveend) {
        clearTimeout(this._sizeTimer as any)
        this._sizeTimer = setTimeout(this.fire.bind(this, 'moveend'), 200)
      }
      else {
        this.fire('moveend')
      }
    }

    if (this._bearing || this._pitch)
    this._applyCameraTransform()

    return this.fire('resize', { oldSize, newSize })
  }

  stop(): this {
    this.setZoom(this._limitZoom(this._zoom))
    if (!this.options.zoomSnap)
    this.fire('viewreset')
    return this._stop()
  }

  locate(options?: any): this {
    const opts = this._locateOptions = { timeout: 10000, watch: false, ...options }

    if (!('geolocation' in navigator)) {
      this._handleGeolocationError( { code: 0, message: 'Geolocation not supported.' })
      return this
    }

    const onResponse = this._handleGeolocationResponse.bind(this)
    const onError = this._handleGeolocationError.bind(this)

    if (opts.watch) {
      if (this._locationWatchId !== undefined)
      navigator.geolocation.clearWatch(this._locationWatchId)
      this._locationWatchId = navigator.geolocation.watchPosition(onResponse, onError, opts)
    }
    else {
      navigator.geolocation.getCurrentPosition(onResponse, onError, opts)
    }
    return this
  }

  stopLocate(): this {
    (navigator as any).geolocation?.clearWatch?.(this._locationWatchId)
    if (this._locateOptions)
    this._locateOptions.setView = false
    return this
  }

  _handleGeolocationError(error: any): void {
    if (!this._container._tsmap_id)
    return
    const c = error.code
    const message = error.message
    || (c === 1 ? 'permission denied' : (c === 2 ? 'position unavailable' : 'timeout'))

    if (this._locateOptions.setView && !this._loaded)
    this.fitWorld()

    this.fire('locationerror', { code: c, message: `Geolocation error: ${message}.` })
  }

  _handleGeolocationResponse(pos: GeolocationPosition): void {
    if (!this._container._tsmap_id)
    return
    const lat = pos.coords.latitude
    const lng = pos.coords.longitude
    const latlng = new LatLng(lat, lng)
    const bounds = latlng.toBounds(pos.coords.accuracy * 2)
    const options = this._locateOptions

    if (options.setView) {
      const zoom = this.getBoundsZoom(bounds)
      this.setView(latlng, options.maxZoom ? Math.min(zoom, options.maxZoom) : zoom)
    }

    const data: any = { latlng, bounds, timestamp: pos.timestamp }
    for (const i in pos.coords) {
      if (typeof (pos.coords as any)[i] === 'number')
      data[i] = (pos.coords as any)[i]
    }
    this.fire('locationfound', data)
  }

  addHandler(name: string, HandlerClass: any): this {
    if (!HandlerClass)
    return this

    const handler = (this as any)[name] = new HandlerClass(this)
    this._handlers.push(handler)

    if (this.options[name])
    handler.enable()

    return this
  }

  declare _hqTelemetry?: HQTelemetry

  /** Wait for this map's queued HQ events; rendering never waits for telemetry. */
  async flushTelemetry(): Promise<void> { await this._hqTelemetry?.flush() }

  remove(): this {
    this._initEvents(true)
    if (this.options.maxBounds)
    this.off('moveend', this._panInsideMaxBounds)

    if (this._containerId !== this._container._tsmap_id)
    throw new Error('Map container is being reused by another instance')

    this._hqTelemetry?.destroy()

    delete this._container._tsmap_id
    delete this._containerId

    if (this._locationWatchId !== undefined)
    this.stopLocate()

    this._detachThemeQuery()
    this._container.classList.remove('tsmap-dark')

    this._stop()

    // Custom 3D layers free their GL resources while the canvas still exists.
    if (this._customLayers?.size) {
      const gl = this._getCustomLayerGL()
      for (const layer of this._customLayers.values()) {
        try {
          if (gl)
            layer.onRemove?.(this, gl)
        }
        catch {}
      }
      this._customLayers.clear()
    }

    PointerEvents.disablePointerDetection(this._container)
    this._mapPane.remove()

    if (this._clearControlPos)
    this._clearControlPos()
    if (this._resizeRequest) {
      cancelAnimationFrame(this._resizeRequest)
      this._resizeRequest = null
    }

    this._clearHandlers()

    clearTimeout(this._transitionEndTimer as any)
    clearTimeout(this._sizeTimer as any)

    if (this._loaded)
    this.fire('unload')

    this._destroyAnimProxy()

    for (const layer of Object.values(this._layers) as any[])
    layer.remove()
    for (const pane of Object.values(this._panes))
    pane.remove()

    this._layers = {}
    this._panes = {} as any
    delete (this as any)._mapPane
    delete this._renderer

    this._globeView?.remove()
    this._globeView = undefined

    // Tear down terrain state + overlay canvas + atmospheric DOM.
    this._destroyTerrainOverlay()
    if (this._atmosphereOverlay && this._atmosphereOverlay.parentNode)
      this._atmosphereOverlay.parentNode.removeChild(this._atmosphereOverlay)
    this._atmosphereOverlay = undefined
    this._terrainSource?.clear()
    this._terrainFetchInFlight?.clear()
    this._terrainMissing?.clear()
    this._featureState?.clear()
    this._glyphSource?.clear()
    this._glyphSource = undefined

    // Offline maps outlive any one map, but should not keep this one alive.
    // Only one already created: tearing down a map never creates OfflineMaps
    // or probes for its database.
    const maps = existingOfflineMaps()
    if (maps?.map === this)
      maps.map = undefined

    delete (this as any)._events
    return this
  }

  createPane(name?: string, container?: HTMLElement | null): HTMLElement {
    const className = `tsmap-pane${name ? ` tsmap-${name.replace('Pane', '')}-pane` : ''}`
    const pane = DomUtil.create('div', className, container || this._mapPane)
    if (name)
    this._panes[name] = pane
    // A pane made while the map is turned or tilted starts on the ground with
    // everything else.
    if (name && !container && (this._bearing || this._pitch))
    this._applyCameraTransform()
    return pane
  }

  getCenter(): LatLng {
    this._checkIfLoaded()
    if (this._lastCenter && !this._moved())
    return this._lastCenter.clone()
    return this.layerPointToLatLng(this._getCenterLayerPoint())
  }

  getZoom(): number {
    return this._zoom
  }

  /**
  * Returns the current map bearing (rotation) in degrees, in the range
  * `[0, 360)`. `0` = north is up.
  */
  getBearing(): number {
    return this._bearing
  }

  /**
  * Sets the map bearing (rotation) in degrees. Input is wrapped to `[0, 360)`
  * using `((b % 360) + 360) % 360`, so negative and >360 values are valid.
  * Fires `rotatestart`, `rotate`, `rotateend` events.
  */
  setBearing(bearing: number): this {
    const wrapped = ((bearing % 360) + 360) % 360
    if (wrapped === this._bearing)
    return this

    this.fire('rotatestart', { bearing: this._bearing })
    this._bearing = wrapped
    this._applyCameraTransform()
    this.fire('rotate', { bearing: wrapped })
    this.fire('rotateend', { bearing: wrapped })
    return this
  }

  /**
  * Rotates the camera to `bearing` (degrees). Without options (or with
  * `animate: false`) this snaps instantly and is a thin alias for
  * `setBearing()`. With `animate: true`, the bearing is interpolated via
  * the unified camera animation engine (`_camAnim`), firing
  * `rotatestart` / `rotate` / `rotateend` events over the course of the
  * animation. Passing an `easing` function overrides the default
  * `easeInOutCubic`.
  */
  rotateTo(bearing: number, options?: { animate?: boolean, duration?: number, easing?: EasingFunction }): this {
    if (!options?.animate)
      return this.setBearing(bearing)
    return this.easeTo({
      bearing,
      duration: options.duration ?? 300,
      easing: options.easing,
    })
  }

  /**
  * Returns the current map pitch (camera tilt) in degrees. `0` = looking
  * straight down.
  */
  getPitch(): number {
    return this._pitch
  }

  /**
  * Sets the map pitch (camera tilt) in degrees. Clamped to
  * `[minPitch, maxPitch]` (defaults `[0, 60]`). Fires `pitchstart`, `pitch`,
  * `pitchend` events.
  */
  setPitch(pitch: number): this {
    const clamped = this._clampPitch(pitch)
    if (clamped === this._pitch)
    return this

    this.fire('pitchstart', { pitch: this._pitch })
    this._pitch = clamped
    this._applyCameraTransform()
    this.fire('pitch', { pitch: clamped })
    this.fire('pitchend', { pitch: clamped })
    return this
  }

  /**
  * Tilts the camera to `pitch` (degrees). Without options (or with
  * `animate: false`) this snaps instantly and is a thin alias for
  * `setPitch()`. With `animate: true`, the pitch is interpolated via the
  * unified camera animation engine, firing `pitchstart` / `pitch` /
  * `pitchend` events. `easing` defaults to `easeInOutCubic`.
  */
  pitchTo(pitch: number, options?: { animate?: boolean, duration?: number, easing?: EasingFunction }): this {
    if (!options?.animate)
      return this.setPitch(pitch)
    return this.easeTo({
      pitch,
      duration: options.duration ?? 300,
      easing: options.easing,
    })
  }

  /**
   * Smoothly animates the map to `zoom`, optionally anchored around a screen
   * point. Mirrors Mapbox GL JS `zoomTo`.
   */
  zoomTo(zoom: number, options?: {
    duration?: number
    easing?: EasingFunction
    around?: Point | [number, number]
    essential?: boolean
  }): this {
    return this.easeTo({
      zoom,
      duration: options?.duration ?? this.options.zoomAnimationDuration ?? 320,
      easing: options?.easing,
      around: options?.around,
      essential: options?.essential,
    })
  }

  /**
   * Smoothly rotates the map back to north (`bearing = 0`).
   */
  resetNorth(options?: { duration?: number, easing?: EasingFunction, essential?: boolean }): this {
    return this.easeTo({
      bearing: 0,
      duration: options?.duration ?? 350,
      easing: options?.easing,
      essential: options?.essential,
    })
  }

  /**
   * Smoothly resets both bearing and pitch to `0` in a single unified animation.
   */
  resetNorthPitch(options?: { duration?: number, easing?: EasingFunction, essential?: boolean }): this {
    return this.easeTo({
      bearing: 0,
      pitch: 0,
      duration: options?.duration ?? 350,
      easing: options?.easing,
      essential: options?.essential,
    })
  }

  /**
   * Snaps bearing to north (`0°`) if the current bearing is within `threshold`
   * degrees of north (default `7°`), matching Mapbox GL JS `snapToNorth`.
   */
  snapToNorth(options?: { duration?: number, easing?: EasingFunction, essential?: boolean, threshold?: number }): this {
    const threshold = options?.threshold ?? 7
    const dist = Math.min(this._bearing, 360 - this._bearing)
    if (dist > 0 && dist <= threshold)
      return this.resetNorth(options)
    return this
  }

  _clampPitch(pitch: number): number {
    const min = this.options.minPitch ?? 0
    const max = this.options.maxPitch ?? 85
    return Math.max(min, Math.min(max, pitch))
  }

  /**
   * Canonical Mapbox-ergonomic camera move. Interpolates any subset of
   * `{center, zoom, bearing, pitch}` together through the unified animation
   * engine (`_camAnim`).
   *
   * Center interpolation: we lerp in projected **pixel** space at the
   * **start** zoom, then unproject at the interpolated zoom. This avoids
   * the antimeridian / polar issues you get from lerping raw `lat/lng`
   * (a lerp between `lng = 170` and `lng = -170` would go the long way
   * around) and gives a smooth great-circle-ish arc through the Mercator
   * projection.
   *
   * Bearing interpolation: shortest-angular-path (`((Δ + 540) % 360) - 180`)
   * so a `0° → 350°` move rotates 10° counter-clockwise, not 350° clockwise.
   *
   * Zoom and pitch are linear.
   *
   * Starting a new `easeTo` while another camera animation is in flight
   * cancels the old one (the engine fires `onEnd(false)`); the `moveend` /
   * `rotateend` / `pitchend` events for the superseded animation fire once
   * against the cancelled camera pose, and a fresh `movestart` fires for
   * the new one.
   */
  easeTo(options: {
    center?: any
    zoom?: number
    bearing?: number
    pitch?: number
    around?: Point | [number, number]
    duration?: number
    easing?: EasingFunction
    padding?: any
    noMoveStart?: boolean
    /** Animate even when the reader prefers reduced motion. */
    essential?: boolean
  } = {}): this {
    // Cancel any in-flight animation on this map. `_camAnim.run` would do
    // this too, but we also need to quiesce the legacy pan/fly fallbacks.
    this._stop()

    const startCenter = this.getCenter()
    const startZoom = this._zoom
    const startBearing = this._bearing
    const startPitch = this._pitch

    const endZoom = options.zoom !== undefined ? this._limitZoom(options.zoom) : startZoom
    const endBearing = typeof options.bearing === 'number'
      ? ((options.bearing % 360) + 360) % 360
      : startBearing
    const endPitch = typeof options.pitch === 'number' ? this._clampPitch(options.pitch) : startPitch

    // When `around` is given without an explicit `center`, keep the world
    // position under `around` pinned throughout the zoom transition.
    const aroundPt = options.around !== undefined ? new Point(options.around) : null
    const aroundLatLng = aroundPt ? this.containerPointToLatLng(aroundPt) : null
    const aroundGroundOffset = aroundPt ? this._groundOffset(aroundPt) : null

    const endCenterBase = options.center !== undefined
      ? new LatLng(options.center)
      : aroundLatLng && aroundGroundOffset && Math.abs(endZoom - startZoom) > 1e-9
        ? this.unproject(this.project(aroundLatLng, endZoom).subtract(aroundGroundOffset), endZoom)
        : startCenter

    // Apply viewport padding (e.g. bottom sheet or sidebar) so the target center
    // lands in the visual middle of the unobstructed viewport area.
    const padOffset = this._resolvePaddingOffset(options)
    const endCenter = (padOffset.x !== 0 || padOffset.y !== 0) && options.center !== undefined
      ? this.unproject(this.project(endCenterBase, endZoom).add(padOffset), endZoom)
      : endCenterBase

    // A reader who asked for less motion gets the view without the journey,
    // unless the animation is the point (`essential`, as Mapbox has it).
    const duration = prefersReducedMotion() && !options.essential ? 0 : options.duration ?? 300

    const centerChanged = !startCenter.equals(endCenter)
    const zoomChanged = Math.abs(endZoom - startZoom) > 1e-9
    const bearingDelta = ((endBearing - startBearing + 540) % 360) - 180
    const bearingChanged = Math.abs(bearingDelta) > 1e-9
    const pitchChanged = Math.abs(endPitch - startPitch) > 1e-9

    // Nothing to do — match Mapbox by just firing a synthetic moveend.
    if (!centerChanged && !zoomChanged && !bearingChanged && !pitchChanged) {
      if (!options.noMoveStart)
        this.fire('movestart')
      this.fire('moveend')
      return this
    }

    // Project both centers to **start-zoom** world pixels so the lerp stays
    // consistent even as zoom changes mid-animation.
    const fromPx = this.project(startCenter, startZoom)
    const toPx = this.project(endCenter, startZoom)
    // Scale-compensated weight keeps screen-space pan velocity constant while
    // zoom changes exponentially (`2^z`), eliminating swooping/acceleration.
    const zoomScaleDenom = zoomChanged ? 1 - 2 ** (startZoom - endZoom) : 0

    // Zero-duration: snap instantly but still drive the engine so we fire
    // events in the right order.
    if (duration <= 0) {
      if (!options.noMoveStart)
        this._moveStart(zoomChanged, false)
      if (bearingChanged)
        this.fire('rotatestart', { bearing: startBearing })
      if (pitchChanged)
        this.fire('pitchstart', { pitch: startPitch })

      this._bearing = endBearing
      this._pitch = endPitch
      this._move(endCenter, endZoom)
      if (bearingChanged || pitchChanged)
        this._applyCameraTransform()
      this._moveEnd(zoomChanged)
      if (bearingChanged) {
        this.fire('rotate', { bearing: endBearing })
        this.fire('rotateend', { bearing: endBearing })
      }
      if (pitchChanged) {
        this.fire('pitch', { pitch: endPitch })
        this.fire('pitchend', { pitch: endPitch })
      }
      return this
    }

    const anim = this._getCamAnim()

    if (!options.noMoveStart)
      this._moveStart(zoomChanged, false)
    if (bearingChanged)
      this.fire('rotatestart', { bearing: startBearing })
    if (pitchChanged)
      this.fire('pitchstart', { pitch: startPitch })

    anim.run({
      duration,
      easing: options.easing ?? easeSmooth,
      onFrame: ({ t }) => {
        const lerpZoom = startZoom + (endZoom - startZoom) * t
        if (bearingChanged)
          this._bearing = Map._lerpBearing(startBearing, endBearing, t)
        if (pitchChanged)
          this._pitch = startPitch + (endPitch - startPitch) * t
        let center: LatLng
        if (aroundLatLng && aroundPt && options.center === undefined) {
          center = this.unproject(this.project(aroundLatLng, lerpZoom).subtract(this._groundOffset(aroundPt)), lerpZoom)
        }
        else {
          const centerT = zoomChanged && Math.abs(zoomScaleDenom) > 1e-6
            ? (1 - 2 ** (startZoom - lerpZoom)) / zoomScaleDenom
            : t
          const px = fromPx.add(toPx.subtract(fromPx).multiplyBy(centerT))
          center = this.unproject(px, startZoom)
        }
        this._move(center, lerpZoom, { easeTo: true, round: false, zoomAnim: zoomChanged })
        if (bearingChanged || pitchChanged)
          this._applyCameraTransform()
        if (bearingChanged)
          this.fire('rotate', { bearing: this._bearing })
        if (pitchChanged)
          this.fire('pitch', { pitch: this._pitch })
      },
      onEnd: (completed) => {
        if (completed) {
          if (bearingChanged)
            this._bearing = endBearing
          if (pitchChanged)
            this._pitch = endPitch
          this._move(endCenter, endZoom)
          if (bearingChanged || pitchChanged)
            this._applyCameraTransform()
          this._moveEnd(zoomChanged)
          if (bearingChanged)
            this.fire('rotateend', { bearing: endBearing })
          if (pitchChanged)
            this.fire('pitchend', { pitch: endPitch })
        }
        else {
          this._moveEnd(zoomChanged)
          if (bearingChanged)
            this.fire('rotateend', { bearing: this._bearing })
          if (pitchChanged)
            this.fire('pitchend', { pitch: this._pitch })
        }
      },
    })
    return this
  }

  /**
   * Returns `true` if a camera animation (ease / fly / animated
   * rotateTo / animated pitchTo) is currently running.
   */
  isEasing(): boolean {
    return !!this._camAnim?.isRunning()
  }

  /**
   * Read the map's current camera as a single object. Mirrors Mapbox GL JS
   * ergonomics — pair with `jumpTo`/`easeTo`/`flyTo` for a full camera API.
   */
  getCamera(): { center: LatLng, zoom: number, bearing: number, pitch: number } {
    return {
      center: this.getCenter(),
      zoom: this.getZoom(),
      bearing: this.getBearing(),
      pitch: this.getPitch(),
    }
  }

  /**
   * Snap the camera to the given target — no animation, no intermediate
   * events, correct `move`/`zoom`/`rotate`/`pitch` notifications on fields
   * that actually changed.
   */
  jumpTo(options: {
    center?: any
    zoom?: number
    bearing?: number
    pitch?: number
  } = {}): this {
    this._stop()

    const prevCenter = this.getCenter()
    const prevZoom = this._zoom
    const prevBearing = this._bearing
    const prevPitch = this._pitch

    if (options.bearing !== undefined) {
      const wrapped = ((options.bearing % 360) + 360) % 360
      if (wrapped !== prevBearing) {
        this._bearing = wrapped
        this.fire('rotate')
      }
    }

    if (options.pitch !== undefined) {
      const clamped = this._clampPitch(options.pitch)
      if (clamped !== prevPitch) {
        this._pitch = clamped
        this.fire('pitch')
      }
    }

    if (options.center !== undefined || options.zoom !== undefined) {
      const nextCenter = options.center !== undefined ? new LatLng(options.center) : prevCenter
      const nextZoom = options.zoom !== undefined ? this._limitZoom(options.zoom) : prevZoom
      if (!nextCenter.equals(prevCenter) || nextZoom !== prevZoom) {
        this._move(nextCenter, nextZoom)
      }
    }

    this._applyCameraTransform()
    return this
  }

  /**
   * Lazily allocates the shared `Animation` instance. Exactly one per map —
   * starting a new camera move cancels whatever's in flight, which is the
   * correct semantic for gestures.
   */
  _getCamAnim(): Animation {
    if (!this._camAnim)
      this._camAnim = new Animation()
    return this._camAnim
  }

  /**
   * Shortest-angular-path lerp on a `[0, 360)` value. Returns a value in
   * `[0, 360)`. Extracted as a static helper so both `easeTo` and `flyTo`
   * share identical wrap semantics.
   */
  static _lerpBearing(from: number, to: number, t: number): number {
    const delta = ((to - from + 540) % 360) - 180
    const raw = from + delta * t
    return ((raw % 360) + 360) % 360
  }

  getBounds(): LatLngBounds {
    if (!this._bearing && !this._pitch) {
      const bounds = this.getPixelBounds()
      const sw = this.unproject(bounds.getBottomLeft())
      const ne = this.unproject(bounds.getTopRight())
      return new LatLngBounds(sw, ne)
    }
    // Rotated or tilted, the view is not the pixel bounds round the centre:
    // its corners reach further, and a tilted view sees far more ground at
    // the top than at the bottom. The ground under the four corners bounds
    // it — the view's edges are straight lines on the ground too. Corners
    // in the sky stop at the farthest ground still legible, as the tile
    // footprint does, rather than asking for the whole world.
    const size = this.getSize()
    const corners = [new Point(0, 0), new Point(size.x, 0), new Point(size.x, size.y), new Point(0, size.y)]
    const bounds = new LatLngBounds()
    for (const corner of corners)
      bounds.extend(this.containerPointToLatLng(this._clampToGround(corner)))
    return bounds
  }

  getMinZoom(): number {
    return this.options.minZoom ?? this._layersMinZoom ?? 0
  }

  getMaxZoom(): number {
    return this.options.maxZoom ?? this._layersMaxZoom ?? Infinity
  }

  /**
   * Projects all corners of a geographic bounding box (plus equatorial edge
   * points when the box crosses the equator) so pseudocylindrical projections
   * such as NaturalEarthCRS measure their true widest pixel extent.
   */
  _projectBounds(bounds: LatLngBounds, zoom: number): Bounds {
    const sw = bounds.getSouthWest()
    const ne = bounds.getNorthEast()
    const projected = new Bounds(
      this.project(bounds.getSouthEast(), zoom),
      this.project(bounds.getNorthWest(), zoom),
    )
    projected.extend(this.project(sw, zoom))
    projected.extend(this.project(ne, zoom))
    if (sw.lat < 0 && ne.lat > 0) {
      projected.extend(this.project([0, sw.lng], zoom))
      projected.extend(this.project([0, ne.lng], zoom))
    }
    return projected
  }

  getBoundsZoom(bounds: any, inside?: boolean, padding?: any): number {
    const b = new LatLngBounds(bounds)
    const pad = new Point(padding ?? [0, 0])

    let zoom = this.getZoom() ?? 0
    const min = this.getMinZoom()
    const max = this.getMaxZoom()
    const size = this.getSize().subtract(pad)
    const boundsSize = this._projectBounds(b, zoom).getSize()
    const snap = this.options.zoomSnap!
    const scalex = size.x / boundsSize.x
    const scaley = size.y / boundsSize.y
    const scale = inside ? Math.max(scalex, scaley) : Math.min(scalex, scaley)

    zoom = this.getScaleZoom(scale, zoom)

    if (snap) {
      zoom = Math.round(zoom / (snap / 100)) * (snap / 100)
      zoom = inside ? Math.ceil(zoom / snap) * snap : Math.floor(zoom / snap) * snap
    }

    return Math.max(min, Math.min(max, zoom))
  }

  getSize(): Point {
    if (!this._size || this._sizeChanged) {
      this._size = new Point(this._container.clientWidth || 0, this._container.clientHeight || 0)
      this._sizeChanged = false
    }
    return this._size.clone()
  }

  getPixelBounds(center?: any, zoom?: number): Bounds {
    const topLeftPoint = this._getTopLeftPoint(center, zoom)
    return new Bounds(topLeftPoint, topLeftPoint.add(this.getSize()))
  }

  getPixelOrigin(): Point {
    this._checkIfLoaded()
    return this._pixelOrigin as Point
  }

  getPixelWorldBounds(zoom?: number): Bounds {
    return this.options.crs.getProjectedBounds(zoom ?? this.getZoom())
  }

  getPane(pane: string | HTMLElement): HTMLElement {
    return typeof pane === 'string' ? this._panes[pane] : pane
  }

  getPanes(): Record<string, HTMLElement> {
    return this._panes
  }

  getContainer(): HTMLElement {
    return this._container
  }

  getZoomScale(toZoom: number, fromZoom?: number): number {
    const crs = this.options.crs
    fromZoom ??= this._zoom
    return crs.scale(toZoom) / crs.scale(fromZoom)
  }

  getScaleZoom(scale: number, fromZoom?: number): number {
    const crs = this.options.crs
    fromZoom ??= this._zoom
    const zoom = crs.zoom(scale * crs.scale(fromZoom))
    return Number.isNaN(zoom) ? Infinity : zoom
  }

  project(latlng: any, zoom?: number): Point {
    zoom ??= this._zoom
    return this.options.crs.latLngToPoint(new LatLng(latlng), zoom)
  }

  unproject(point: any, zoom?: number): LatLng {
    zoom ??= this._zoom
    return this.options.crs.pointToLatLng(new Point(point), zoom)
  }

  layerPointToLatLng(point: any): LatLng {
    const projectedPoint = new Point(point).add(this.getPixelOrigin())
    return this.unproject(projectedPoint)
  }

  latLngToLayerPoint(latlng: any): Point {
    const projectedPoint = this.project(new LatLng(latlng))
    if (Number.isInteger(this._zoom))
      projectedPoint._round()
    return projectedPoint._subtract(this.getPixelOrigin())
  }

  wrapLatLng(latlng: any): LatLng {
    return this.options.crs.wrapLatLng(new LatLng(latlng))
  }

  wrapLatLngBounds(bounds: any): LatLngBounds {
    return this.options.crs.wrapLatLngBounds(new LatLngBounds(bounds))
  }

  distance(latlng1: any, latlng2: any): number {
    return this.options.crs.distance(new LatLng(latlng1), new LatLng(latlng2))
  }

  containerPointToLayerPoint(point: any): Point {
    const p = new Point(point)
    // Round the globe, the point on the sphere under it — on the rim, past it.
    if (this._globeActive()) {
      const { lat, lng } = globeUnproject(this._globeCamera(), p.x, p.y)
      // Unrounded: a drag or a zoom anchored here measures from it.
      return this.project(new LatLng(lat, lng)).subtract(this.getPixelOrigin())
    }
    if (!this._bearing && !this._pitch)
    return p.subtract(this._getMapPanePos())
    // With rotation and/or pitch, the CSS transform on `_mapPane` is
    //   translate3d(mapPanePos) rotateX(pitch) rotate(bearing)
    // with `transform-origin` set to the viewport center (see
    // `_applyCameraTransform`). Inverting requires:
    //   1. subtract pane pos to get viewport-center-relative coords
    //   2. subtract the viewport center
    //   3. un-pitch (reverse perspective) to recover the pre-pitch
    //      screen-center-relative layer coords
    //   4. un-rotate by `-bearing` around the viewport center
    //   5. add the viewport center back
    const center = this.getSize()._divideBy(2)
    let shifted = p.subtract(this._getMapPanePos())._subtract(center)
    if (this._pitch)
    shifted = this._unpitchPoint(shifted)
    if (this._bearing)
    shifted = this._rotatePoint(shifted, this._bearing, new Point(0, 0))
    return shifted._add(center)
  }

  layerPointToContainerPoint(point: any): Point {
    const p = new Point(point)
    if (this._globeActive()) {
      const ll = this.layerPointToLatLng(p)
      const g = globeProject(this._globeCamera(), ll.lat, ll.lng)
      // Round the back: nowhere on screen, as behind a tilted camera.
      return g.z < 0 ? new Point(g.x < 0 ? -1e7 : 1e7, 1e7) : new Point(g.x, g.y)
    }
    // On terrain, the same camera with the ground raised by its height there,
    // so whatever asks — a marker, a popup — stands on the slope (TerrainView.ts).
    // The inverse stays on the flat map; a click is cast onto the surface instead.
    if (this._terrainView?.active()) {
      const t = this._terrainView.project(p.x, p.y)
      return new Point(t.x, t.y)
    }
    if (!this._bearing && !this._pitch)
    return p.add(this._getMapPanePos())
    const center = this.getSize()._divideBy(2)
    let shifted = p.subtract(center)
    // The map turns counter-clockwise by the bearing, so the direction it
    // names comes to the top of the screen: at 90, east is up.
    if (this._bearing)
    shifted = this._rotatePoint(shifted, -this._bearing, new Point(0, 0))
    if (this._pitch)
    shifted = this._pitchPoint(shifted)
    return shifted._add(center)._add(this._getMapPanePos())
  }

  containerPointToLatLng(point: any): LatLng {
    const layerPoint = this.containerPointToLayerPoint(new Point(point))
    return this.layerPointToLatLng(layerPoint)
  }

  /**
   * Where `latlng` is on screen, in container pixels.
   *
   * `altitude`, in metres, lifts the point off the map plane through the same
   * camera the 3D buildings are drawn with, so a point given a prism's
   * `fill-extrusion-height` lands on that prism's roof — which is how a label
   * or a marker is pinned to the top of one. Left out or zero, this is the
   * point on the ground, as it always was. Altitude is not applied round the
   * globe or on terrain, where the ground itself is not the map plane.
   */
  latLngToContainerPoint(latlng: any, altitude: number = 0): Point {
    const ll = new LatLng(latlng)
    if (!altitude || !Number.isFinite(altitude) || this._globeActive() || this._terrainView?.active())
    return this.layerPointToContainerPoint(this.latLngToLayerPoint(ll))
    // Unrounded: a roof corner is drawn where it is, not on the nearest pixel.
    const ground = this.project(ll)._subtract(this.getPixelOrigin())
    return this._elevatedContainerPoint(ground, altitude * this.getPixelsPerMetre())
  }

  /**
   * How many screen pixels a metre of height stands, where the view is
   * centred: the map's scale there, stretched as Mercator stretches the
   * ground by 1/cos(latitude).
   *
   * One number for the whole frame. Every 3D building and every elevated
   * marker is raised by it, so they agree with each other exactly — and a
   * row of equal heights is drawn equal, where a scale taken tile by tile
   * stepped at each row of tiles.
   */
  getPixelsPerMetre(): number {
    const crs = this.options.crs
    const world = crs?.scale ? crs.scale(this._zoom) : 256 * 2 ** this._zoom
    const lat = Math.max(-85.05112878, Math.min(85.05112878, this.getCenter().lat))
    return world / (40075016.686 * Math.cos((lat * Math.PI) / 180))
  }

  /**
   * A point `z` pixels above the ground at `layerPoint`, in container pixels.
   *
   * Term for term the projection `buildingMatrix` gives the building pass
   * (renderer/webgl/BuildingOverlay.ts): about the view centre, turned by the
   * bearing, tilted by the pitch with height rising towards the camera, and
   * seen from `h` pixels up. At `z = 0` it is `layerPointToContainerPoint`.
   */
  _elevatedContainerPoint(layerPoint: Point, z: number): Point {
    const size = this.getSize()
    const pos = this._getMapPanePos()
    const { h } = this._cameraGeometry()
    // The map turns counter-clockwise by its bearing.
    const b = (-(this._bearing ?? 0) * Math.PI) / 180
    const t = ((this._pitch ?? 0) * Math.PI) / 180
    const dx = layerPoint.x - size.x / 2
    const dy = layerPoint.y - size.y / 2
    const rx = dx * Math.cos(b) - dy * Math.sin(b)
    const ry = dx * Math.sin(b) + dy * Math.cos(b)
    const w = h - ry * Math.sin(t) - z * Math.cos(t)
    // At or behind the camera: nowhere on screen, as `_pitchPoint` has it.
    if (w <= h * 1e-3)
    return new Point(rx < 0 ? -1e7 : 1e7, 1e7)
    return new Point(
      size.x / 2 + pos.x + (h * rx) / w,
      size.y / 2 + pos.y + (h * (ry * Math.cos(t) - z * Math.sin(t))) / w,
    )
  }

  pointerEventToContainerPoint(e: any): Point {
    return DomEvent.getPointerPosition(e, this._container)
  }

  pointerEventToLayerPoint(e: any): Point {
    return this.containerPointToLayerPoint(this.pointerEventToContainerPoint(e))
  }

  pointerEventToLatLng(e: any): LatLng {
    return this.layerPointToLatLng(this.pointerEventToLayerPoint(e))
  }

  _initContainer(id: string | HTMLElement): void {
    const container = this._container = DomUtil.get(id) as HTMLElement & { _tsmap_id?: number }
    if (!container)
    throw new Error('Map container not found.')
    else if (container._tsmap_id)
    throw new Error('Map container is already initialized.')

    PointerEvents.enablePointerDetection(container)
    DomEvent.on(container, 'scroll', this._onScroll, this)
    this._containerId = Util.stamp(container)

    if (!container.getAttribute('role')) {
      container.setAttribute('role', 'region')
      if (!container.getAttribute('aria-roledescription'))
        container.setAttribute('aria-roledescription', 'map')
    }
    if (!container.getAttribute('aria-label') && !container.getAttribute('aria-labelledby'))
      container.setAttribute('aria-label', 'Map')
  }

  _initLayout(): void {
    const container = this._container

    this._fadeAnimated = this.options.fadeAnimation

    const classes = ['tsmap-container', 'tsmap-touch']
    if (Browser.retina)
    classes.push('tsmap-retina')
    if (Browser.safari)
    classes.push('tsmap-safari')
    if (this._fadeAnimated)
    classes.push('tsmap-fade-anim')

    container.classList.add(...classes)

    this.setTheme(this.options.theme ?? 'light')

    // Only matters for a background colour that varies with zoom, which is
    // rare — the check is a string comparison, so leaving it always on costs
    // nothing worth measuring.
    this.on('zoomend', this._syncStyleBackground, this)

    const { position } = getComputedStyle(container)
    if (position !== 'absolute' && position !== 'relative' && position !== 'fixed' && position !== 'sticky')
    container.style.position = 'relative'

    this._initPanes()
    this._ensureCoreStyles()
    if (this._initControlPos)
    this._initControlPos()
  }

  /**
   * Inject minimal structural positioning rules if the host page did not load
   * `ts-maps/styles.css`. Without `position: absolute` on panes/tiles and
   * `transform-origin: 0 0` on tile containers, tiles stack vertically in normal
   * flow and zoom/tilt perspective transforms fling them off-screen.
   */
  _ensureCoreStyles(): void {
    const tilePane = this._panes?.tilePane
    const doc = this._container?.ownerDocument
    if (!tilePane || !doc || typeof getComputedStyle !== 'function')
      return
    const cs = getComputedStyle(tilePane)
    if (cs.position === 'absolute')
      return
    const root = typeof this._container.getRootNode === 'function'
      ? this._container.getRootNode()
      : doc
    const host = (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) ? root : doc.head
    if (!host || host.querySelector?.('style[data-tsmap-core]'))
      return
    const style = doc.createElement('style')
    style.setAttribute('data-tsmap-core', '')
    style.textContent = '.tsmap-container{overflow:hidden;overflow:clip;contain:layout style}'
      + '.tsmap-pane,.tsmap-tile,.tsmap-tile-container,.tsmap-layer,.tsmap-marker-icon,.tsmap-marker-shadow,.tsmap-image-layer,.tsmap-pane>svg,.tsmap-pane>canvas{position:absolute;left:0;top:0}'
      + '.tsmap-tile-container{transform-origin:0 0;pointer-events:none}'
      + '.tsmap-tile{visibility:hidden;user-select:none;-webkit-user-drag:none;max-width:none!important;max-height:none!important}'
      + '.tsmap-tile-loaded{visibility:inherit}'
      + '.tsmap-pane{z-index:400}.tsmap-tile-pane{z-index:200}.tsmap-building-pane{z-index:320}.tsmap-symbol-pane{z-index:350}.tsmap-overlay-pane{z-index:400}.tsmap-shadow-pane{z-index:500}.tsmap-marker-pane{z-index:600}.tsmap-tooltip-pane{z-index:650}.tsmap-popup-pane{z-index:700}'
    host.appendChild(style)
  }

  _initPanes(): void {
    const panes = this._panes = {} as Record<string, HTMLElement>
    this._paneRenderers = {}

    this._mapPane = this.createPane('mapPane', this._container)
    DomUtil.setPosition(this._mapPane, new Point(0, 0))

    this.createPane('tilePane')
    // 3D buildings: screen space like the labels, drawn through the camera
    // rather than tilted with the ground, above the tiles and the sky and
    // under every label.
    this.createPane('buildingPane')
    // Labels sit above the tiles and below everything a user interacts with:
    // a marker or popup should never be hidden behind a street name.
    this.createPane('symbolPane')
    this.createPane('overlayPane')
    this.createPane('shadowPane')
    this.createPane('markerPane')
    this.createPane('tooltipPane')
    this.createPane('popupPane')

    if (!this.options.markerZoomAnimation) {
      panes.markerPane.classList.add('tsmap-zoom-hide')
      panes.shadowPane.classList.add('tsmap-zoom-hide')
    }
  }

  _resetView(center: LatLng, zoom: number, noMoveStart?: boolean): void {
    DomUtil.setPosition(this._mapPane, new Point(0, 0))
    const loading = !this._loaded
    this._loaded = true
    zoom = this._limitZoom(zoom)

    this.fire('viewprereset')

    const zoomChanged = this._zoom !== zoom
    this._moveStart(zoomChanged, noMoveStart)
    ._move(center, zoom)
    ._moveEnd(zoomChanged)

    this.fire('viewreset')

    if (loading)
    this.fire('load')
  }

  _moveStart(zoomChanged: boolean, noMoveStart?: boolean): this {
    if (zoomChanged)
    this.fire('zoomstart')
    if (!noMoveStart)
    this.fire('movestart')
    return this
  }

  _move(center: LatLng, zoom?: number, data?: any, suppressEvent?: boolean): this {
    if (zoom === undefined)
    zoom = this._zoom
    const zoomChanged = this._zoom !== zoom

    const previousOrigin = this._pixelOrigin
    this._zoom = zoom
    this._lastCenter = center
    this._pixelOrigin = this._getNewPixelOrigin(center)

    // A pan made by moving the centre rather than the pane — `jumpTo`,
    // `easeTo`, the navigation camera, every pan on a pitched map — moves the
    // pixel origin without changing the zoom. Layers position themselves on
    // `zoom`, so it fires anyway, marked `relayout`; without it the tiles
    // stayed where they were while the labels and markers moved on.
    const panned = !zoomChanged && !!previousOrigin && !previousOrigin.equals(this._pixelOrigin)
    if (!suppressEvent) {
      if (zoomChanged || data?.pinch || data?.relayout || panned)
      this.fire('zoom', panned && !data?.relayout ? { ...data, relayout: true } : data)
      this.fire('move', data)
    }
    else if (data?.pinch) {
      this.fire('zoom', data)
    }
    return this
  }

  _moveEnd(zoomChanged: boolean): this {
    if (zoomChanged)
    this.fire('zoomend')
    return this.fire('moveend')
  }

  _stop(): this {
    if (this._flyToFrame !== undefined)
      cancelAnimationFrame(this._flyToFrame)
    this._panAnim?.stop()
    this._camAnim?.stop()
    ;(this as any).scrollWheelZoom?.cancel?.()
    return this
  }

  _rawPanBy(offset: Point): void {
    DomUtil.setPosition(this._mapPane, this._getMapPanePos().subtract(offset))
  }

  _getZoomSpan(): number {
    return this.getMaxZoom() - this.getMinZoom()
  }

  _panInsideMaxBounds(): void {
    if (this._enforcingBounds || this.isEasing())
      return
    this.panInsideBounds(this.options.maxBounds, { animate: !prefersReducedMotion() })
  }

  _checkIfLoaded(): void {
    if (!this._loaded)
    throw new Error('Set map center and zoom first.')
  }

  _initEvents(remove?: boolean): void {
    this._targets = {}
    this._targets[Util.stamp(this._container)] = this

    const onOff = remove ? DomEvent.off : DomEvent.on
    onOff(
    this._container,
    'click dblclick pointerdown pointerup pointerover pointerout pointermove contextmenu keypress keydown keyup',
    this._handleDOMEvent,
    this,
    )

    if (this.options.trackResize) {
      if (!remove) {
        if (!this._resizeObserver)
        this._resizeObserver = new ResizeObserver(this._onResize.bind(this))
        this._resizeObserver.observe(this._container)
      }
      else {
        this._resizeObserver?.disconnect()
      }
    }

    if (this.options.transform3DLimit)
    (remove ? this.off : this.on).call(this, 'moveend', this._onMoveEnd)
  }

  _onResize(): void {
    if (this._resizeRequest !== undefined && this._resizeRequest !== null)
    cancelAnimationFrame(this._resizeRequest)
    this._resizeRequest = requestAnimationFrame(() => { this.invalidateSize( { debounceMoveend: true }) })
  }

  _onScroll(): void {
    this._container.scrollTop = 0
    this._container.scrollLeft = 0
  }

  _onMoveEnd(): void {
    const pos = this._getMapPanePos()
    if (Math.max(Math.abs(pos.x), Math.abs(pos.y)) >= (this.options.transform3DLimit as number))
    this._resetView(this.getCenter(), this.getZoom())
  }

  _findEventTargets(e: any, type: string): any[] {
    let targets: any[] = []
    let target: any
    let src: any = e.target || e.srcElement
    let dragging = false
    const isHover = type === 'pointerout' || type === 'pointerover'

    while (src) {
      target = this._targets[Util.stamp(src)]
      if (target && (type === 'click' || type === 'preclick') && this._draggableMoved(target)) {
        dragging = true
        break
      }
      if (target && target.listens(type, true)) {
        if (isHover && !DomEvent.isExternalTarget(src, e))
        break
        targets.push(target)
        if (isHover)
        break
      }
      if (src === this._container)
      break
      src = src.parentNode
    }
    if (!targets.length && !dragging && !isHover && this.listens(type, true))
    targets = [this]
    return targets
  }

  _isClickDisabled(el: any): boolean | undefined {
    while (el && el !== this._container) {
      if (el._tsmap_disable_click || !el.parentNode)
      return true
      el = el.parentNode
    }
  }

  _handleDOMEvent(e: any): void {
    const el = e.target ?? e.srcElement
    if (!this._loaded || el._tsmap_disable_events || (e.type === 'click' && this._isClickDisabled(el)))
    return

    const type = e.type
    if (type === 'pointerdown')
    DomUtil.preventOutline(el)

    // A right-drag that turns the map is not a context-menu click.
    if (type === 'contextmenu' && this.dragRotate?._interceptContextMenu(e))
    return

    this._fireDOMEvent(e, type)
  }

  _fireDOMEvent(e: any, type: string, canvasTargets?: any[]): void {
    if (type === 'click')
    this._fireDOMEvent(e, 'preclick', canvasTargets)

    let targets = this._findEventTargets(e, type)

    if (canvasTargets) {
      const filtered = canvasTargets.filter((t: any) => t.listens(type, true))
      targets = filtered.concat(targets)
    }

    if (!targets.length)
    return

    if (type === 'contextmenu')
    e.preventDefault()

    const target = targets[0]
    const data: any = { originalEvent: e }

    if (e.type !== 'keypress' && e.type !== 'keydown' && e.type !== 'keyup') {
      const isMarker = target.getLatLng && (!target._pxRadius || target._pxRadius <= 10)
      data.containerPoint = isMarker
      ? this.latLngToContainerPoint(target.getLatLng())
      : this.pointerEventToContainerPoint(e)
      data.layerPoint = this.containerPointToLayerPoint(data.containerPoint)
      // On terrain the place is the slope under the pointer; the layer point
      // stays the flat map's, which vector overlays are drawn and hit on.
      data.latlng = isMarker ? target.getLatLng() : this._terrainActive() ? this._terrainPick(data.containerPoint) : this.layerPointToLatLng(data.layerPoint)
    }

    for (const t of targets) {
      t.fire(type, data, true)
      if (
      data.originalEvent._stopped
      || (t.options?.bubblingPointerEvents === false && Map._pointerEvents.includes(type))
      ) {
        return
      }
    }
  }

  _draggableMoved(obj: any): boolean {
    obj = obj.dragging?.enabled() ? obj : this
    return obj.dragging?.moved() || this.boxZoom?.moved() || this.dragRotate?.moved()
  }

  _clearHandlers(): void {
    for (const handler of this._handlers)
    handler.disable()
  }

  whenReady(callback: (e?: any) => void, context?: any): this {
    if (this._loaded)
    callback.call(context || this, { target: this })
    else
    this.on('load', callback, context)
    return this
  }

  _getMapPanePos(): Point {
    return DomUtil.getPosition(this._mapPane)
  }

  /**
  * Rotates `p` by `angle` degrees around `origin` and returns a new Point.
  * Positive `angle` is clockwise in screen space (y-axis points down).
  */
  _rotatePoint(p: Point, angle: number, origin: Point): Point {
    if (!angle)
    return p.clone()
    const rad = (angle * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    const dx = p.x - origin.x
    const dy = p.y - origin.y
    return new Point(origin.x + dx * cos - dy * sin, origin.y + dx * sin + dy * cos)
  }

  /**
  * Pushes the current `_bearing` and `_pitch` onto the panes' CSS transforms.
  *
  * The camera goes on the ground panes — tiles, vector overlays, shadows,
  * and any custom pane a caller creates — each turned and tilted about the
  * view centre. The upright panes (labels, markers, popups, tooltips) get no
  * camera at all: they are screen space, offset only by the pane position
  * they share with the ground, which is where `_latLngToUprightPoint` puts
  * things.
  *
  * ## Pitch
  *
  * The ground is tilted with the same camera `_pitchPoint` projects through:
  * `perspective(h) rotateX(pitch)` about the view centre is, point for point,
  * `h·(x, y·cos) / (h − y·sin)`. Without the `perspective()` the tilt was an
  * orthographic squash that the projection maths — and so every label, marker
  * and hit-test — disagreed with.
  *
  * The camera used to sit on the map pane, with the upright panes applying
  * its inverse inside a `preserve-3d` context. That squashed nothing, but it
  * put the whole map into the browser's depth sorting, which gives up past a
  * handful of large coplanar layers: with distant tiles at five zoom levels
  * on screen at 75°, Chrome drew none of the ground at all. Keeping the camera
  * on the ground panes leaves every pane flat and ordered by z-index, as on a
  * map that is not tilted.
  */
  _applyCameraTransform(): void {
    if (!this._mapPane)
    return

    // A pitched camera pans by moving the centre, never the pane (see
    // `_panGround`), because the perspective's vanishing point travels with
    // the pane. A pane already offset by earlier flat drags is folded into
    // the centre the moment a tilt begins, while the view is still the one
    // that offset was made under.
    const pos = this._getMapPanePos()
    if (this._pitch && (pos.x || pos.y) && this._loaded) {
      const pitch = this._pitch
      const bearing = this._bearing
      this._pitch = this._appliedPitch ?? 0
      this._bearing = this._appliedBearing ?? bearing
      const center = this.getCenter()
      this._pitch = pitch
      this._bearing = bearing
      this._resetView(center, this._zoom, true)
    }

    const size = this.getSize()
    const center = size.divideBy(2)
    const originCss = `${center.x}px ${center.y}px`

    let ground = ''
    if (this._pitch)
    ground = `perspective(${this._cameraGeometry().h}px) rotateX(${this._pitch}deg) rotate(${-this._bearing}deg)`
    else if (this._bearing)
    ground = `rotate(${-this._bearing}deg)`

    // The map pane itself only ever moves.
    DomUtil.setCamera(this._mapPane, '')

    const groundChanged = ground !== this._appliedGroundCss
    const originChanged = originCss !== this._appliedOriginCss
    for (const [name, pane] of Object.entries(this._panes ?? {})) {
      // Nested panes inherit their parent's camera.
      if (pane === this._mapPane || pane.parentNode !== this._mapPane)
        continue
      if (ground && !UPRIGHT_PANES.has(name)) {
        if (originChanged || pane.style.transformOrigin !== originCss)
          pane.style.transformOrigin = originCss
        if (groundChanged || pane.style.transform !== ground)
          pane.style.transform = ground
      }
      else {
        if (pane.style.transform !== '')
          pane.style.transform = ''
        if (pane.style.transformOrigin !== '')
          pane.style.transformOrigin = ''
      }
    }

    this._appliedPitch = this._pitch
    this._appliedBearing = this._bearing
    this._appliedGroundCss = ground
    this._appliedOriginCss = originCss

    // The sky follows the horizon, which moves with every change of pitch.
    if (this._atmosphereOverlay || this._horizonDistance() < size.y / 2)
    this._updateAtmosphereOverlay()
  }

  /**
  * The perspective camera for the current pitch: its height `h` above the
  * ground in pixels, from the view height and a 36.87° vertical field of
  * view (Mapbox's default).
  */
  _cameraGeometry(): { h: number } {
    const H = this.getSize().y
    return { h: (H / 2) / Math.tan((36.87 * Math.PI / 180) / 2) }
  }

  /**
  * How far, in layer pixels on the ground, the point under `containerPoint`
  * is from the point under the centre of the view.
  *
  * On a flat, north-up map that is just the screen offset. Rotated or tilted,
  * it is not: the thing under a point near the top of a pitched view is much
  * further away than the same distance below the centre. Everything that
  * anchors a camera move to a point on screen — zooming around the cursor,
  * pinching, the tile footprint — goes through this so it holds under any
  * camera. It depends only on bearing, pitch and view size, not on centre or
  * zoom.
  */
  _groundOffset(containerPoint: Point, minScale: number = 1 / 16): Point {
    const half = this.getSize().divideBy(2)
    return this.containerPointToLayerPoint(this._clampToGround(containerPoint, minScale)).subtract(this.containerPointToLayerPoint(half))
  }

  /**
  * `containerPoint`, moved down if needed until the ground under it is shown
  * at no less than `minScale` of its size at the view's centre.
  *
  * Steeply tilted, the ground near the horizon is compressed without limit:
  * a pixel there can cover kilometres, and the sky above it covers nothing.
  * Anchoring a drag, a zoom or the tile footprint up there would fling the
  * map or ask for the whole world, so they stop at the ground that is still
  * legible. Flat or gently tilted, where no such ground is on screen, this
  * changes nothing.
  */
  _clampToGround(containerPoint: Point, minScale: number = 1 / 16): Point {
    // Round the globe, the ground is the disc, short of its rim, where a
    // pixel reaches round to the far side.
    if (this._globeActive()) {
      const cam = this._globeCamera()
      const dx = containerPoint.x - cam.cx
      const dy = containerPoint.y - cam.cy
      const r = Math.hypot(dx, dy)
      const max = cam.radius * 0.85
      return r > max ? new Point(cam.cx + dx * max / r, cam.cy + dy * max / r) : containerPoint
    }
    if (!this._pitch)
    return containerPoint
    const limit = this.getSize().y / 2 - (1 - minScale) * this._horizonDistance()
    return containerPoint.y < limit ? new Point(containerPoint.x, limit) : containerPoint
  }

  /**
  * How far above the view's centre the horizon sits, in pixels: `h·cot(pitch)`.
  * Infinite when flat. Past about 72° it is less than half the view's height
  * and the horizon is on screen.
  */
  _horizonDistance(): number {
    if (!this._pitch)
    return Infinity
    const theta = (this._pitch * Math.PI) / 180
    return this._cameraGeometry().h / Math.tan(theta)
  }

  /**
  * How large the ground at `layerPoint` is drawn relative to the ground at
  * the view's centre: 1 when flat, larger nearer the camera, smaller towards
  * the horizon, and not a positive number behind the camera.
  */
  _groundScaleAt(layerPoint: Point): number {
    if (!this._pitch)
    return 1
    const center = this.getSize().divideBy(2)
    const rotated = this._rotatePoint(new Point(layerPoint.x, layerPoint.y).subtract(center), -this._bearing, new Point(0, 0))
    const { h } = this._cameraGeometry()
    const depth = h - rotated.y * Math.sin((this._pitch * Math.PI) / 180)
    return depth > 0 ? h / depth : -1
  }

  /**
  * Where `latlng` goes inside an upright pane (markers, popups, tooltips,
  * labels). Those panes are screen space offset by the pane position, so this
  * is the projected screen point, not the ground point. On a flat, north-up
  * map the two are the same thing.
  */
  _latLngToUprightPoint(latlng: any, altitude: number = 0): Point {
    // Terrain raises the ground even flat and north-up (see `_terrainActive`).
    // So does an altitude: seen from straight above, a roof still stands
    // nearer the camera than its footprint, and is drawn further from the
    // view's centre.
    if (!altitude && !this._bearing && !this._pitch && !this._globeActive() && !this._terrainActive())
    return this.latLngToLayerPoint(latlng)
    return this.latLngToContainerPoint(latlng, altitude).subtract(this._getMapPanePos())
  }

  /** Inverse of `_latLngToUprightPoint`. */
  _uprightPointToLatLng(point: Point): LatLng {
    if (!this._bearing && !this._pitch && !this._globeActive() && !this._terrainActive())
    return this.layerPointToLatLng(point)
    // On terrain, the place on the slope there — a dragged marker lands on
    // the ground under it, not on the flat map behind.
    if (this._terrainActive())
    return this._terrainPick(point.add(this._getMapPanePos()))
    return this.containerPointToLatLng(point.add(this._getMapPanePos()))
  }

  /** A point in an upright pane, in container pixels. */
  _uprightPointToContainerPoint(point: Point): Point {
    if (!this._bearing && !this._pitch && !this._globeActive() && !this._terrainActive())
    return this.layerPointToContainerPoint(point)
    return point.add(this._getMapPanePos())
  }

  /**
  * Forward perspective projection: takes a screen-center-relative
  * layer-space point (post-bearing, pre-pitch) and returns the on-screen
  * projection of that ground point through the pitched virtual camera.
  * Camera height `h = (H/2) / tan(fovY/2)` with `fovY = 36.87°` (Mapbox
  * default). At pitch=0 this is the identity.
  */
  _pitchPoint(p: Point): Point {
    const theta = (this._pitch * Math.PI) / 180
    if (!theta)
    return p.clone()
    const H = this.getSize().y
    const h = (H / 2) / Math.tan((36.87 * Math.PI / 180) / 2)
    const sinT = Math.sin(theta)
    const cosT = Math.cos(theta)
    const denom = h - p.y * sinT
    // Behind the camera: nowhere on screen. Sent far below the view rather
    // than projected, which would flip it back on screen upside down.
    if (denom <= h * 1e-3)
    return new Point(p.x < 0 ? -1e7 : 1e7, 1e7)
    const sx = h * p.x / denom
    const sy = h * p.y * cosT / denom
    return new Point(sx, sy)
  }

  /**
  * Inverse of `_pitchPoint`: takes a screen-center-relative screen-space
  * point and reverse-perspective-projects it onto the tilted ground plane,
  * returning the screen-center-relative layer-space (post-bearing, pre-pitch)
  * coordinate. At pitch=0 this is the identity.
  */
  _unpitchPoint(p: Point): Point {
    const theta = (this._pitch * Math.PI) / 180
    if (!theta)
    return p.clone()
    const H = this.getSize().y
    const h = (H / 2) / Math.tan((36.87 * Math.PI / 180) / 2)
    const sinT = Math.sin(theta)
    const cosT = Math.cos(theta)
    // Derived in task notes: solving sy = h*ly*cos/(h - ly*sin) for ly,
    // then back-substituting for lx.
    //
    // A point at or above the horizon has no ground under it; it is taken as
    // just below the horizon, the furthest ground that direction reaches.
    const horizon = -h * cosT / sinT
    if (p.y < horizon + 0.5)
    p = new Point(p.x, horizon + 0.5)
    const denom = h * cosT + p.y * sinT
    if (Math.abs(denom) < 1e-6)
    return p.clone()
    const ly = p.y * h / denom
    const lx = p.x * h * cosT / denom
    return new Point(lx, ly)
  }

  _moved(): boolean {
    const pos = this._getMapPanePos()
    return !!pos && !pos.equals([0, 0])
  }

  _getTopLeftPoint(center?: any, zoom?: number): Point {
    const pixelOrigin = center && zoom !== undefined
    ? this._getNewPixelOrigin(center, zoom)
    : this.getPixelOrigin()
    return pixelOrigin.subtract(this._getMapPanePos())
  }

  _getNewPixelOrigin(center: any, zoom?: number): Point {
    const viewHalf = this.getSize()._divideBy(2)
    const origin = this.project(center, zoom)._subtract(viewHalf)._add(this._getMapPanePos())
    // Whole pixels keep raster tiles crisp at an integer zoom, where they are
    // drawn one to one. At a fractional zoom every tile is scaled anyway, and
    // rounding only makes the camera step: through a smooth wheel or pinch
    // zoom the point under the cursor wobbled by up to a pixel from one frame
    // to the next, and everything on the map wobbled with it.
    return Number.isInteger(zoom ?? this._zoom) ? origin._round() : origin
  }

  _latLngToNewLayerPoint(latlng: any, zoom: number, center: any): Point {
    const topLeft = this._getNewPixelOrigin(center, zoom)
    return this.project(latlng, zoom)._subtract(topLeft)
  }

  _latLngBoundsToNewLayerBounds(latLngBounds: LatLngBounds, zoom: number, center: any): Bounds {
    const topLeft = this._getNewPixelOrigin(center, zoom)
    return new Bounds([
    this.project(latLngBounds.getSouthWest(), zoom)._subtract(topLeft),
    this.project(latLngBounds.getNorthWest(), zoom)._subtract(topLeft),
    this.project(latLngBounds.getSouthEast(), zoom)._subtract(topLeft),
    this.project(latLngBounds.getNorthEast(), zoom)._subtract(topLeft),
    ])
  }

  _getCenterLayerPoint(): Point {
    return this.containerPointToLayerPoint(this.getSize()._divideBy(2))
  }

  _getCenterOffset(latlng: any): Point {
    return this.latLngToLayerPoint(latlng).subtract(this._getCenterLayerPoint())
  }

  _limitCenter(center: LatLng, zoom: number, bounds?: LatLngBounds | null): LatLng {
    if (!bounds)
    return center
    const centerPoint = this.project(center, zoom)
    const viewHalf = this.getSize().divideBy(2)
    const viewBounds = new Bounds(centerPoint.subtract(viewHalf), centerPoint.add(viewHalf))
    const offset = this._getBoundsOffset(viewBounds, bounds, zoom)

    if (Math.abs(offset.x) <= 1 && Math.abs(offset.y) <= 1)
    return center

    return this.unproject(centerPoint.add(offset), zoom)
  }

  _limitOffset(offset: Point, bounds?: LatLngBounds | null): Point {
    if (!bounds)
    return offset
    const viewBounds = this.getPixelBounds()
    const newBounds = new Bounds(viewBounds.min.add(offset), viewBounds.max.add(offset))
    return offset.add(this._getBoundsOffset(newBounds, bounds))
  }

  _getBoundsOffset(pxBounds: Bounds, maxBounds: LatLngBounds, zoom?: number): Point {
    const projectedMaxBounds = new Bounds(
    this.project(maxBounds.getNorthEast(), zoom),
    this.project(maxBounds.getSouthWest(), zoom),
    )
    const minOffset = projectedMaxBounds.min.subtract(pxBounds.min)
    const maxOffset = projectedMaxBounds.max.subtract(pxBounds.max)
    const dx = this._rebound(minOffset.x, -maxOffset.x)
    const dy = this._rebound(minOffset.y, -maxOffset.y)
    return new Point(dx, dy)
  }

  _rebound(left: number, right: number): number {
    return left + right > 0
    ? Math.round(left - right) / 2
    : Math.max(0, Math.ceil(left)) - Math.max(0, Math.floor(right))
  }

  _limitZoom(zoom: number): number {
    const min = this.getMinZoom()
    const max = this.getMaxZoom()
    const snap = this.options.zoomSnap!
    if (snap)
    zoom = Math.round(zoom / snap) * snap
    return Math.max(min, Math.min(max, zoom))
  }

  _onPanTransitionStep(): void {
    this.fire('move')
  }

  _onPanTransitionEnd(): void {
    this._mapPane.classList.remove('tsmap-pan-anim')
    this.fire('moveend')
  }

  _tryAnimatedPan(center: any, options?: any): boolean {
    // Round the globe, an offset on screen reaches somewhere else than the
    // same offset on the flat map: go to the centre itself, the short way
    // round.
    if (this._globeActive() && this._loaded) {
      const target = new LatLng(center)
      const here = this.getCenter()
      const lng = here.lng + ((((target.lng - here.lng + 180) % 360) + 360) % 360) - 180
      this._glideCenter(this.project(here, this._zoom), this.project(new LatLng(target.lat, lng), this._zoom), options ?? {})
      return true
    }
    const offset = this._getCenterOffset(center)._trunc()
    if (options?.animate !== true && !this.getSize().contains(offset))
    return false
    this.panBy(offset, options)
    return true
  }

  _createAnimProxy(): void {
    this._proxy = DomUtil.create('div', 'tsmap-proxy tsmap-zoom-animated')
    this._panes.mapPane?.appendChild(this._proxy)

    this.on('zoomanim', this._animateProxyZoom, this)
    this.on('load moveend', this._animMoveEnd, this)

    DomEvent.on(this._proxy, 'transitionend', this._catchTransitionEnd, this)
  }

  _animateProxyZoom(e: any): void {
    const transform = this._proxy!.style.transform
    DomUtil.setTransform(
    this._proxy as HTMLElement,
    this.project(e.center, e.zoom),
    this.getZoomScale(e.zoom, 1),
    )
    if (transform === this._proxy!.style.transform && this._animatingZoom)
    this._onZoomTransitionEnd()
  }

  _animMoveEnd(): void {
    const c = this.getCenter()
    const z = this.getZoom()
    DomUtil.setTransform(this._proxy as HTMLElement, this.project(c, z), this.getZoomScale(z, 1))
  }

  _destroyAnimProxy(): void {
    if (this._proxy) {
      DomEvent.off(this._proxy, 'transitionend', this._catchTransitionEnd, this)
      this._proxy.remove()
      this.off('zoomanim', this._animateProxyZoom, this)
      this.off('load moveend', this._animMoveEnd, this)
      delete this._proxy
    }
  }

  _catchTransitionEnd(e: any): void {
    if (this._animatingZoom && e.propertyName.includes('transform'))
    this._onZoomTransitionEnd()
  }

  _nothingToAnimate(): boolean {
    return !this._container.getElementsByClassName('tsmap-zoom-animated').length
  }

  _tryAnimatedZoom(center: any, zoom: number, options?: any): boolean {
    if (this._animatingZoom)
      return true

    options ??= {}

    if (
      !this._zoomAnimated
      || options.animate === false
      || (prefersReducedMotion() && !options.essential)
      || Math.abs(zoom - this._zoom) > (this.options.zoomAnimationThreshold as number)
    ) {
      return false
    }

    const scale = this.getZoomScale(zoom)
    const offset = this._getCenterOffset(center)._divideBy(1 - 1 / scale)

    if (options.animate !== true && !this.getSize().contains(offset))
      return false

    this._animateZoomAround(new LatLng(center), zoom, {
      duration: options.duration,
      noMoveStart: options.noMoveStart,
      easing: options.easing,
      around: options.around,
      essential: options.essential,
    })
    return true
  }

  /**
   * Zoom to `zoom` over a few frames, ending centred on `center`, with the one
   * point that does not move on screen held exactly still throughout.
   *
   * This replaced a CSS transition on the tile levels. A transition is cheap,
   * but everything the browser interpolates is invisible to script, so
   * anything drawn by the map itself — labels above all — could only be put
   * right when the transition ended. Labels sat frozen at their old positions
   * while the streets under them grew, then jumped: the single most visible
   * difference from Apple Maps or Google Maps.
   *
   * Driving the camera from here instead means every frame is a real camera
   * position, the same as a wheel or pinch gesture produces, and every layer
   * follows it through the ordinary `zoom` / `move` events.
   *
   * The fixed point is solved for rather than tracked: a zoom from centre C0
   * to C1 by a scale `s` holds still the point `d` from the centre satisfying
   * `(C0 + d)·s = C1 + d`. Interpolating the zoom and re-deriving the centre
   * from that point each frame keeps it pinned — a straight lerp of the centre
   * lets it swim, which is what makes a double-click zoom feel like it missed.
   *
   * Calling `_animateZoomAround` while another animated zoom is already in
   * flight retargets smoothly in place without firing a premature `zoomend` /
   * `zoomstart` pair, so rapid `+`/`-` clicks or double-clicks glide seamlessly
   * into the combined target.
   */
  _resolvePaddingSides(options?: {
    padding?: number | [number, number] | Point | { top?: number, bottom?: number, left?: number, right?: number }
    paddingTopLeft?: [number, number] | Point
    paddingBottomRight?: [number, number] | Point
    _paddingApplied?: boolean
  }): { top: number, bottom: number, left: number, right: number } {
    if (options?._paddingApplied)
      return { top: 0, bottom: 0, left: 0, right: 0 }
    if (options && (options.paddingTopLeft !== undefined || options.paddingBottomRight !== undefined)) {
      const tl = new Point(options.paddingTopLeft ?? [0, 0])
      const br = new Point(options.paddingBottomRight ?? [0, 0])
      return { top: tl.y, left: tl.x, bottom: br.y, right: br.x }
    }
    const p = options?.padding
    if (p !== undefined) {
      if (typeof p === 'number') {
        const v = Number.isFinite(p) ? Math.max(0, p) : 0
        return { top: v, bottom: v, left: v, right: v }
      }
      if (p instanceof Point || Array.isArray(p)) {
        const pt = new Point(p)
        return { top: pt.y, bottom: pt.y, left: pt.x, right: pt.x }
      }
      if (p && typeof p === 'object') {
        return {
          top: Number(p.top ?? 0) || 0,
          bottom: Number(p.bottom ?? 0) || 0,
          left: Number(p.left ?? 0) || 0,
          right: Number(p.right ?? 0) || 0,
        }
      }
    }
    return this._padding ? { ...this._padding } : { top: 0, bottom: 0, left: 0, right: 0 }
  }

  _resolvePaddingOffset(options?: {
    padding?: number | [number, number] | Point | { top?: number, bottom?: number, left?: number, right?: number }
    paddingTopLeft?: [number, number] | Point
    paddingBottomRight?: [number, number] | Point
    _paddingApplied?: boolean
  }): Point {
    const sides = this._resolvePaddingSides(options)
    return new Point((sides.right - sides.left) / 2, (sides.bottom - sides.top) / 2)
  }

  _animateZoomAround(
    center: LatLng,
    zoom: number,
    options?: {
      duration?: number
      noMoveStart?: boolean
      easing?: EasingFunction
      around?: Point
      essential?: boolean
    },
  ): void {
    const retargeting = !!this._zoomAnimActive && !!this._camAnim?.isRunning()

    if (prefersReducedMotion() && !options?.essential) {
      this._stop()
      this._moveStart(true, options?.noMoveStart ?? false)
      this._move(center, zoom)
      this._moveEnd(true)
      return
    }

    if (retargeting) {
      this._zoomRetargeting = true
      this._camAnim?.stop()
      this._zoomRetargeting = false
    }
    else {
      this._stop()
    }

    const startZoom = this._zoom
    const startCenter = this.getCenter()
    const scale = this.getZoomScale(zoom, startZoom)
    const from = this.project(startCenter, startZoom)
    const to = this.project(center, zoom)

    // When an explicit screen `around` point is supplied (double-click,
    // pinch spring-back, setZoomAround), anchor directly on the ground so the
    // point stays pinned even under bearing or pitch.
    const aroundPt = options?.around
    const aroundLatLng = aroundPt ? this.containerPointToLatLng(aroundPt) : null

    // Otherwise solve for the fixed point from (C0, z0) -> (C1, z1).
    let pivot: Point | null = null
    let pivotLatLng: LatLng | null = null
    if (!aroundLatLng && Math.abs(scale - 1) > 1e-6) {
      pivot = to.subtract(from.multiplyBy(scale)).divideBy(scale - 1)
      // A still point far off screen means a zoom that is mostly a pan; the
      // pinned-point maths is exact there too, but the path it implies swings
      // wide. Fall back to zoom-compensated interpolation.
      const size = this.getSize()
      if (Math.abs(pivot.x) > size.x * 2 || Math.abs(pivot.y) > size.y * 2)
        pivot = null
      else
        pivotLatLng = this.unproject(from.add(pivot), startZoom)
    }
    const fromCenterPx = from
    const toCenterPx = this.project(center, startZoom)
    const zoomScaleDenom = 1 - 2 ** (startZoom - zoom)

    const frameCenter = (z: number, t: number): LatLng => {
      if (aroundLatLng && aroundPt)
        return this.unproject(this.project(aroundLatLng, z).subtract(this._groundOffset(aroundPt)), z)
      if (pivot && pivotLatLng)
        return this.unproject(this.project(pivotLatLng, z).subtract(pivot), z)
      const centerT = Math.abs(zoomScaleDenom) > 1e-6 ? (1 - 2 ** (startZoom - z)) / zoomScaleDenom : t
      return this.unproject(fromCenterPx.add(toCenterPx.subtract(fromCenterPx).multiplyBy(centerT)), startZoom)
    }

    // Scale duration gently with zoom distance when not explicitly configured:
    // small nudges feel snappy (~240ms), 1 level is 320ms, big jumps glide (~480ms).
    const delta = Math.abs(zoom - startZoom)
    const adaptiveDuration = Math.round(Math.min(480, Math.max(240, 210 + delta * 110)))
    const duration = options?.duration ?? (this.options.zoomAnimationDuration as number | undefined) ?? adaptiveDuration

    this._zoomAnimTarget = zoom
    this._zoomAnimActive = true
    if (!retargeting)
      this._moveStart(true, options?.noMoveStart ?? false)

    // Pre-warm destination tiles immediately on frame 0 for nearby zoom hops
    // (<= 2 levels) so crisp tiles are ready as soon as the animation settles.
    if (delta > 0.15 && delta <= 2.1)
      this.fire('zoomtarget', { center, zoom })

    this._getCamAnim().run({
      duration,
      easing: options?.easing ?? easeSmooth,
      onFrame: ({ t }) => {
        const z = startZoom + (zoom - startZoom) * t
        if (z < startZoom)
          this._relaxPitchForGlobeZoom(z)
        this._move(frameCenter(z, t), z, { round: false, zoomAnim: true })
      },
      onEnd: (completed) => {
        if (this._zoomRetargeting)
          return
        this._zoomAnimTarget = undefined
        this._zoomAnimActive = false
        if (completed) {
          if (zoom < startZoom)
            this._relaxPitchForGlobeZoom(zoom)
          this._move(center, zoom)
        }
        this._moveEnd(true)
      },
    })
  }

  /**
   * When zooming out on a globe-projected map from a tilted 3D city toward the
   * globe hand-over (zoom 9 -> 6), smoothly level the camera to 0° so the flat
   * map meets the sphere upright instead of cross-fading a skewed 60° trapezoid.
   */
  _relaxPitchForGlobeZoom(zoom: number): void {
    if (!this._pitch || !this._isGlobeProjection() || zoom >= 9)
      return
    const t = Math.max(0, Math.min(1, (zoom - 6) / 3))
    const maxPitch = (this.options.maxPitch ?? 85) * (t * t * (3 - 2 * t))
    if (this._pitch > maxPitch) {
      this._pitch = maxPitch < 0.05 ? 0 : maxPitch
      this._applyCameraTransform()
      this.fire('pitch', { pitch: this._pitch })
    }
  }

  _animateZoom(center: LatLng, zoom: number, startAnim?: boolean, noUpdate?: boolean): void {
    if (!this._mapPane)
    return

    if (startAnim) {
      this._animatingZoom = true
      this._animateToCenter = center
      this._animateToZoom = zoom
      this._mapPane.classList.add('tsmap-zoom-anim')
    }

    this.fire('zoomanim', { center, zoom, noUpdate })

    if (!this._tempFireZoomEvent)
    this._tempFireZoomEvent = this._zoom !== this._animateToZoom

    this._move(this._animateToCenter as LatLng, this._animateToZoom as number, undefined, true)

    this._transitionEndTimer = setTimeout(this._onZoomTransitionEnd.bind(this), 250)
  }

  _onZoomTransitionEnd(): void {
    if (!this._animatingZoom)
    return

    this._mapPane?.classList.remove('tsmap-zoom-anim')
    this._animatingZoom = false

    this._move(this._animateToCenter as LatLng, this._animateToZoom as number, undefined, true)

    if (this._tempFireZoomEvent)
    this.fire('zoom')
    delete this._tempFireZoomEvent

    this.fire('move')

    this._moveEnd(true)
  }

  addLayer(layer: Layer): this {
    if (!(layer as any)._layerAdd)
      throw new Error('The provided object is not a Layer.')

    const id = Util.stamp(layer)
    if (this._layers[id])
      return this
    this._layers[id] = layer;

    (layer as any)._mapToAdd = this

    // Subscribe before setup: beforeAdd/onAdd can emit synchronous failures.
    this._hqTelemetry?.watchLayer(layer)
    layer.beforeAdd(this)
    this.whenReady((layer as any)._layerAdd, layer)
    return this
  }

  removeLayer(layer: Layer): this {
    const id = Util.stamp(layer)
    if (!this._layers[id])
      return this

    if (this._loaded)
      layer.onRemove(this)

    // A layer removed before the first setView never emits layerremove.
    this._hqTelemetry?.unwatchLayer(layer)
    delete this._layers[id]

    if (this._loaded) {
      this.fire('layerremove', { layer })
      layer.fire('remove')
    }

    (layer as any)._map = (layer as any)._mapToAdd = null
    return this
  }

  hasLayer(layer: Layer): boolean {
    return Util.stamp(layer) in this._layers
  }

  eachLayer(method: (layer: Layer) => void, context?: unknown): this {
    for (const layer of Object.values(this._layers) as Layer[])
      method.call(context, layer)
    return this
  }

  _addLayers(layers?: Layer | Layer[]): void {
    const arr = layers ? (Array.isArray(layers) ? layers : [layers]) : []
    for (const layer of arr)
      this.addLayer(layer)
  }

  _addZoomLimit(layer: Layer): void {
    const opts = layer.options as any
    if (!Number.isNaN(opts?.maxZoom) || !Number.isNaN(opts?.minZoom)) {
      this._zoomBoundLayers[Util.stamp(layer)] = layer
      this._updateZoomLevels()
    }
  }

  _removeZoomLimit(layer: Layer): void {
    const id = Util.stamp(layer)
    if (this._zoomBoundLayers[id]) {
      delete this._zoomBoundLayers[id]
      this._updateZoomLevels()
    }
  }

  _updateZoomLevels(): void {
    let minZoom = Infinity
    let maxZoom = -Infinity
    const oldZoomSpan = this._getZoomSpan()

    for (const l of Object.values(this._zoomBoundLayers) as any[]) {
      const options = l.options
      minZoom = Math.min(minZoom, options.minZoom ?? Infinity)
      maxZoom = Math.max(maxZoom, options.maxZoom ?? -Infinity)
    }

    this._layersMaxZoom = maxZoom === -Infinity ? undefined : maxZoom
    this._layersMinZoom = minZoom === Infinity ? undefined : minZoom

    if (oldZoomSpan !== this._getZoomSpan())
      this.fire('zoomlevelschange')

    if (this.options.maxZoom === undefined && this._layersMaxZoom && this.getZoom() > this._layersMaxZoom)
      this.setZoom(this._layersMaxZoom)
    if (this.options.minZoom === undefined && this._layersMinZoom && this.getZoom() < this._layersMinZoom)
      this.setZoom(this._layersMinZoom)
  }

  // ---------- style-document API ----------

  // Replace the whole style. Emits `styledata` once the new style is live.
  // When both previous and next styles are set and `opts.diff` is true
  // (default), only the minimum diff commands are applied.
  setStyle(style: StyleSpec | string, opts?: { diff?: boolean, validate?: boolean }): this {
    // A URL is fetched and re-entered as an object. The map is left as it is
    // until the document arrives — blanking it first would flash the old style
    // away for a load that might fail.
    if (typeof style === 'string') {
      const token = (this._styleLoadToken = (this._styleLoadToken ?? 0) + 1)
      this._resourceFetch('Style')(style)
        .then((response) => {
          if (!response.ok)
            throw new Error(`HTTP ${response.status} fetching style ${style}`)
          return response.json()
        })
        .then((spec) => {
          // A slower earlier request must not overwrite a later style.
          if (token !== this._styleLoadToken)
            return
          this._landStyle(() => this.setStyle(spec as StyleSpec, opts))
          this._styleUrl = style
        })
        .catch((error) => {
          this._styleCarry = undefined
          this.fire('error', { error, style })
        })
      this._styleCarry ??= []
      return this
    }

    // A style may carry request headers for its own hosts (a key), in place
    // before its TileJSON and tiles are asked for.
    const carried = styleRequestHeaders(style)
    if (carried !== this._styleRequestHeaders) {
      this._styleRequestHeaders = carried
      this._recomposeRequests()
    }

    // Sources named by a TileJSON (`url: 'https://…/tiles.json'`, as Mapbox
    // and MapLibre styles write them) are read first, and the style set once
    // they are, as for a style URL.
    if (tileJSONSources(style).length) {
      const token = (this._styleLoadToken = (this._styleLoadToken ?? 0) + 1)
      resolveStyleSources(style, this._resourceFetch('Source'))
        .then((resolved) => {
          if (token !== this._styleLoadToken)
            return
          // Loaded from a style URL, it keeps saying so.
          const url = this._styleUrl
          this._landStyle(() => this.setStyle(resolved, opts))
          this._styleUrl = url
        })
        .catch((error) => {
          this._styleCarry = undefined
          this.fire('error', { error, style })
        })
      this._styleCarry ??= []
      return this
    }

    // Any in-flight style URL is now stale, and this style was not loaded
    // from one — unless it is that URL's document, which says so on arrival.
    this._styleUrl = undefined
    this._styleLoadToken = (this._styleLoadToken ?? 0) + 1
    // A style set outright replaces what was added for one still loading.
    this._styleCarry = undefined

    const useDiff = opts?.diff !== false
    const validate = opts?.validate !== false

    if (useDiff && this._style) {
      const diff = diffStyles(this._style.spec, style)
      const resetCmd = diff.commands.find(c => c.command === 'setStyle')
      if (!resetCmd) {
        if (diff.commands.length)
          this._crossfadeTiles()
        // Apply command-by-command, then push the result at each affected source host once.
        // Deduplicating by host avoids repainting every tile once per changed layer
        // during a theme swap. Background is synced once below.
        const syncByHost = new globalThis.Map<string, string>()
        for (const cmd of diff.commands) {
          this._applyStyleCommand(cmd)
          if (
            cmd.command === 'setPaintProperty'
            || cmd.command === 'setLayoutProperty'
            || cmd.command === 'setFilter'
            || cmd.command === 'setLayerZoomRange'
          ) {
            const layerId = cmd.args?.[0]
            if (typeof layerId !== 'string')
              continue
            const spec = this._style?.layerSpecs.get(layerId) as any
            if (!spec || spec.type === 'background')
              continue
            if (spec.source) {
              const hostKey = spec.type === 'hillshade'
                ? `hillshade:${spec.source}`
                : spec.type === 'raster'
                  ? `raster:${spec.source}`
                  : `vector:${spec.source}`
              syncByHost.set(hostKey, layerId)
            }
          }
        }
        for (const layerId of syncByHost.values())
          this._syncStyleLayer(layerId)

        // Root metadata has no commands of its own — nothing renders from it —
        // but `getStyle()` is expected to report the style that was set, and
        // without this a diffed swap keeps answering with the old style's name.
        this._style.spec.name = style.name
        this._style.spec.metadata = style.metadata
        this._syncStyleBackground()
        this.fire('styledata')
        this._fireStyleLoad()
        return this
      }
      // Fall through to full reset.
    }

    // Tear down any existing style-layer hosts.
    if (this._style) {
      for (const host of this._style.sourceLayers.values()) {
        (this as any).removeLayer(host as any)
      }
    }

    this._style = new Style(style, { validate })
    for (const [sourceId, source] of Object.entries(this._style.spec.sources)) {
      const host = this._makeSourceLayer(sourceId, source as SourceSpecification)
      // A source may legitimately contribute no rendering layer — a DEM with
      // no `hillshade` over it is data for terrain, not a picture.
      if (!host)
        continue
      this._installFeatureStateLookup(sourceId, host);
      (this as any).addLayer(host as any)
    }
    this._loadSprite()
    this._initGlyphSource()
    this._syncStyleBackground()
    this.fire('styledata')
    this._fireStyleLoad()
    return this
  }

  /**
   * `style.load`: a whole style is in place, as Mapbox and MapLibre say it —
   * the moment to add sources and layers of the page's own.
   *
   * A microtask late, as theirs is asynchronous. A style given to the
   * constructor with nothing to fetch is in place before the constructor
   * returns, and fired then, `map.on('style.load', …)` on the next line never
   * heard it. A style replaced in the meantime fires for the one that won.
   */
  /**
   * Set a style that has just arrived, then put back the sources and layers
   * added while it was on its way.
   *
   * A page — or a framework binding, whose `<Source>` mounts with the map —
   * adds its own data as soon as it has a map, and a style named by URL or
   * with TileJSON sources is still loading then. Setting it replaced the
   * style those additions were made to, so they vanished. The carry is taken
   * out first, so the style's own add/remove commands don't touch it; a
   * style that goes on loading (a URL whose document has TileJSON sources)
   * keeps carrying it.
   */
  _landStyle(set: () => void): void {
    const carry = this._styleCarry
    this._styleCarry = undefined
    set()
    // `set` may have started another load, which carries on from here.
    const pending = this._styleCarry as typeof carry
    if (pending) {
      pending.unshift(...(carry ?? []))
      return
    }
    for (const item of carry ?? []) {
      if (item.kind === 'source') {
        if (!this._style?.spec.sources[item.id])
          this.addSource(item.id, item.spec)
      }
      else if (!this.getStyleLayer(item.layer.id)) {
        this.addStyleLayer(item.layer, item.before)
      }
    }
  }

  /**
   * Lay a copy of the map's picture over itself and fade the copy out.
   *
   * Called just before a style is applied in place, so the map underneath
   * repaints in the new style while the old picture dissolves over it: every
   * tile, the labels drawn above them and the 3D buildings. Each copy sits
   * next to what it copies, in the same container, so it lines up exactly.
   * Moving the map ends the fade at once rather than letting the copies
   * drift. A canvas the browser will not let us read is left to switch.
   */
  _crossfadeTiles(): void {
    const duration = this.options.styleTransition ?? 300
    const pane = this._mapPane
    if (!this._loaded || !pane || duration <= 0 || prefersReducedMotion())
      return
    if (typeof pane.querySelectorAll !== 'function' || typeof requestAnimationFrame !== 'function')
      return

    const copies: HTMLCanvasElement[] = []
    const lay = (copy: HTMLCanvasElement | null, over: HTMLCanvasElement): void => {
      if (!copy || !over.parentNode)
        return
      // Placed as the original is, but without its classes: those carry the
      // tile's own fade-in, which would fight this one.
      if (copy.style) {
        copy.style.cssText = over.style?.cssText ?? ''
        const placed = typeof getComputedStyle === 'function' ? getComputedStyle(over) : null
        copy.style.position = 'absolute'
        copy.style.left = placed?.left && placed.left !== 'auto' ? placed.left : '0px'
        copy.style.top = placed?.top && placed.top !== 'auto' ? placed.top : '0px'
        copy.style.opacity = '1'
        copy.style.pointerEvents = 'none'
      }
      copy.className = 'tsmap-tile-fade'
      copy.setAttribute('aria-hidden', 'true')
      over.parentNode.insertBefore(copy, over.nextSibling)
      copies.push(copy)
    }
    const copyOf = (src: HTMLCanvasElement): HTMLCanvasElement | null => {
      if (!src.width || !src.height)
        return null
      try {
        const copy = document.createElement('canvas')
        copy.width = src.width
        copy.height = src.height
        const ctx = copy.getContext('2d')
        if (!ctx)
          return null
        ctx.drawImage(src, 0, 0)
        return copy
      }
      catch {
        return null
      }
    }

    const flat = pane.querySelectorAll('canvas.tsmap-tile, canvas.tsmap-symbol-overlay') as NodeListOf<HTMLCanvasElement>
    for (const canvas of Array.from(flat)) {
      lay(copyOf(canvas), canvas)
    }
    for (const layer of Object.values(this._layers ?? {}) as any[]) {
      const buildings = layer?._buildingOverlay
      if (buildings?.canvas && typeof buildings.snapshot === 'function')
        lay(buildings.snapshot(), buildings.canvas)
    }
    if (!copies.length)
      return

    let done = false
    const remove = (): void => {
      if (done)
        return
      done = true
      this.off('movestart zoomstart', remove)
      for (const copy of copies) {
        copy.width = 0
        copy.height = 0
        copy.remove()
      }
    }
    this.on('movestart zoomstart', remove)
    // Two frames, so the map has repainted under the copies before they go.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (done)
        return
      for (const copy of copies) {
        copy.style.transition = `opacity ${duration}ms cubic-bezier(0.33, 0, 0.2, 1)`
        copy.style.opacity = '0'
      }
      setTimeout(remove, duration + 50)
    }))
  }

  _fireStyleLoad(): void {
    const token = this._styleLoadToken
    queueMicrotask(() => {
      if (token === this._styleLoadToken && this._style)
        this.fire('style.load')
    })
  }

  /**
   * Paint the map's backdrop the same colour the style paints its tiles.
   *
   * A tile grid is momentarily incomplete during a zoom — most visibly zooming
   * out, where the old tiles scale down and leave the edges bare — and
   * whatever is behind them shows through. When that colour differs from the
   * style's own `background` layer, every one of those gaps flashes a
   * different shade, which reads as the map flickering.
   *
   * The chrome's `--tsmap-tile-bg` is a sensible default for a map with no
   * style; once a style says what the ground looks like, it wins. Set inline
   * so it also survives a theme switch, and removed again when the style has
   * no background layer to speak for it.
   */
  _syncStyleBackground(): void {
    const container = this._container
    if (!container)
      return

    // Only ever undo what this set. It runs on every zoomend, and removing the
    // property unconditionally wiped a background the HOST page had put on the
    // container -- a choropleth with no style at all lost its sea colour on the
    // first fitBounds. The host's own value is kept aside the first time a style
    // overrides it, and put back when the style stops speaking for the ground.
    const colour = this._styleBackgroundColor()
    if (colour) {
      if (this._hostBackground === undefined)
        this._hostBackground = container.style.backgroundColor
      container.style.backgroundColor = colour
    }
    else if (this._hostBackground !== undefined) {
      container.style.backgroundColor = this._hostBackground
      this._hostBackground = undefined
    }
  }

  /** The style's background colour, resolved at the current zoom. */
  _styleBackgroundColor(): string | undefined {
    const layers = this._style?.spec.layers
    if (!layers)
      return undefined

    // The last background layer wins, matching paint order.
    let spec: any
    for (const layer of layers) {
      if (layer.type === 'background')
        spec = layer
    }
    if (!spec || spec.layout?.visibility === 'none')
      return undefined

    const value = spec.paint?.['background-color']
    if (value === undefined)
      return undefined
    if (typeof value === 'string')
      return value

    // Data-driven backgrounds are rare but legal, and zoom is the only input
    // a background layer has.
    try {
      const resolved = evaluateStyleExpression(value, { zoom: this.getZoom() }, 'color')
      return typeof resolved === 'string' ? resolved : undefined
    }
    catch {
      return undefined
    }
  }

  /**
   * Wire up the style's glyph server.
   *
   * Labels are drawn with the system's own text engine, which is sharper on a
   * canvas than resampling a distance field and needs no network — so this is
   * not how text normally reaches the screen. It is the answer for the case
   * local fonts cannot serve: a style whose typeface the viewer does not have
   * installed. Ranges are fetched on demand, since a font stack is 65,536 code
   * points and a map shows a handful of blocks.
   *
   * Reachable as `map.getGlyphSource()`.
   */
  _initGlyphSource(): void {
    const glyphs = this._style?.spec.glyphs
    if (typeof glyphs !== 'string' || !glyphs) {
      this._glyphSource = undefined
      return
    }

    this._glyphSource = new GlyphSource(glyphs, { fetch: this._resourceFetch('Glyphs') as typeof fetch })
  }

  /**
   * Replace the `transformRequest` hook. It applies to every request made
   * from now on, tiles included, without reloading the style: a token that
   * expires is swapped here. `null` removes it.
   */
  setTransformRequest(transform: RequestTransformFunction | null | undefined): this {
    if ((transform ?? undefined) === this.options.transformRequest)
      return this
    this.options.transformRequest = transform ?? undefined
    this._recomposeRequests()
    return this
  }

  /** Replace `requestHeaders`, from the next request on. `null` removes them. */
  setRequestHeaders(requestHeaders: RequestHeaders | null | undefined): this {
    // Bindings call this with every render's object: the same headers by value change nothing.
    if (JSON.stringify(requestHeaders ?? undefined) === JSON.stringify(this.options.requestHeaders))
      return this
    this.options.requestHeaders = requestHeaders ?? undefined
    this._recomposeRequests()
    return this
  }

  /** The one hook requests go through: `transformRequest`, over the map's `requestHeaders`, over the style's. */
  _recomposeRequests(): void {
    this._transformRequest = composeTransform(this.options.transformRequest, mergeRequestHeaders(this._styleRequestHeaders, this.options.requestHeaders))
  }

  /**
   * A fetch for one kind of resource: through the `transformRequest` hook as
   * it is when each request is made, and reading downloaded maps first by
   * the URL before the hook.
   */
  _resourceFetch(resourceType: ResourceType): (url: string, init?: RequestInit) => Promise<Response> {
    return transformingFetch(() => this._transformRequest, resourceType, offlineFetch)
  }

  /**
   * The fetch PMTiles archives are read with, while a `transformRequest`
   * hook is set: each range request goes through the hook as `Tile`.
   * Undefined without a hook, so archives are shared as before. One function
   * per map, so its archive readers are opened once.
   */
  _archiveFetch(): ((url: string, init: RequestInit) => Promise<Response>) | undefined {
    if (!this._transformRequest)
      return undefined
    this._archiveFetcher ??= (url, init) => {
      const request = transformRequestFor(this._transformRequest, url, 'Tile')
      return fetch(request?.url ?? url, requestInitFor(request, init))
    }
    return this._archiveFetcher
  }

  /**
   * The style's glyph server, if it declared one.
   *
   * Returns undefined for a style with no `glyphs` URL — which is most of
   * them, and not a problem: system fonts cover it.
   */
  getGlyphSource(): any {
    return this._glyphSource
  }

  /**
   * Is a font stack available to the browser's own text engine?
   *
   * The question worth asking before reaching for a glyph server: if the
   * viewer already has the font, drawing it natively is both sharper and free.
   */
  isFontAvailable(textFont: string | string[] | undefined): boolean {
    const fonts = (globalThis as any).document?.fonts
    if (!fonts || typeof fonts.check !== 'function')
      return true

    const names = Array.isArray(textFont) ? textFont : textFont ? [textFont] : []
    if (!names.length)
      return true

    try {
      // A family the browser cannot resolve falls back silently, so `check`
      // is the only way to know before drawing.
      const { family } = resolveFontStack(names)
      return fonts.check(`16px ${family}`)
    }
    catch {
      return true
    }
  }

  /**
   * Fetch the style's sprite sheet and hand its icons to the layers.
   *
   * `sprite` was validated and then ignored, so `icon-image` silently drew
   * nothing for any real-world style. Loading is asynchronous and deliberately
   * not awaited by `setStyle`: the basemap should draw as soon as its tiles
   * arrive rather than waiting on a sheet only the symbol layers need. Tiles
   * are repainted when it lands.
   */
  /**
   * Load the style's icons.
   *
   * `sprite` takes two forms. A single URL is the common one. The array form
   * — `[{ id, url }, …]` — lets a style layer its own icons over a vendor
   * sheet without either having to know about the other; ids from each sheet
   * are namespaced as `sheet:icon`, which is how `icon-image` then names them.
   *
   * Sheets load independently and land as they arrive, so one slow or missing
   * sheet costs its own icons rather than everyone's.
   */
  _loadSprite(): void {
    const sprite = this._style?.spec.sprite
    if (!sprite)
      return

    const sheets: Array<{ id?: string, url: string }> = typeof sprite === 'string'
      ? [{ url: sprite }]
      : (Array.isArray(sprite) ? sprite.filter(s => s && typeof s.url === 'string') : [])
    if (sheets.length === 0)
      return

    const token = (this._spriteToken = (this._spriteToken ?? 0) + 1)

    for (const sheet of sheets) {
      loadSprite(sheet.url, {
        pixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio : 1,
        fetch: this._resourceFetch('SpriteJSON') as typeof fetch,
        loadImage: (url: string) => loadSpriteImage(url, transformRequestFor(this._transformRequest, url, 'SpriteImage')),
      })
        .then((loaded: any) => {
          // A style swapped while this was in flight owns the atlas now.
          if (token !== this._spriteToken || !this._style)
            return

          let added = 0
          for (const host of this._style.sourceLayers.values()) {
            const anyHost = host as any
            if (typeof anyHost.getIconAtlas !== 'function')
              continue
            added += addSpriteToAtlas(anyHost.getIconAtlas(), loaded, sheet.id)
            anyHost._repaintDecodedTiles?.()
          }

          this.fire('spriteload', {
            sprite: sheet.url,
            id: sheet.id,
            icons: Object.keys(loaded.index).length,
            added,
          })
        })
        .catch((error: unknown) => {
          // A missing sheet costs icons, not the map.
          this.fire('error', { error, sprite: sheet.url, id: sheet.id })
        })
    }
  }

  getStyle(): StyleSpec | undefined {
    return this._style?.serialize()
  }

  isStyleLoaded(): boolean {
    return !!this._style
  }

  addSource(sourceId: string, source: SourceSpecification): this {
    // Added while a style is loading: carried onto it when it lands.
    this._styleCarry?.push({ kind: 'source', id: sourceId, spec: source })
    if (!this._style) {
      this._style = new Style({ version: 8, sources: { [sourceId]: source }, layers: [] })
    }
    else {
      this._style.spec.sources[sourceId] = source
    }
    // A source named by a TileJSON (`url: 'https://…/tiles.json'`) has no
    // tiles until that is read. It is in the style meanwhile, so getStyle()
    // shows it and layers added for it wait in the style for it.
    if (this._awaitingTileJSON(sourceId)) {
      // The style's own copy: what it holds is what is checked on arrival.
      this._resolveSourceTileJSON(sourceId, this._style.spec.sources[sourceId]!)
      this.fire('styledata')
      return this
    }
    const host = this._makeSourceLayer(sourceId, source)
    if (host) {
      this._installFeatureStateLookup(sourceId, host);
      (this as any).addLayer(host as any)
    }
    this.fire('styledata')
    return this
  }

  /** The source is in the style but its TileJSON has not been read yet. */
  _awaitingTileJSON(sourceId: string): boolean {
    const spec = this._style?.spec.sources[sourceId]
    return !!spec && tileJSONSources({ sources: { [sourceId]: spec } }).length > 0
  }

  /**
  * Read a source's TileJSON, as `setStyle` does for a style's, then build it
  * with whatever layers have been added for it in the meantime.
  */
  _resolveSourceTileJSON(sourceId: string, source: SourceSpecification): void {
    resolveStyleSources({ sources: { [sourceId]: source } }, this._resourceFetch('Source'))
      .then((resolved) => {
        // Removed, replaced or swept away by a new style while it was read:
        // what arrived is for a source that is no longer there.
        if (this._style?.spec.sources[sourceId] !== source)
          return
        const spec = resolved.sources[sourceId] as SourceSpecification
        this._style.spec.sources[sourceId] = spec
        const host = this._makeSourceLayer(sourceId, spec)
        if (host) {
          this._installFeatureStateLookup(sourceId, host);
          (this as any).addLayer(host as any)
        }
        this.fire('sourcedata', { sourceId, isSourceLoaded: true })
        this.fire('styledata')
      })
      .catch((error) => {
        if (this._style?.spec.sources[sourceId] === source)
          this.fire('error', { error, sourceId })
      })
  }

  getSource(sourceId: string): SourceSpecification | undefined {
    return this._style?.spec.sources[sourceId]
  }

  removeSource(sourceId: string): this {
    if (this._styleCarry)
      this._styleCarry = this._styleCarry.filter(i => i.kind === 'source' ? i.id !== sourceId : (i.layer as { source?: string }).source !== sourceId)
    if (!this._style) return this
    const host = this._style.sourceLayers.get(sourceId)
    if (host) {
      (this as any).removeLayer(host as any)
      this._style.sourceLayers.delete(sourceId)
    }
    if (this._geoJSONSources)
      delete this._geoJSONSources[sourceId]
    delete this._style.spec.sources[sourceId]
    this.fire('styledata')
    return this
  }

  // Build the concrete hosted Layer instance for a given source spec.
  _makeSourceLayer(sourceId: string, source: SourceSpecification): unknown {
    if (source.type === 'raster') {
      const urls = source.tiles ?? []
      const url = urls[0]
      if (!url) throw new Error(`source "${sourceId}" has no tiles URL`)
      // Drawn through its `raster` layers, as a style says, and not at all
      // without one, just as a `raster-dem` with no `hillshade` is not.
      const rasterLayers = this._rasterLayersFor(sourceId)
      if (!rasterLayers.length)
        return undefined
      const tile = new StyleRasterLayer(url, {
        rasterLayers,
        tileSize: source.tileSize ?? 256,
        // Native, not display: above the source's top zoom the tiles are
        // scaled up rather than the layer being hidden.
        minNativeZoom: source.minzoom,
        maxNativeZoom: source.maxzoom,
        // TileLayer caps visibility at 18 by default, which would hide a
        // source that publishes to 19 or 20. How far a user may zoom is the
        // map's business; a style expresses per-layer limits on its layers.
        maxZoom: STYLE_LAYER_MAX_ZOOM,
        attribution: source.attribution,
        offlineCache: source.offlineCache,
      })
      this._style!.sourceLayers.set(sourceId, tile)
      return tile
    }
    if (source.type === 'vector') {
      const urls = source.tiles ?? []
      // A PMTiles archive may be named either way — `url: 'pmtiles://…'` or as
      // `tiles[0]` — and the layer reads it directly (see pmtiles/protocol.ts).
      // Any other `url` is a TileJSON this branch does not fetch.
      const url = urls[0] ?? (typeof source.url === 'string' && source.url.startsWith('pmtiles://') ? source.url : undefined)
      if (!url) throw new Error(`source "${sourceId}" has no tiles URL`)
      const styleLayers = this._style!.spec.layers
        .filter(l => l.type !== 'background' && l.type !== 'raster' && (l as any).source === sourceId)
        .map(l => this._style!.toVectorStyleLayer(l))
      // A source's zoom range is expressed in the server's tile zooms, and
      // means "tiles exist between these" — above the top the renderer
      // overzooms the last level it has. Leaflet's `maxZoom` means something
      // else entirely: hide the layer above this. Passing one as the other
      // switched the basemap off the moment you zoomed past the source's
      // maxzoom, which on a typical vector source is 14.
      //
      // `maxNativeZoom` is the option that means what the spec means. The
      // range is also shifted into the grid's own zooms, which for 512px
      // tiles are one above the server's — see `_getZoomForUrl`.
      const tileSize = (source as any).tileSize ?? 512
      const gridShift = Math.round(Math.log2(tileSize / 256))
      const vector = new VectorTileMapLayer({
        url,
        tileSize,
        minNativeZoom: source.minzoom !== undefined ? source.minzoom + gridShift : undefined,
        // `sourceMaxZoom`, not `maxNativeZoom`: the grid keeps subdividing past
        // the source's top zoom and each tile renders its own quadrant of the
        // ancestor at full resolution. Clamping the grid instead would scale a
        // finished bitmap, which is what made overzoomed labels and roads soft.
        sourceMaxZoom: source.maxzoom !== undefined ? source.maxzoom + gridShift : undefined,
        maxZoom: STYLE_LAYER_MAX_ZOOM,
        attribution: source.attribution,
        offlineCache: source.offlineCache,
        layers: styleLayers,
      })
      this._style!.sourceLayers.set(sourceId, vector)
      return vector
    }
    if (source.type === 'raster-dem') {
      const urls = source.tiles ?? []
      const url = urls[0]
      if (!url) throw new Error(`source "${sourceId}" (raster-dem) has no tiles URL`)

      // A DEM is data, not a picture: its RGB encodes elevation, and drawing
      // it straight gives the purple-and-green noise you see when a style is
      // wired up wrong. What a style does with one is ask for a `hillshade`
      // layer — or `setTerrain`, which reads the spec directly and needs no
      // layer at all.
      const hillshade = this._style!.spec.layers.find(
        l => l.type === 'hillshade' && (l as any).source === sourceId && (l as any).layout?.visibility !== 'none',
      ) as any

      // No hillshade layer means nothing to draw. The source is still
      // registered in the style — `setTerrain` reads it, and so do elevation
      // queries — it simply contributes no pixels.
      if (!hillshade)
        return undefined

      const dem = new RasterDEMLayer(url, {
        encoding: (source as any).encoding === 'terrarium' ? 'terrarium' : 'mapbox',
        tileSize: source.tileSize ?? 512,
        // Native, not display — the same distinction the raster branch draws
        // above. A DEM published to z15 has to keep shading past z15 by
        // scaling its top tiles up; requesting z16 from it returns 404s and
        // the relief drops out exactly where the map is most zoomed in.
        minNativeZoom: source.minzoom,
        maxNativeZoom: source.maxzoom,
        maxZoom: STYLE_LAYER_MAX_ZOOM,
        ...hillshadeShading(hillshade.paint ?? {}),
        attribution: source.attribution,
      })
      this._style!.sourceLayers.set(sourceId, dem)
      return dem
    }
    if (source.type === 'geojson') {
      // A `heatmap` layer over this source draws a density field, not
      // features, so it is built separately and its style layer is kept out of
      // the vector layer's list — otherwise every point would also be drawn as
      // whatever the renderer made of a heatmap paint block.
      const heatmapSpec = this._style!.spec.layers.find(
        l => l.type === 'heatmap' && (l as any).source === sourceId && (l as any).layout?.visibility !== 'none',
      ) as any

      const styleLayers = this._style!.spec.layers
        .filter(l => l.type !== 'background' && l.type !== 'raster' && l.type !== 'heatmap' && (l as any).source === sourceId)
        .map(l => this._style!.toVectorStyleLayer(l))

      // Style layers reference the source id as their `source-layer`, matching
      // how Mapbox publishes a geojson source under a single named layer.
      const layerName = sourceId
      const geojson = source as any
      let local: any
      let index: any

      if (geojson.cluster) {
        index = new GeoJSONClusterSource({
          radius: geojson.clusterRadius ?? 50,
          maxZoom: geojson.clusterMaxZoom ?? 16,
          minPoints: geojson.clusterMinPoints ?? 2,
        })
        local = clusterTileSource(index, layerName)
      }
      else {
        // The spec lets `promoteId` name a property per source layer; a
        // geojson source has the one, under its own id.
        const promoteId = typeof geojson.promoteId === 'string' ? geojson.promoteId : geojson.promoteId?.[sourceId]
        index = new GeoJSONTileSource(undefined, { layerName, buffer: geojson.buffer, promoteId, generateId: geojson.generateId })
        local = index
      }

      const layer = new VectorTileMapLayer({
        localSource: local,
        tileSize: 512,
        // Indexing depth, subdivided above — not a visibility ceiling.
        sourceMaxZoom: source.maxzoom !== undefined ? source.maxzoom + 1 : undefined,
        maxZoom: STYLE_LAYER_MAX_ZOOM,
        attribution: source.attribution,
        layers: styleLayers,
      })

      let heatmap: any
      if (heatmapSpec) {
        const paint = heatmapSpec.paint ?? {}
        const radius = typeof paint['heatmap-radius'] === 'number' ? paint['heatmap-radius'] : undefined
        const intensity = typeof paint['heatmap-intensity'] === 'number' ? paint['heatmap-intensity'] : undefined
        heatmap = new HeatmapLayer({
          radius,
          gradient: heatmapGradient(paint['heatmap-color']),
          // Intensity scales the whole field: dividing the ceiling by it is
          // what makes a higher intensity read hotter for the same points.
          max: intensity !== undefined && intensity > 0 ? 1 / intensity : undefined,
          minOpacity: paint['heatmap-opacity'],
          attribution: source.attribution,
        })
        const self = this as any
        self.addLayer(heatmap)
      }

      // Kept so `setSourceData` can reindex without rebuilding the layer.
      this._geoJSONSources ??= {}
      this._geoJSONSources[sourceId] = {
        index,
        layer,
        clustered: !!geojson.cluster,
        heatmap,
        heatmapWeightKey: heatmapSpec ? heatmapWeightKey(heatmapSpec.paint?.['heatmap-weight']) : undefined,
      }

      if (geojson.data !== undefined)
        this.setSourceData(sourceId, geojson.data)

      this._style!.sourceLayers.set(sourceId, layer)
      return layer
    }
    // Every SourceSpecification variant is handled above, so `source` has
    // narrowed to never — this is only reachable from a hand-written style
    // carrying a type the spec does not describe.
    throw new Error(`source type "${(source as { type: string }).type}" is not supported in setStyle yet`)
  }

  /**
   * Replace the data behind a `geojson` style source.
   *
   * The point of a geojson source over a static one is that it changes — a
   * live incident feed, a moving fleet, a filtered subset. This reindexes in
   * place and redraws, without tearing down and rebuilding the style layer
   * (which would flash the map and lose tile state).
   *
   * Accepts a GeoJSON object or a URL to fetch; `sourcedata` fires when the
   * new data is in.
   */
  setSourceData(sourceId: string, data: unknown): this {
    const entry = this._geoJSONSources?.[sourceId]
    if (!entry)
      throw new Error(`source "${sourceId}" is not a geojson source on this map`)
    // The style says what the source holds now, so getStyle() and the next
    // diff agree with what is drawn.
    const spec = this._style?.spec.sources[sourceId] as { data?: unknown } | undefined
    if (spec)
      spec.data = data

    const apply = (value: unknown): void => {
      const features = (value as any)?.type === 'FeatureCollection'
        ? ((value as any).features ?? [])
        : Array.isArray(value) ? value : value ? [value] : []

      if (entry.clustered)
        entry.index.load(features)
      else
        entry.index.setData(value)

      // A heatmap over the same source is fed the same update: the point of a
      // geojson source is that it changes, and a density field that kept
      // showing the first load would be worse than not drawing one.
      if (entry.heatmap) {
        entry.heatmap.setData(heatmapPoints(value, entry.heatmapWeightKey))
      }

      entry.layer.redraw?.()
      this.fire('sourcedata', { sourceId, isSourceLoaded: true })
    }

    if (typeof data === 'string') {
      this._resourceFetch('Source')(data)
        .then(response => response.json())
        .then(apply)
        .catch(error => this.fire('error', { error, sourceId }))
      return this
    }

    apply(data)
    return this
  }

  // Style-spec layer API. Note: `map.addLayer(Layer)` still works for the
  // base Layer instance via the mixin in `layer/Layer.ts`. We distinguish
  // here by the argument having a `type` string literal and an `id`.
  addStyleLayer(layer: LayerSpecification, before?: string): this {
    // Added while a style is loading: carried onto it when it lands. With no
    // style at all yet, that is the only place it can go.
    this._styleCarry?.push({ kind: 'layer', layer, before })
    if (!this._style) {
      if (this._styleCarry)
        return this
      throw new Error('addStyleLayer requires a loaded style')
    }
    const layers = this._style.spec.layers
    if (before) {
      const idx = layers.findIndex(l => l.id === before)
      if (idx >= 0) layers.splice(idx, 0, layer)
      else layers.push(layer)
    }
    else {
      layers.push(layer)
    }
    this._style.layerSpecs.set(layer.id, layer)
    // Repaint the source host so the new layer takes effect.
    if ((layer as any).source) {
      const sourceId = (layer as any).source as string
      const host = this._style.sourceLayers.get(sourceId)
      const spec = this._style.spec.sources[sourceId] as SourceSpecification | undefined
      // A source with nothing drawing it yet (a `raster-dem` added for
      // terrain, then given a `hillshade`) gets its host now, as `setStyle`
      // would have made it with the layer already there. One whose TileJSON
      // is still being read is built with this layer when it arrives.
      if (!host && spec && !this._awaitingTileJSON(sourceId)) {
        const made = this._makeSourceLayer(sourceId, spec)
        if (made) {
          this._installFeatureStateLookup(sourceId, made);
          (this as any).addLayer(made as any)
        }
      }
      else if (typeof (host as any)?.setStyleLayers === 'function') {
        // Rebuild its style-layer list.
        const next = layers
          .filter(l => l.type !== 'background' && l.type !== 'raster' && (l as any).source === (layer as any).source)
          .map(l => this._style!.toVectorStyleLayer(l))
        const hostAny = host as any
        hostAny.setStyleLayers(next)
      }
      else if (typeof (host as any)?.setRasterLayers === 'function') {
        (host as any).setRasterLayers(this._rasterLayersFor(sourceId))
      }
    }
    this.fire('styledata')
    return this
  }

  removeStyleLayer(id: string): this {
    if (this._styleCarry)
      this._styleCarry = this._styleCarry.filter(i => i.kind !== 'layer' || i.layer.id !== id)
    if (!this._style) return this
    const idx = this._style.spec.layers.findIndex(l => l.id === id)
    if (idx < 0) return this
    const removed = this._style.spec.layers.splice(idx, 1)[0]!
    this._style.layerSpecs.delete(id)
    if ((removed as any).source) {
      const host = this._style.sourceLayers.get((removed as any).source)
      if (typeof (host as any)?.setStyleLayers === 'function') {
        const next = this._style.spec.layers
          .filter(l => l.type !== 'background' && l.type !== 'raster' && (l as any).source === (removed as any).source)
          .map(l => this._style!.toVectorStyleLayer(l))
        const hostAny = host as any
        hostAny.setStyleLayers(next)
      }
      // Its last raster layer gone, a raster source draws nothing.
      else if (typeof (host as any)?.setRasterLayers === 'function') {
        (host as any).setRasterLayers(this._rasterLayersFor((removed as any).source))
      }
    }
    this.fire('styledata')
    return this
  }

  getStyleLayer(id: string): LayerSpecification | undefined {
    return this._style?.layerSpecs.get(id)
  }

  /** The style's `raster` layers over a source, in drawing order. */
  _rasterLayersFor(sourceId: string): RasterLayerSpecification[] {
    return (this._style?.spec.layers ?? []).filter(l => l.type === 'raster' && l.source === sourceId) as RasterLayerSpecification[]
  }

  setPaintProperty(layerId: string, name: string, value: unknown): this {
    this._style?.setPaintProperty(layerId, name, value)
    this._syncStyleLayer(layerId)
    this.fire('styledata')
    return this
  }

  setLayoutProperty(layerId: string, name: string, value: unknown): this {
    this._style?.setLayoutProperty(layerId, name, value)
    this._syncStyleLayer(layerId)
    this.fire('styledata')
    return this
  }

  setFilter(layerId: string, filter: unknown): this {
    this._style?.setFilter(layerId, filter)
    this._syncStyleLayer(layerId)
    this.fire('styledata')
    return this
  }

  /** Set the zoom range a style layer draws in: from `minzoom`, up to but not including `maxzoom`. */
  setLayerZoomRange(layerId: string, minzoom?: number, maxzoom?: number): this {
    this._style?.setLayerZoomRange(layerId, minzoom, maxzoom)
    this._syncStyleLayer(layerId)
    this.fire('styledata')
    return this
  }

  /**
   * Push a changed layer spec into the layer that actually draws it, and
   * repaint.
   *
   * The style document and the renderer hold separate objects: the host layer
   * was handed converted style layers when it was built, so mutating the spec
   * alone changed what `getStyle()` reports and nothing on screen. Swapping a
   * dark basemap for a light one looked like it worked — every paint property
   * updated — while the map stayed dark.
   */
  _syncStyleLayer(layerId: string): void {
    const style = this._style
    const spec = style?.layerSpecs.get(layerId) as any
    if (!style || !spec)
      return

    // A background layer has no source and no host; it paints the backdrop.
    if (spec.type === 'background') {
      this._syncStyleBackground()
      return
    }

    const sourceId = spec.source
    const host: any = sourceId ? style.sourceLayers.get(sourceId) : undefined
    // A hillshade is drawn by its DEM source's own layer, which takes its
    // paint as shading options rather than style layers.
    if (spec.type === 'hillshade' && typeof host?.setShading === 'function') {
      host.setShading(hillshadeShading(spec.paint ?? {}))
      return
    }
    // A raster layer's zoom range, visibility and paint are its source's
    // tile layer's to apply.
    if (spec.type === 'raster') {
      if (typeof host?.setRasterLayers === 'function')
        host.setRasterLayers(this._rasterLayersFor(sourceId))
      return
    }
    if (!host || typeof host.updateStyleLayers !== 'function')
      return

    const layers = style.spec.layers
      .filter(l => l.type !== 'background' && l.type !== 'raster' && (l as any).source === sourceId)
      .map(l => style.toVectorStyleLayer(l))

    host.updateStyleLayers(layers)
  }

  /**
   * Mapbox-style layer-scoped event subscription: fire `handler` only when
   * a pointer event hits a feature belonging to the named style layer.
   *
   * Signatures accepted:
   *   - `map.on(type, fn, context?)` — classic `Evented` behaviour.
   *   - `map.on(type, layerId, fn, context?)` — layer-scoped.
   *
   * The handler is called with `{ ...ev, features }` where `features` is
   * the array returned by `queryRenderedFeatures` restricted to `layerId`.
   */
  on(type: any, a?: any, b?: any, c?: any): this {
    if (typeof a === 'string' && typeof type === 'string' && typeof b === 'function') {
      const layerId = a as string
      // eslint-disable-next-line pickier/no-unused-vars
      const listener = b as (ev: any) => void
      const context = c
      const wrapped = (e: any): void => {
        if (!e || !e.containerPoint)
          return
        const hits = this.queryRenderedFeatures(e.containerPoint, { layers: [layerId] })
        if (!hits.length)
          return
        listener.call(context ?? this, Object.assign({}, e, { features: hits }))
      }
      if (!this._layerHandlers)
        this._layerHandlers = new globalThis.Map()
      const arr = this._layerHandlers.get(type) ?? []
      arr.push({ layerId, listener, wrapped, context })
      this._layerHandlers.set(type, arr)
      return (Evented.prototype as any).on.call(this, type, wrapped, this)
    }
    return (Evented.prototype as any).on.call(this, type, a, b)
  }

  off(type?: any, a?: any, b?: any, c?: any): this {
    if (typeof a === 'string' && typeof type === 'string' && typeof b === 'function') {
      const layerId = a as string
      // eslint-disable-next-line pickier/no-unused-vars
      const listener = b as (ev: any) => void
      const arr = this._layerHandlers?.get(type)
      if (arr) {
        const idx = arr.findIndex(h => h.layerId === layerId && h.listener === listener)
        if (idx >= 0) {
          const [entry] = arr.splice(idx, 1)
          const baseOff = (Evented.prototype as any).off
          baseOff.call(this, type, entry!.wrapped, this)
          if (arr.length === 0)
            this._layerHandlers!.delete(type)
          return this
        }
      }
      return this
    }
    return (Evented.prototype as any).off.call(this, type, a, b, c)
  }

  /**
   * `map.once(type, layerId, fn)` — same as `on(type, layerId, fn)` but
   * auto-removes after the first hit. Falls through to the base
   * Evented.once for the legacy `(type, fn)` signature.
   */
  once(type: any, a?: any, b?: any, c?: any): this {
    if (typeof a === 'string' && typeof type === 'string' && typeof b === 'function') {
      const layerId = a as string
      // eslint-disable-next-line pickier/no-unused-vars
      const listener = b as (ev: any) => void
      const context = c
      const self = this
      const wrapped = function onceHandler(ev: any): void {
        self.off(type, layerId, wrapped as any)
        listener.call(context ?? self, ev)
      }
      self.on(type, layerId, wrapped as any)
      return this
    }
    return (Evented.prototype as any).once.call(this, type, a, b)
  }

  /**
   * Returns features visible in the current viewport across every vector
   * source on the map. Mirrors Mapbox GL JS's `map.queryRenderedFeatures`.
   *
   * Takes Mapbox's forms: `(geometry?, options?)`, where the geometry is a
   * container-pixel point (`Point` or `[x, y]`) or a box
   * (`[[x1, y1], [x2, y2]]`), or `(options)` alone. Options are `layers` and
   * `filter`. With no geometry it returns every feature that passes, across
   * every decoded tile.
   */
  queryRenderedFeatures(geometryOrOpts?: any, maybeOpts?: any): any[] {
    if (!this._style)
      return []
    const out: any[] = []
    for (const host of this._style.sourceLayers.values()) {
      const anyHost = host as any
      if (typeof anyHost.queryRenderedFeatures === 'function') {
        // Both always passed on: `(undefined, { layers })` is a query of the
        // whole view for those layers, not of everything.
        for (const h of anyHost.queryRenderedFeatures(geometryOrOpts, maybeOpts)) out.push(h)
      }
    }
    return out
  }

  /**
   * Returns every feature in a given vector source, regardless of whether
   * it is currently painted. Restricted to tiles that have been fetched;
   * untouched tiles contribute nothing. Mirrors Mapbox GL JS's
   * `map.querySourceFeatures(sourceId, { sourceLayer, filter })`.
   */
  querySourceFeatures(
    sourceId: string,
    opts?: { sourceLayer?: string, filter?: unknown },
  ): any[] {
    if (!this._style)
      return []
    const host: any = this._style.sourceLayers.get(sourceId)
    if (!host)
      return []
    if (typeof host.querySourceFeatures !== 'function')
      return []
    return host.querySourceFeatures(opts ?? {})
  }

  // --- feature-state API ------------------------------------------------
  // Persistent per-feature state keyed by `{source, sourceLayer, id}`. Style
  // expressions read from this via `['feature-state', <key>]` — the classic
  // use case is hover/selected highlighting that shouldn't require tile
  // refetches.

  _featureStateKey(lookup: { source: string, sourceLayer?: string, id: number | string }): string {
    // Keep numbers and strings distinct so the id `1` and the id `"1"` don't
    // collide. `typeof` prefix is cheap and unambiguous.
    const idTag = typeof lookup.id === 'number' ? `n:${lookup.id}` : `s:${lookup.id}`
    // A geojson source publishes its features under its own id, and Mapbox
    // code addresses them as just `{ source, id }`. Its layer — given, or
    // the source's own name — is dropped, so every form reaches the same
    // state, even one set before the source is added.
    const geojson = this._style?.spec.sources[lookup.source]?.type === 'geojson'
    const layer = geojson || lookup.sourceLayer === lookup.source ? '' : (lookup.sourceLayer ?? '')
    return `${lookup.source}|${layer}|${idTag}`
  }

  _ensureFeatureStateMap(): globalThis.Map<string, Record<string, unknown>> {
    if (!this._featureState)
      this._featureState = new globalThis.Map()
    return this._featureState
  }

  _repaintSource(sourceId: string, id?: number | string): void {
    // Light repaint: re-rasterize tiles we already have rather than the full
    // refetch `redraw()` does. Only VectorTileMapLayer tracks decoded tiles.
    const host: any = this._style?.sourceLayers.get(sourceId)
    if (!host)
      return
    // A layer that can tell what one feature's state touches redoes only
    // that: a hover is one prism's colour, not every tile on the map.
    if (typeof host._featureStateChanged === 'function')
      host._featureStateChanged(id)
    else if (typeof host._repaintDecodedTiles === 'function')
      host._repaintDecodedTiles()
  }

  setFeatureState(
    lookup: { source: string, sourceLayer?: string, id: number | string },
    state: Record<string, unknown>,
  ): this {
    const store = this._ensureFeatureStateMap()
    const key = this._featureStateKey(lookup)
    const existing = store.get(key)
    // Nothing new: a pointer moving within the feature it is already over
    // sets the same hover again on every move.
    const entries = Object.entries(state)
    if (existing ? entries.every(([name, value]) => name in existing && Object.is(existing[name], value)) : entries.length === 0)
      return this
    if (existing)
      Object.assign(existing, state)
    else
      store.set(key, { ...state })
    this._repaintSource(lookup.source, lookup.id)
    return this
  }

  getFeatureState(lookup: { source: string, sourceLayer?: string, id: number | string }): Record<string, unknown> {
    const store = this._featureState
    if (!store)
      return {}
    const key = this._featureStateKey(lookup)
    return store.get(key) ?? {}
  }

  removeFeatureState(
    lookup: { source: string, sourceLayer?: string, id: number | string },
    key?: string,
  ): this {
    const store = this._featureState
    if (!store)
      return this
    const fullKey = this._featureStateKey(lookup)
    const existing = store.get(fullKey)
    // Nothing there to remove, so nothing to repaint.
    if (!existing || (key !== undefined && !(key in existing)))
      return this
    if (key === undefined) {
      store.delete(fullKey)
    }
    else {
      delete existing[key]
      if (Object.keys(existing).length === 0)
        store.delete(fullKey)
    }
    this._repaintSource(lookup.source, lookup.id)
    return this
  }

  // Wire a per-source feature-state lookup into the given vector-tile host so
  // its paint-pass can resolve `['feature-state', …]` without re-architecting
  // the draw path.
  _installFeatureStateLookup(sourceId: string, host: any): void {
    if (typeof host?.setFeatureStateLookup !== 'function')
      return
    host.setFeatureStateLookup((src: string, srcLayer: string, id: number | string) => {
      const store = this._featureState
      if (!store || store.size === 0)
        return EMPTY_FEATURE_STATE
      // Keyed as setFeatureState keys it, so a geojson source's features
      // find state set without a `sourceLayer`.
      return store.get(this._featureStateKey({ source: src, sourceLayer: srcLayer, id })) ?? EMPTY_FEATURE_STATE
    })
    // Let the host know which source id it represents so callbacks round-trip
    // the same key used by setFeatureState.
    if (typeof host.setSourceId === 'function')
      host.setSourceId(sourceId)
  }

  _applyStyleCommand(cmd: any): void {
    switch (cmd.command) {
      case 'addSource': {
        const [sourceId, source] = cmd.args
        if (!this._style) this._style = new Style({ version: 8, sources: {}, layers: [] }, { validate: false })
        this._style.spec.sources[sourceId] = source
        const host = this._makeSourceLayer(sourceId, source)
        if (host) {
          this._installFeatureStateLookup(sourceId, host);
          (this as any).addLayer(host as any)
        }
        break
      }
      case 'removeSource': {
        const [sourceId] = cmd.args
        this.removeSource(sourceId)
        break
      }
      case 'addLayer': {
        const [layer, before] = cmd.args
        this.addStyleLayer(layer, before)
        break
      }
      case 'removeLayer': {
        const [id] = cmd.args
        this.removeStyleLayer(id)
        break
      }
      case 'setPaintProperty': {
        const [layerId, name, value] = cmd.args
        this._style?.setPaintProperty(layerId, name, value)
        break
      }
      case 'setLayoutProperty': {
        const [layerId, name, value] = cmd.args
        this._style?.setLayoutProperty(layerId, name, value)
        break
      }
      case 'setFilter': {
        const [layerId, filter] = cmd.args
        this._style?.setFilter(layerId, filter)
        break
      }
      case 'setLayerZoomRange': {
        const [layerId, minzoom, maxzoom] = cmd.args
        this._style?.setLayerZoomRange(layerId, minzoom, maxzoom)
        break
      }
      // A style whose only change is a GeoJSON source's data.
      case 'setSourceData': {
        const [sourceId, data] = cmd.args
        this.setSourceData(sourceId, data)
        break
      }
      // Kept in the style, so getStyle() returns what was set; nothing
      // draws light or transitions yet.
      case 'setLight': {
        if (this._style)
          (this._style.spec as any).light = cmd.args[0]
        break
      }
      case 'setTransition': {
        if (this._style)
          (this._style.spec as any).transition = cmd.args[0]
        break
      }
    }
  }

  /**
  * Sets (or clears) the atmospheric fog. Pass `null` to disable. The options
  * object is stored verbatim and is ignored by the Canvas2D renderer — the
  * WebGL renderer reads it from `getFog()` when assembling frame uniforms.
  * Fires a `fogchange` event.
  *
  * Throws `RangeError` when `range[0] >= range[1]` or when `star-intensity`
  * is negative.
  */
  setFog(fog: FogOptions | null): this {
    if (fog !== null) {
      if (fog.range !== undefined) {
        const [start, end] = fog.range
        if (!(start < end))
          throw new RangeError(`setFog: range[0] (${start}) must be < range[1] (${end}).`)
      }
      if (fog['star-intensity'] !== undefined && fog['star-intensity'] < 0)
        throw new RangeError(`setFog: star-intensity must be >= 0 (got ${fog['star-intensity']}).`)
    }
    this._fog = fog === null ? null : { ...fog }
    this._updateAtmosphereOverlay()
    this.fire('fogchange', { fog: this._fog })
    return this
  }

  /** Returns the stored fog options, or `null` when fog is disabled/unset. */
  getFog(): FogOptions | null {
    return this._fog ?? null
  }

  /**
  * Sets (or clears) the sky layer. Pass `null` to disable. `fog-ground-blend`
  * and `sun-intensity` are clamped into `[0, 1]`; `NaN` anywhere in the
  * options throws `RangeError`. Fires a `skychange` event.
  */
  setSky(sky: SkyOptions | null): this {
    if (sky !== null) {
      const numericFields: (keyof SkyOptions)[] = ['fog-ground-blend', 'sun-intensity']
      for (const key of numericFields) {
        const value = sky[key] as number | undefined
        if (value !== undefined && Number.isNaN(value))
          throw new RangeError(`setSky: ${key} is NaN.`)
      }
      if (sky['sun-position'] !== undefined) {
        const [az, alt] = sky['sun-position']
        if (Number.isNaN(az) || Number.isNaN(alt))
          throw new RangeError('setSky: sun-position contains NaN.')
      }
      const normalized: SkyOptions = { ...sky }
      if (normalized['fog-ground-blend'] !== undefined)
        normalized['fog-ground-blend'] = Math.max(0, Math.min(1, normalized['fog-ground-blend']))
      if (normalized['sun-intensity'] !== undefined)
        normalized['sun-intensity'] = Math.max(0, Math.min(1, normalized['sun-intensity']))
      this._sky = normalized
    }
    else {
      this._sky = null
    }
    this._updateAtmosphereOverlay()
    this.fire('skychange', { sky: this._sky })
    return this
  }

  /** Returns the stored sky options, or `null` when the sky is disabled/unset. */
  getSky(): SkyOptions | null {
    return this._sky ?? null
  }

  /**
   * Raise the map into 3D. The ground stands up by the heights in a
   * `raster-dem` source — mountains rise, valleys sink — draped with what
   * the map's tile layers draw, with labels, markers and popups standing on
   * it. `source` names a raster-dem source registered with `addSource()`.
   * `exaggeration` multiplies every height (default 1; 0 lays the ground flat
   * again). `null` turns terrain off and frees the heights.
   *
   * Heights are measured from the ground at the centre of the view, so the
   * centre stays put and the relief around it moves (see TerrainView.ts).
   * It is drawn with WebGL; without it the map stays flat, and
   * `queryTerrainElevation` still answers. While the globe shows, the globe
   * is drawn instead.
   *
   * Fires `'terrainchange'` on every call.
   */
  setTerrain(terrain: TerrainOptions | null): this {
    if (terrain !== null) {
      if (typeof terrain.source !== 'string' || terrain.source.length === 0)
        throw new TypeError('setTerrain: `source` must be a non-empty string.')
      if (terrain.exaggeration !== undefined && !Number.isFinite(terrain.exaggeration))
        throw new RangeError(`setTerrain: exaggeration must be a finite number (got ${terrain.exaggeration}).`)
      if (terrain.exaggeration !== undefined && terrain.exaggeration < 0)
        throw new RangeError(`setTerrain: exaggeration must be >= 0 (got ${terrain.exaggeration}).`)
      // Another DEM: the heights already read are someone else's.
      if (this._terrain && this._terrain.source !== terrain.source) {
        this._terrainSource = undefined
        this._terrainMissing?.clear()
      }
      this._terrain = { source: terrain.source, exaggeration: terrain.exaggeration ?? 1 }
      // Inherit demSize + encoding from the matching raster-dem source when
      // one is already registered, so auto-loading uses the right decoder.
      const specSource = this._style?.spec.sources?.[terrain.source] as any
      const encoding = specSource?.encoding === 'terrarium' ? 'terrarium' : 'mapbox'
      const demSize = (specSource?.tileSize as number | undefined) ?? 256
      if (!this._terrainSource) {
        this._terrainSource = new TerrainSource({
          demSize,
          encoding,
          exaggeration: this._terrain.exaggeration,
        })
      }
      else {
        this._terrainSource.setExaggeration(this._terrain.exaggeration ?? 1)
      }
    }
    else {
      this._terrain = null
      this._terrainSource?.clear()
      this._terrainMissing?.clear()
    }
    if (this._terrain && this._container && this._mapPane && !this._terrainView) {
      const view = new TerrainView(this as any)
      // No WebGL here: nothing to draw with, so nothing to keep.
      if (view.ready)
        this._terrainView = view
      else
        view.remove()
    }
    else if (!this._terrain) {
      this._destroyTerrainOverlay()
    }
    this.fire('terrainchange', { terrain: this._terrain })
    this._terrainView?.schedule()
    return this
  }

  /** Stop drawing the terrain: the map is flat again. Also run by `remove()`. */
  _destroyTerrainOverlay(): void {
    const view = this._terrainView
    // Gone before it goes, so the markers it puts back are placed flat.
    this._terrainView = undefined
    view?.remove()
  }

  /** Whether the terrain is drawn now: on, with WebGL, and the globe not showing. */
  _terrainActive(): boolean {
    return !!this._terrainView?.active()
  }

  /**
   * The place on the terrain under a container point: the ray through it,
   * cast onto the surface, so the nearest slope answers. The flat map's
   * answer when the terrain is not drawn.
   */
  _terrainPick(containerPoint: Point): LatLng {
    if (!this._terrainView?.active())
      return this.containerPointToLatLng(containerPoint)
    const p = this._terrainView.pick(containerPoint.x, containerPoint.y)
    return this.layerPointToLatLng(new Point(p.x, p.y))
  }

  /** Returns the stored terrain options, or `null` when terrain is off. */
  getTerrain(): TerrainOptions | null {
    return this._terrain ?? null
  }

  /**
   * Returns the `TerrainSource` instance backing the current terrain
   * config, or `undefined` when terrain is off. Exposed for the renderer
   * and for callers that want to ingest DEM tiles directly (e.g. from a
   * worker decode or a pre-downloaded offline region).
   */
  getTerrainSource(): TerrainSource | undefined {
    return this._terrainSource
  }

  /**
   * Preferred rendering backend for every source-backed tile layer on
   * this map. `'canvas2d'` is the default, `'webgl'` is chosen by
   * vector-tile layers that have a GL2 context available, and `'svg'`
   * is the SVG fallback used by older browsers. Stored on `options`
   * and inspected by layers when they attach.
   *
   * Calling this *after* layers are attached rewires every host layer
   * that supports the target renderer and forces a repaint; layers that
   * can't honour the request keep their current renderer.
   */
  setRenderer(name: 'canvas2d' | 'webgl' | 'svg'): this {
    // `options.renderer` already holds a Renderer instance for vector
    // overlays, so the preferred-backend flag lives on its own key.
    const opts = this.options as any
    opts.preferredRenderer = name
    if (this._style) {
      for (const host of this._style.sourceLayers.values()) {
        const anyHost = host as any
        if (typeof anyHost.setRenderer === 'function') {
          try {
            anyHost.setRenderer(name)
          }
          catch {
            // ignore — host is free to reject an unsupported renderer.
          }
        }
        if (typeof anyHost.redraw === 'function') {
          try {
            anyHost.redraw()
          }
          catch {
            // ignore — same rationale as above.
          }
        }
      }
    }
    this.fire('rendererchange', { renderer: name })
    return this
  }

  /**
   * Switch the map chrome between light and dark.
   *
   * Everything the chrome draws resolves through CSS custom properties on the
   * container, so this is a single class toggle rather than a restyle — no
   * relayout, and a host page can override the same properties to theme the
   * controls to its own palette.
   *
   * `'auto'` follows the page and keeps following it. A theme the host declares
   * on `<html>` wins (see `_pageTheme`), because a site's own toggle is the
   * reader's explicit choice and `prefers-color-scheme` cannot see it: a reader
   * on a dark OS who picked light on the page would otherwise get dark map
   * chrome inside a light page. With nothing declared, the OS setting decides.
   * Both are watched until the theme changes again or the map is removed.
   */
  setTheme(theme: 'light' | 'dark' | 'auto'): this {
    this._detachThemeQuery()
    this._theme = theme
    this.options.theme = theme

    if (theme === 'auto') {
      const resolve = (): void => {
        const page = this._pageTheme()
        const dark = page !== undefined ? page === 'dark' : Boolean(this._themeQuery?.matches)
        if (dark !== this._container?.classList.contains('tsmap-dark'))
          this._applyTheme(dark)
      }

      if (typeof matchMedia === 'function') {
        const query = matchMedia('(prefers-color-scheme: dark)')
        const listener = (): void => resolve()
        // addEventListener over the deprecated addListener, but Safari < 14
        // only has the latter and is still a real share of mobile map traffic.
        if (typeof query.addEventListener === 'function')
          query.addEventListener('change', listener)
        else
          (query as any).addListener?.(listener)
        this._themeQuery = query
        this._themeQueryListener = listener
      }

      const root = typeof document !== 'undefined' ? document.documentElement : undefined
      if (root && typeof MutationObserver === 'function') {
        const primary = this.options.themeAttribute ?? 'data-theme'
        const filter = Array.from(new Set([primary, 'data-theme', 'data-color-mode', 'class']))
        this._themeObserver = new MutationObserver(resolve)
        this._themeObserver.observe(root, { attributes: true, attributeFilter: filter })
      }

      // Applied unconditionally the first time, so themechange fires once on
      // construction exactly as it does for an explicit theme.
      const page = this._pageTheme()
      this._applyTheme(page !== undefined ? page === 'dark' : Boolean(this._themeQuery?.matches))
      return this
    }

    this._applyTheme(theme === 'dark')
    return this
  }

  /**
   * The theme the host page declares on `<html>`, if it declares one.
   *
   * The attribute is checked before the class because a page that writes both
   * (as stx's useColorMode and several Tailwind setups do) writes the attribute
   * as the source of truth. Anything other than `dark` / `light` -- `system`,
   * a brand theme name -- is not a declaration of either and falls through.
   */
  _pageTheme(): 'light' | 'dark' | undefined {
    const root = typeof document !== 'undefined' ? document.documentElement : undefined
    if (!root)
      return undefined
    const primary = this.options.themeAttribute ?? 'data-theme'
    const attrs = primary === 'data-theme'
      ? ['data-theme', 'data-color-mode']
      : [primary, 'data-theme', 'data-color-mode']
    for (const name of attrs) {
      const value = root.getAttribute(name)?.trim().toLowerCase()
      if (value === 'dark' || value === 'light')
        return value
    }
    if (root.classList.contains('dark'))
      return 'dark'
    if (root.classList.contains('light'))
      return 'light'
    return undefined
  }

  /**
   * Bind map chrome and optional light/dark styles or callback to page and OS
   * theme changes. Automatically disconnects when the map unloads or when the
   * returned cleanup function is invoked.
   */
  bindTheme(options?: BindThemeOptions): () => void {
    if (options?.attribute)
      this.options.themeAttribute = options.attribute
    const handleChange = (ev: { dark: boolean }): void => {
      if (options?.styles)
        this.setStyle(ev.dark ? options.styles.dark : options.styles.light)
      options?.onThemeChange?.(ev.dark)
    }
    this.on('themechange', handleChange)
    let active = true
    const unbind = (): void => {
      if (!active)
        return
      active = false
      this.off('themechange', handleChange)
      this.off('unload', unbind)
      this._detachThemeQuery()
    }
    this.once('unload', unbind)
    this.setTheme(options?.theme ?? 'auto')
    return unbind
  }

  /** The configured theme (`'auto'` stays `'auto'`, not the mode it resolved to). */
  getTheme(): 'light' | 'dark' | 'auto' {
    return this._theme ?? 'light'
  }

  _applyTheme(dark: boolean): void {
    // add/remove rather than toggle(class, force): the two-argument form is
    // the obvious spelling but is unimplemented in some DOM shims, where it
    // silently toggles instead and inverts the theme on every call.
    if (dark)
      this._container?.classList.add('tsmap-dark')
    else
      this._container?.classList.remove('tsmap-dark')
    this.options.onThemeChange?.(dark)
    this.fire('themechange', { theme: this.getTheme(), dark })
  }

  _detachThemeQuery(): void {
    const query = this._themeQuery
    const listener = this._themeQueryListener
    if (query && listener) {
      if (typeof query.removeEventListener === 'function')
        query.removeEventListener('change', listener)
      else
        (query as any).removeListener?.(listener)
    }
    this._themeQuery = undefined
    this._themeQueryListener = undefined
    this._themeObserver?.disconnect()
    this._themeObserver = undefined
  }

  /**
   * Switch between the flat Mercator map and the globe at runtime.
   *
   * `projection` was construction-time only, which is the wrong shape for the
   * thing it controls: "show me the globe" is a view toggle a user presses,
   * not a property of how the map was built. Nothing about the CRS changes —
   * the projection is consulted while rendering — so this is a repaint, not a
   * rebuild, and the camera survives it.
   */
  setProjection(projection: 'mercator' | 'globe'): this {
    if (this.getProjection() === projection)
      return this

    const options = this.options as any
    options.projection = projection
    this._syncGlobeView()

    // The atmosphere halo is drawn only for the globe, and cross-fades with
    // the Mercator transition, so it has to be re-evaluated either way.
    this._updateAtmosphereOverlay()
    this._resetView(this.getCenter(), this.getZoom(), true)
    this.fire('projectionchange', { projection })
    return this
  }

  /** `'globe'` when the globe projection is active, otherwise `'mercator'`. */
  getProjection(): 'mercator' | 'globe' {
    return this._isGlobeProjection() ? 'globe' : 'mercator'
  }

  /**
   * The preferred rendering backend for tile layers on this map.
   * Distinct from `getRenderer(layer)` (the vector-overlay Renderer
   * mixin), which is internal plumbing.
   */
  getPreferredRenderer(): 'canvas2d' | 'webgl' | 'svg' {
    return ((this.options as any).preferredRenderer as 'canvas2d' | 'webgl' | 'svg') ?? 'canvas2d'
  }

  /**
   * The height of the ground at a place, in metres above sea level, from the
   * finest DEM tile loaded there — the terrain asks for one level finer than
   * the view's tiles, so this is what it draws. `null` when no DEM tile
   * covers the place yet, and always when terrain is off.
   */
  queryTerrainElevation(lngLat: LatLng | { lng: number, lat: number }): number | null {
    if (!this._terrain || !this._terrainSource)
      return null
    const z = Math.max(0, Math.round(this.getZoom?.() ?? 0) + 1)
    return this._terrainSource.queryElevation(lngLat.lng, lngLat.lat, z)
  }

  /**
   * Composites the current map view — every `<canvas>` and `<img>` nested
   * inside the map container — onto a single offscreen canvas. Returns that
   * canvas so callers can `toDataURL` / `toBlob` / hand to `WebGL.texImage2D`.
   *
   * Images drawn cross-origin without CORS headers will cause the returned
   * canvas to be "tainted" — calling `.toDataURL()` on it throws. Use a
   * tile provider that sends CORS headers to export static images.
   */
  toCanvas(): HTMLCanvasElement {
    const container = this._container
    const doc = container.ownerDocument ?? document
    const size = this.getSize()
    const dpr = (globalThis as any).devicePixelRatio ?? 1
    const out = doc.createElement('canvas')
    const w = Math.max(1, Math.round(size.x))
    const h = Math.max(1, Math.round(size.y))
    out.width = Math.round(w * dpr)
    out.height = Math.round(h * dpr)
    if (out.style) {
      out.style.width = `${w}px`
      out.style.height = `${h}px`
    }
    const ctx = out.getContext('2d')
    if (!ctx)
      return out
    ctx.scale(dpr, dpr)
    const rootRect = container.getBoundingClientRect()
    // Walk the DOM in paint order so layers render back-to-front.
    const walker = doc.createTreeWalker(container, 1 /* NodeFilter.SHOW_ELEMENT */)
    let node = walker.nextNode() as HTMLElement | null
    while (node) {
      if ((node as any).tagName === 'CANVAS' || (node as any).tagName === 'IMG') {
        const r = (node as any).getBoundingClientRect?.()
        if (r && r.width > 0 && r.height > 0) {
          try {
            ctx.drawImage(
              node as any,
              r.left - rootRect.left,
              r.top - rootRect.top,
              r.width,
              r.height,
            )
          }
          catch {
            // Tainted canvas or broken image — skip rather than abort.
          }
        }
      }
      node = walker.nextNode() as HTMLElement | null
    }
    return out
  }

  /**
   * Static image export as a PNG data URL. Equivalent to
   * `map.toCanvas().toDataURL(type, quality)` but handles the WebGL
   * `preserveDrawingBuffer` subtlety: it requests a fresh frame from any
   * WebGL tile renderers so the readback is not empty.
   */
  toDataURL(type: string = 'image/png', quality?: number): string {
    this._requestExportFrame()
    return this.toCanvas().toDataURL(type, quality)
  }

  /**
   * Static image export as a Blob. Resolves to `null` if the browser
   * cannot synthesize a blob (e.g. tainted canvas).
   */
  toBlob(type: string = 'image/png', quality?: number): Promise<Blob | null> {
    this._requestExportFrame()
    return new Promise((resolve) => {
      const canvas = this.toCanvas()
      if (typeof (canvas as any).toBlob === 'function') {
        (canvas as any).toBlob((blob: Blob | null) => resolve(blob), type, quality)
      }
      else {
        // very-happy-dom (used in tests) doesn't implement toBlob — fall
        // back to synthesising from the data URL.
        try {
          const dataUrl = canvas.toDataURL(type, quality)
          const comma = dataUrl.indexOf(',')
          const b64 = dataUrl.slice(comma + 1)
          const binary = atob(b64)
          const bytes = new Uint8Array(binary.length)
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
          resolve(new Blob([bytes], { type }))
        }
        catch {
          resolve(null)
        }
      }
    })
  }

  _requestExportFrame(): void {
    // Force WebGL tile renderers to paint before readback — otherwise the
    // next swap might clear the backbuffer.
    if (!this._style)
      return
    for (const host of this._style.sourceLayers.values()) {
      const redraw = (host as any).redraw
      if (typeof redraw === 'function') {
        try {
          redraw.call(host)
        }
        catch {
          // ignore — don't let a single layer's failure abort the export
        }
      }
    }
  }

  /**
   * Detects whether the active projection is the Globe (spherical) one,
   * either wired via `options.projection === 'globe'` or via an `crs`
   * whose `projection` exposes a `globeToMercatorMix` helper.
   */
  _isGlobeProjection(): boolean {
    const opts: any = this.options ?? {}
    if (opts.projection === 'globe')
      return true
    const crsProj = (opts.crs as any)?.projection
    return typeof crsProj?.globeToMercatorMix === 'function'
  }

  /**
   * Whether the globe is drawn now: the globe projection, zoomed out past
   * the hand-over to the flat map, in a browser with WebGL. Without WebGL the
   * flat map stands in, with the halo round it.
   */
  _globeActive(): boolean {
    return !!this._globeView?.active()
  }

  /**
   * Whether the camera moves over the ground rather than the pane sliding
   * under it: tilted, or round the globe. Pans move the centre then.
   */
  _groundCamera(): boolean {
    return !!this._pitch || this._globeActive()
  }

  /**
   * Where the globe is: the centre of the view and the sphere's size. The
   * centre is the flat map's, read without the globe's own maths, which ask
   * for it.
   */
  _globeCamera(): GlobeCamera {
    const size = this.getSize()
    // The centre asked for, exactly, while the pane is where it was put;
    // the pixel origin is rounded.
    const center = this._lastCenter && !this._moved()
      ? this._lastCenter
      : this.layerPointToLatLng(size.divideBy(2).subtract(this._getMapPanePos()))
    const zoom = this.getZoom()
    return {
      lat: center.lat,
      lng: center.lng,
      radius: globeRadius(this.options.crs!.scale(zoom), zoom, center.lat),
      cx: size.x / 2,
      cy: size.y / 2,
      bearing: this._bearing ?? 0,
    }
  }

  /** Start or stop drawing the globe, as the projection says. */
  _syncGlobeView(): void {
    const want = this._isGlobeProjection() && !!this._container
    if (want && !this._globeView)
      this._globeView = new GlobeView(this as any)
    else if (!want && this._globeView) {
      this._globeView.remove()
      this._globeView = undefined
    }
  }

  /**
   * Smoothstep for the atmosphere halo — `1` when fully spherical,
   * falling to `0` as we zoom past the Mercator transition.
   */
  _globeAtmosphereMix(): number {
    const opts: any = this.options ?? {}
    const proj: any = (opts.crs as any)?.projection
    const zoom = this.getZoom?.() ?? 0
    if (typeof proj?.globeToMercatorMix === 'function')
      return proj.globeToMercatorMix(zoom)
    // Standalone `projection: 'globe'` fallback matches Mapbox v3 defaults.
    const start = 5.5
    const end = 6.0
    if (zoom <= start) return 1
    if (zoom >= end) return 0
    const t = (zoom - start) / (end - start)
    return 1 - t * t * (3 - 2 * t)
  }

  /** Keep the atmosphere over the viewport while the map pane is offset. */
  _pinAtmosphere(): void {
    const overlay = this._atmosphereOverlay
    if (!overlay?.style || overlay.parentNode !== this._mapPane)
      return
    const pos = this._getMapPanePos()
    overlay.style.transform = `translate3d(${-pos.x}px, ${-pos.y}px, 0)`
  }

  /**
   * Builds / updates / removes the atmosphere overlay inside the map
   * container. The overlay is a single `<div>` absolutely positioned over
   * the map pane with two stacked gradients — one for the sky, one for
   * the fog band around the horizon. When the globe projection is active
   * and we're inside its transition window, a radial atmosphere halo is
   * painted around the globe instead of the linear sky/fog band.
   */
  _updateAtmosphereOverlay(): void {
    const container = this._container
    if (!container || typeof container.appendChild !== 'function')
      return

    // The globe paints its own space and halo.
    const globe = this._globeActive()
    const hasSky = !globe && this._sky !== null && this._sky !== undefined
    const hasFog = !globe && this._fog !== null && this._fog !== undefined
    const globeMix = this._isGlobeProjection() && !globe ? this._globeAtmosphereMix() : 0
    const hasHalo = globeMix > 0

    // Where the horizon is on screen, in pixels from the top. Tilted steeply
    // enough to see it, there is always a sky above it, as in Apple Maps —
    // the theme's own unless `setSky` chose one.
    const size = this.getSize()
    const horizon = size.y / 2 - this._horizonDistance()
    const horizonVisible = horizon > 0 && !hasHalo

    if (!hasSky && !hasFog && !hasHalo && !horizonVisible) {
      if (this._atmosphereOverlay && this._atmosphereOverlay.parentNode)
        this._atmosphereOverlay.parentNode.removeChild(this._atmosphereOverlay)
      this._atmosphereOverlay = undefined
      this._atmosphereMemo = undefined
      this.off('move', this._pinAtmosphere, this)
      return
    }

    if (!this._atmosphereOverlay) {
      const div = (container.ownerDocument ?? document).createElement('div')
      div.className = 'ts-maps-atmosphere'
      // Inside the map pane, over the tiles and under the labels (350) and
      // everything above them: the sky covers the ground past the horizon,
      // never a marker or popup standing on it. Pinned to the screen against
      // the pane's own offset.
      const parent = this._mapPane ?? container
      if (div.style) {
        div.style.position = 'absolute'
        div.style.left = '0'
        div.style.top = '0'
        div.style.width = `${size.x}px`
        div.style.height = `${size.y}px`
        div.style.pointerEvents = 'none'
        div.style.zIndex = parent === container ? '400' : '300'
      }
      parent.appendChild(div)
      this._atmosphereOverlay = div
      if (parent !== container)
      this.on('move', this._pinAtmosphere, this)
    }
    if (this._atmosphereOverlay.style) {
      const memo = this._atmosphereMemo
      if (!memo || memo.w !== size.x)
        this._atmosphereOverlay.style.width = `${size.x}px`
      if (!memo || memo.h !== size.y)
        this._atmosphereOverlay.style.height = `${size.y}px`
    }
    this._pinAtmosphere()

    const pitch = this.getPitch?.() ?? 0
    // Linear-gradient sky/fog band fades in with pitch; a top-down map has
    // no horizon to tint.
    const pitchT = Math.max(0, Math.min(1, (pitch - 5) / 55))

    const dark = !!this._container?.classList?.contains('tsmap-dark')
    const skyColor = this._sky?.['sky-color'] ?? (horizonVisible && !hasSky ? (dark ? '#0b1322' : '#a9cdef') : '#87ceeb')
    const horizonColor = this._sky?.['horizon-color'] ?? (horizonVisible && !hasSky ? (dark ? '#1f2837' : '#eef3f7') : '#ffffff')
    const fogColor = this._fog?.color ?? 'rgb(245, 247, 250)'
    const horizonBlend = this._fog?.['horizon-blend'] ?? 0.1

    const gradients: string[] = []

    // Globe atmosphere halo — a soft ring painted around the disc of the
    // planet. Kept in sync with `globeToMercatorMix` so it cross-fades
    // away as we zoom past the Mercator transition (roughly zoom 5.5–6).
    if (hasHalo) {
      const haloColor = this._sky?.['sky-color'] ?? fogColor
      // The globe occupies ~40% of the shorter viewport dimension at the
      // transition zoom; the halo extends another ~12% outside.
      gradients.push(
        `radial-gradient(circle at 50% 50%, transparent 36%, ${haloColor} 46%, transparent 62%)`,
      )
    }

    // The sky, the haze over the most distant ground and the fog band all
    // hang from the horizon line, wherever it is. Tilted too little to see
    // it, the horizon is above the top edge (`horizon` < 0), and so is
    // nearly all of the atmosphere: only the part of the haze and fog that
    // reaches below the edge shows, over the farthest ground, growing as the
    // tilt brings the horizon into view. Painting a sky or a fog band at a
    // fixed share of the height instead laid them over the streets and
    // buildings in the middle of a tilted map.
    if (!hasHalo && Number.isFinite(horizon)) {
      const haze = Math.max(16, size.y * 0.08)
      if (horizonVisible || hasSky) {
        gradients.push(
          `linear-gradient(to bottom, ${skyColor} ${Math.min(0, horizon - size.y).toFixed(1)}px, ${horizonColor} ${horizon.toFixed(1)}px, transparent ${(horizon + haze).toFixed(1)}px)`,
        )
      }
      if (hasFog) {
        const band = Math.max(8, size.y * Math.max(0.05, Math.min(0.4, horizonBlend * 2)) / 2)
        gradients.push(
          `linear-gradient(to bottom, transparent ${(horizon - band).toFixed(1)}px, ${fogColor} ${horizon.toFixed(1)}px, transparent ${(horizon + band).toFixed(1)}px)`,
        )
      }
    }

    const style = this._atmosphereOverlay.style
    if (!style)
      return
    const bg = gradients.join(', ')
    // Halo contributes even when pitch == 0 (the globe reads just fine
    // top-down); otherwise fall back to the original pitch-gated opacity.
    const linearOpacity = horizonVisible ? 1 : (hasSky || hasFog) ? pitchT : 0
    const opacity = Math.max(linearOpacity, hasHalo ? globeMix * 0.9 : 0)
    const opacityStr = String(opacity.toFixed(3))
    const displayStr = opacity <= 0 ? 'none' : 'block'
    const memo = this._atmosphereMemo
    if (!memo || memo.bg !== bg)
      style.background = bg
    if (!memo || memo.opacity !== opacityStr)
      style.opacity = opacityStr
    if (!memo || memo.display !== displayStr)
      style.display = displayStr
    this._atmosphereMemo = { w: size.x, h: size.y, bg, opacity: opacityStr, display: displayStr }
  }

  /**
  * Best-effort lookup for a WebGL2 context on the map's container. Custom
  * layers only need this for their `onAdd` / `onRemove` callbacks; the
  * renderer wires the per-frame `render()` call through its own GL handle.
  */
  _getCustomLayerGL(): WebGL2RenderingContext | null {
    const container = this._container
    if (!container || typeof container.querySelector !== 'function')
      return null
    const canvas = container.querySelector('canvas') as HTMLCanvasElement | null
    if (!canvas || typeof canvas.getContext !== 'function')
      return null
    try {
      return (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ?? null
    }
    catch {
      return null
    }
  }

  /**
  * Registers a custom 3D layer. `layer.onAdd` is called immediately if the
  * map already has a GL context; otherwise the call is deferred to when one
  * becomes available. Throws if `layer.id` is already registered.
  */
  addCustomLayer(layer: CustomLayerInterface): this {
    if (!this._customLayers)
      this._customLayers = new globalThis.Map()
    if (this._customLayers.has(layer.id))
      throw new Error(`addCustomLayer: a custom layer with id "${layer.id}" is already registered.`)
    this._customLayers.set(layer.id, layer)
    const gl = this._getCustomLayerGL()
    if (gl && typeof layer.onAdd === 'function')
      layer.onAdd(this, gl)
    this.fire('customlayer:add', { id: layer.id, layer })
    return this
  }

  /**
   * Convenience ingest for a single DEM tile. Decodes `pixels` (RGBA byte
   * stream, left-to-right top-to-bottom) into the configured encoding's
   * elevation grid and stores it in the backing `TerrainSource`, and the
   * ground it covers rises on the next frame. No-op when terrain is disabled.
   */
  addTerrainTile(coord: { z: number, x: number, y: number }, pixels: Uint8Array | Uint8ClampedArray): void {
    if (!this._terrain || !this._terrainSource)
      return
    this._terrainSource.addTilePixels(coord, pixels)
    this.fire('terrainload', { coord })
  }

  /**
   * Once drew a flat terrain mesh into each WebGL vector tile. The terrain is
   * drawn for the whole view now, over every tile layer at once, by
   * `TerrainView`, so this draws nothing; it stays because
   * `VectorTileMapLayer` still calls it for each tile it draws with WebGL.
   */
  // eslint-disable-next-line no-unused-vars
  _drawTerrainForTile(glRenderer: WebGLTileRenderer, coord: { z: number, x: number, y: number }, tileSize: number, projectionMatrix: Float32Array): void {}

  /**
   * Fire-and-forget fetch of a DEM tile for the current terrain source.
   * Resolves to `void` whether the fetch succeeded or failed — errors
   * only log a single warning the first time through. Fires `terrainload`
   * either way; the terrain reads `terrainSource.hasTile(coord)` on its next
   * frame to see what arrived. A tile the source has nothing for is noted
   * in `_terrainMissing` and not asked for again.
   */
  _maybeFetchTerrainTile(coord: { z: number, x: number, y: number }): void {
    if (!this._terrain || !this._terrainSource || !this._style)
      return
    const tileKey = `${coord.z}/${coord.x}/${coord.y}`
    if (this._terrainMissing?.has(tileKey))
      return
    const spec = this._style.spec.sources?.[this._terrain.source] as any
    if (!spec || spec.type !== 'raster-dem')
      return
    const template = Array.isArray(spec.tiles) ? spec.tiles[0] as string | undefined : undefined
    if (!template || typeof template !== 'string')
      return
    // `setTerrain` called before `addSource`: the source's encoding and tile
    // size were not known then. Nothing has been decoded with the guess yet,
    // so start again with the right ones.
    const encoding = spec.encoding === 'terrarium' ? 'terrarium' : 'mapbox'
    const size = Number.isFinite(spec.tileSize) ? spec.tileSize as number : 256
    if (this._terrainSource.size() === 0 && (this._terrainSource.encoding !== encoding || this._terrainSource.demSize !== size))
      this._terrainSource = new TerrainSource({ demSize: size, encoding, exaggeration: this._terrain.exaggeration })

    const urlFor = (z: number, x: number, y: number): string => template
      .replace(/\{z\}/g, String(z))
      .replace(/\{x\}/g, String(x))
      .replace(/\{y\}/g, String(y))
    const url = urlFor(coord.z, coord.x, coord.y)

    if (!this._terrainFetchInFlight)
      this._terrainFetchInFlight = new globalThis.Map()
    if (this._terrainFetchInFlight.has(url))
      return
    const demSize = this._terrainSource.demSize
    // Past the DEM's top zoom, and wherever a tile is missing (offline, with
    // only the shallower zooms downloaded), a part of the nearest ancestor
    // stands in, as the vector tiles above it overzoom.
    const top = Math.min(coord.z, Number.isFinite(spec.maxzoom) ? spec.maxzoom : 22)
    const bottom = Math.max(Number.isFinite(spec.minzoom) ? spec.minzoom : 0, top - 6)
    const load = async (): Promise<Uint8Array | null> => {
      for (let z = top; z >= bottom; z--) {
        const f = 2 ** (coord.z - z)
        const x = Math.floor(coord.x / f)
        const y = Math.floor(coord.y / f)
        const pixels = await fetchDemTile(urlFor(z, x, y), demSize, f > 1 ? { f, sx: coord.x - x * f, sy: coord.y - y * f } : undefined, this._resourceFetch('Tile'))
        if (pixels)
          return pixels
      }
      return null
    }
    const promise = load()
      .then((pixels) => {
        if (pixels && this._terrainSource && this._terrain)
          this._terrainSource.addTilePixels(coord, pixels)
        else if (!pixels)
          (this._terrainMissing ??= new Set()).add(tileKey)
        this.fire('terrainload', { coord })
      })
      .catch(() => {
        // Swallow — the tile won't be drawn this pass. Upper layers
        // have their own reliability story.
      })
      .finally(() => {
        this._terrainFetchInFlight?.delete(url)
      })
    this._terrainFetchInFlight.set(url, promise)
  }

  /**
   * Invokes `render(gl, projectionMatrix)` on every registered custom layer
   * in insertion order. Called by WebGL-backed tile layers after drawing
   * their own content so custom GL code can composite on top. Errors from
   * individual layers are trapped so one broken layer doesn't stop the
   * others from rendering.
   */
  _invokeCustomLayerRender(gl: WebGL2RenderingContext, projectionMatrix: Float32Array): void {
    if (!this._customLayers || this._customLayers.size === 0)
      return
    for (const layer of this._customLayers.values()) {
      try {
        layer.render(gl, projectionMatrix)
      }
      catch (err) {
        console.warn(`[ts-maps] custom layer "${layer.id}" threw during render:`, err)
      }
    }
  }

  /** Removes a custom 3D layer by id. No-op for unknown ids. */
  removeCustomLayer(id: string): this {
    const layer = this._customLayers?.get(id)
    if (!layer)
      return this
    const gl = this._getCustomLayerGL()
    if (gl && typeof layer.onRemove === 'function')
      layer.onRemove(this, gl)
    this._customLayers!.delete(id)
    this.fire('customlayer:remove', { id, layer })
    return this
  }

  /** Returns the custom layer registered under `id`, or `undefined`. */
  getCustomLayer(id: string): CustomLayerInterface | undefined {
    return this._customLayers?.get(id)
  }

  /** Returns the list of registered custom layers in insertion order. */
  getCustomLayers(): CustomLayerInterface[] {
    return this._customLayers ? Array.from(this._customLayers.values()) : []
  }

  /**
   * Offline maps: download an area of this map to use with no connection, and
   * manage what has been downloaded. The same manager serves every map on the
   * page; reaching it through a map makes that map the one whose layers a bare
   * `download({ bounds })` downloads.
   */
  get offline(): OfflineMaps {
    const maps = offlineMaps()
    maps.map = this
    return maps
  }
}

Map.setDefaultOptions( {
  crs: EPSG3857,
  center: undefined,
  zoom: undefined,
  minZoom: undefined,
  maxZoom: undefined,
  layers: [],
  maxBounds: undefined,
  renderer: undefined,
  zoomAnimation: true,
  zoomAnimationThreshold: 8,
  styleTransition: 300,
  fadeAnimation: true,
  markerZoomAnimation: true,
  transform3DLimit: 8388608,
  // zoomSnap: 0 enables fractional zoom by default (Mapbox-style). Set to 1
  // to restrict zoom to integer levels (classic Leaflet behavior).
  zoomSnap: 0,
  zoomDelta: 1,
  trackResize: true,
  bearing: 0,
  pitch: 0,
  // As Apple Maps: steep enough to look along a street at the skyline. Past
  // about 72° the horizon is on screen, and the sky is drawn above it.
  maxPitch: 85,
  minPitch: 0,
})

/**
 * The map's name before 0.5. Kept so code written for it still runs.
 * @deprecated Use `Map`.
 */
export const TsMap: typeof Map = Map
/** @deprecated Use `Map`. */
export type TsMap = Map

export function createMap(id: string | HTMLElement, options?: MapOptions): Map {
  return new Map(id, options)
}

// ---------------------------------------------------------------------------
// DEM tile fetch helper. Downloads a raster-dem tile, renders it (or, with
// `crop`, the `sx, sy` square of an `f`-by-`f` grid over it) into an
// off-screen canvas at `demSize × demSize`, and returns the RGBA pixel
// buffer for the caller to decode through the active elevation encoding.
//
// Resolves to `null` when running in an environment without `fetch`,
// `Image`, or `<canvas>.getContext('2d')` (happy-dom, SSR) — callers
// treat that as a silent miss and fall through to manual
// `addTerrainTile()` population.
// ---------------------------------------------------------------------------

// eslint-disable-next-line no-unused-vars
async function fetchDemTile(url: string, demSize: number, crop?: { f: number, sx: number, sy: number }, fetcher: (url: string) => Promise<Response> = offlineFetch): Promise<Uint8Array | null> {
  if (typeof fetch !== 'function' || typeof Image !== 'function' || typeof document?.createElement !== 'function')
    return null
  try {
    const res = await fetcher(url)
    if (!res.ok)
      return null
    const blob = await res.blob()
    const blobUrl = URL.createObjectURL(blob)
    let img: HTMLImageElement
    try {
      img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        el.crossOrigin = 'anonymous'
        el.onload = () => resolve(el)
        el.onerror = reject
        el.src = blobUrl
      })
    }
    finally {
      URL.revokeObjectURL(blobUrl)
    }
    const canvas = document.createElement('canvas')
    canvas.width = demSize
    canvas.height = demSize
    try {
      const ctx = canvas.getContext('2d')
      if (!ctx)
        return null
      if (crop) {
        // A part of an ancestor, scaled up. Nearest-neighbour: the RGB encodes
        // elevation, and blending two encoded pixels is not their average height.
        ctx.imageSmoothingEnabled = false
        const w = img.width / crop.f
        const h = img.height / crop.f
        ctx.drawImage(img, crop.sx * w, crop.sy * h, w, h, 0, 0, demSize, demSize)
      }
      else {
        ctx.drawImage(img, 0, 0, demSize, demSize)
      }
      const data = ctx.getImageData(0, 0, demSize, demSize).data
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    }
    finally {
      canvas.width = 0
      canvas.height = 0
    }
  }
  catch {
    return null
  }
}

/**
 * A sprite sheet's image, from a downloaded map where there is one. Loaded as
 * an `Image` either way, anonymous so the atlas canvas is not tainted.
 */
async function loadSpriteImage(url: string, request?: { url: string, headers?: Record<string, string>, credentials?: RequestCredentials }): Promise<HTMLImageElement> {
  const maps = await activeOfflineMaps()
  const hit = await maps?.lookup(url).catch(() => undefined)
  let blobUrl = hit?.data.byteLength ? URL.createObjectURL(new Blob([hit.data as BlobPart], { type: hit.mime })) : undefined
  // An <img> cannot send headers: a hook that adds some means fetching the
  // sheet and showing it from a blob.
  if (!blobUrl && needsFetch(request)) {
    const response = await fetch(request!.url, requestInitFor(request))
    if (!response.ok)
      throw new Error(`HTTP ${response.status} fetching sprite image ${url}`)
    blobUrl = URL.createObjectURL(await response.blob())
  }
  const src = blobUrl ?? request?.url ?? url
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      if (blobUrl)
        URL.revokeObjectURL(blobUrl)
      resolve(image)
    }
    image.onerror = () => {
      if (blobUrl)
        URL.revokeObjectURL(blobUrl)
      reject(new Error(`failed to load sprite image ${url}`))
    }
    image.src = src
  })
}
