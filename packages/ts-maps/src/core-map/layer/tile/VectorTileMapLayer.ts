// VectorTileMapLayer — a map Layer that fetches Mapbox Vector Tiles (MVT /
// `.pbf`), decodes them through the in-house Pbf + VectorTile pipeline, and
// rasterizes the resulting features to a per-tile Canvas2D surface.
//
// Inspired by mapbox-gl-js / maplibre-gl-js architecture; this is an
// independent zero-dep TypeScript implementation.
//
//   - fill / line / circle style layers
//   - minimal filter evaluator (pass-through for forms the expression engine
//     handles upstream)
//   - `queryRenderedFeatures` is backed by a per-tile R-tree for sublinear
//     bbox / point hit-testing, followed by a precise point-in-geometry pass
//   - one <canvas> element per tile

import type { BBox } from '../../geometry/RTree'
import { Point } from '../../geometry/Point'
import type { LayerSpecification, Style as StyleSpec } from '../../style-spec/types'
import type { CompiledExpression, EvaluationContext } from '../../style-spec/expressions'
import { compile as compileExpression, isExpression } from '../../style-spec/expressions'
import { parseColorReadonly } from '../../style-spec/expressions/Color'
import { Pbf } from '../../proto/Pbf'
import type { DecodedFeature, DecodedTile } from '../../mvt/DecodedTile'
import { FlatTile } from '../../mvt/FlatTile'
import { VectorTile } from '../../mvt/VectorTile'
import { WorkerPool } from '../../workers/WorkerPool'
import { RTree } from '../../geometry/RTree'
import type { TextAnchor } from '../../symbols/placement'
import { CollisionIndex } from '../../symbols/CollisionIndex'
import { isFormatted, isUniform } from '../../style-spec/expressions/formatted'
import { drawSections, measureSections } from '../../symbols/sections'
import type { GlyphProvider } from '../../symbols/GlyphProvider'
import { drawGlyphs, measureGlyphs } from '../../symbols/GlyphRenderer'
import { SymbolOverlay } from '../../symbols/SymbolOverlay'
import { GlyphAtlas } from '../../symbols/GlyphAtlas'
import { IconAtlas } from '../../symbols/IconAtlas'
import { anchorOffset, lineLength, offsetPixels, pointAtDistance, repeatDistances, rotatedBounds } from '../../symbols/placement'
import type { LabelCandidate, LabelGroup } from '../../symbols/LabelPlacer'
import { LabelPlacer } from '../../symbols/LabelPlacer'
import { builtinIcon } from '../../symbols/poiIcons'
import type { BuildingDraw, BuildingFootprint, BuildingMesh } from '../../renderer/webgl/BuildingOverlay'
import { BuildingOverlay, buildBuildingMesh, buildingMatrix, groupPolygons, patchPrism } from '../../renderer/webgl/BuildingOverlay'
import type { Occluder, OcclusionSource } from '../../symbols/BuildingOcclusion'
import { occluded, OccluderIndex } from '../../symbols/BuildingOcclusion'
import { roofOf } from '../../renderer/webgl/roofs'
import { clearedBoxes, insideRing, landmarkDraws, replacedPoints } from '../../landmarks/Landmark'
import { isSceneHost, sceneBusy, sceneOf } from '../../landmarks/scene'
import type { TreeFeature } from '../../landmarks/trees'
import { buildTreeMesh, plantTrees, treeKind } from '../../landmarks/trees'
import { activeOfflineMaps } from '../../offline/OfflineMaps'
import type { PMTilesTileJSON } from '../../pmtiles/protocol'
import { isPMTilesUrl, pmtilesSourceUrl, pmtilesTileJSON, pmtilesTileUrl, readPMTilesTile } from '../../pmtiles/protocol'
import { cachedFetch, getDefaultCache, TileCache } from '../../storage'
import { requestInitFor, transformRequestFor } from '../../map/transformRequest'
import { earcut, flatten } from '../../geometry/earcut'
import { ortho } from '../../renderer/webgl/mat4'
import { WebGLUnsupportedError } from '../../renderer/webgl/GLContext'
import { WebGLTileRenderer } from '../../renderer/webgl/WebGLTileRenderer'
import { globeProject } from '../../map/GlobeView'
import { polygonLabelPoints } from '../../symbols/polylabel'
import { fetchTile } from './fetchTile'
import { GridLayer } from './GridLayer'
import { composeTileUrl, getSubdomain } from './urlTemplate'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface VectorTileMapLayerOptions {
  /**
   * Tile URL template with `{z}`/`{x}`/`{y}` (and optionally `{s}`).
   * Optional when `localSource` supplies tiles instead.
   *
   * Or a PMTiles archive, `pmtiles://https://host/planet.pmtiles`: tiles are
   * then read from the archive with HTTP range requests, no tile server, and
   * any of `sourceMaxZoom`, `minNativeZoom`, `bounds` and `attribution` left
   * unset are taken from the archive's header and metadata.
   */
  url?: string
  /**
   * Tiles built in-process rather than fetched — a `GeoJSONTileSource` or a
   * `GeoJSONClusterSource`. When present, `url` is ignored and every tile is
   * produced synchronously, so a geojson style source renders through the same
   * paint, filter and query path as a remote vector source.
   */
  localSource?: { getTile: (z: number, x: number, y: number) => any | null }
  /**
   * Added to the zoom used in the tile URL, on top of the offset implied by
   * `tileSize`. Only needed for services that publish on a shifted grid.
   */
  zoomOffset?: number
  subdomains?: string | string[]
  minZoom?: number
  maxZoom?: number
  maxNativeZoom?: number
  minNativeZoom?: number
  /**
   * Highest grid zoom the source actually publishes.
   *
   * Beyond it the grid keeps subdividing and each tile is drawn from its
   * ancestor's data, clipped to its own quadrant — so the map stays at native
   * resolution instead of magnifying a bitmap. Grid zooms, not the server's:
   * 512px tiles sit one level above. See `_subTile`.
   */
  sourceMaxZoom?: number
  /**
   * Decode tiles on worker threads. `true` (the default) uses a shared pool
   * sized to the machine; a number sets the pool size; `false` decodes on the
   * main thread.
   *
   * The pool is shared across every layer on the page — a map with a basemap
   * and two overlays should not run three pools competing for the same cores.
   * Where workers are unavailable, decoding happens inline and nothing else
   * changes.
   */
  workers?: boolean | number
  tileSize?: number
  attribution?: string
  pane?: string
  className?: string
  crossOrigin?: boolean | string

  /** Display-layer configs evaluated in array order during rendering. Accepts native `VectorTileStyleLayer` or MapLibre-style layers with `'source-layer'`. */
  layers?: VectorTileStyleLayerInput[]
  /** Optional MapLibre-style `StyleSpec` whose vector layers (and optional first vector source URL) are applied directly. */
  style?: StyleSpec
  /** Optional source id filter when normalizing layers from a multi-source `StyleSpec`. */
  source?: string
  /** Reserved for `map.setStyle` wiring. */
  sources?: Record<string, unknown>

  /** Shared glyph atlas; lazy-created on first symbol draw when omitted. */
  glyphAtlas?: GlyphAtlas
  /** Shared icon atlas; lazy-created on first symbol draw when omitted. */
  iconAtlas?: IconAtlas

  /**
   * Offline / persistent cache for tile bytes. When `true`, the layer uses a
   * shared default cache; when a `TileCache` is passed, that instance is
   * used. When omitted, tile fetches go directly to the network (backwards
   * compatible with the pre-cache behavior).
   */
  offlineCache?: TileCache | boolean

  /**
   * Per-tile rasterization backend. `'canvas2d'` (default) uses the CPU
   * Canvas2D path; `'webgl'` opts into the WebGL renderer for fill / line /
   * circle primitives. Symbol layers fall back to Canvas2D regardless.
   * When WebGL2 is unavailable the layer logs a single warning and
   * silently falls back to `'canvas2d'`.
   */
  renderer?: 'canvas2d' | 'webgl'
}

export interface VectorTileStyleLayer {
  id: string
  type: 'fill' | 'fill-extrusion' | 'line' | 'circle' | 'symbol'
  sourceLayer: string
  minzoom?: number
  maxzoom?: number
  /**
   * Style-spec filter expression. Legacy MVT forms (`==`, `!=`, `<`, `<=`,
   * `>`, `>=`, `in`, `!in`, `has`, `!has`, `all`, `any`, `none`) are
   * evaluated via a fast inline evaluator; modern forms like `case`,
   * `match`, `coalesce`, nested `['get', …]` on either side, etc. route
   * through the full expression engine.
   */
  filter?: unknown
  paint?: VectorTilePaintProperties
  layout?: VectorTileLayoutProperties
  /**
   * Cache slot — populated on first evaluation with either a compiled
   * expression or `false` if the compile failed (pass-through). The
   * renderer mutates this directly; callers shouldn't set it.
   */
  _compiledFilter?: CompiledExpression | false | null
}

/**
 * Accepts either a native `VectorTileStyleLayer` or a MapLibre-style layer
 * specification using `'source-layer'` (as well as non-vector layer types like
 * `'background'`, which are filtered out during normalization).
 */
export type VectorTileStyleLayerInput = VectorTileStyleLayer | LayerSpecification | {
  id: string
  type: string
  sourceLayer?: string
  'source-layer'?: string
  source?: string
  minzoom?: number
  maxzoom?: number
  filter?: unknown
  paint?: Record<string, unknown>
  layout?: Record<string, unknown>
}

/** Input accepted by `setStyleLayers` and `updateStyleLayers`: layer array or full `StyleSpec`. */
export type VectorTileStyleInput = VectorTileStyleLayerInput[] | StyleSpec

const SUPPORTED_VECTOR_LAYER_TYPES = new Set(['fill', 'fill-extrusion', 'line', 'circle', 'symbol'])

function isStyleSpecInput(value: unknown): value is StyleSpec {
  return !!value
    && typeof value === 'object'
    && !Array.isArray(value)
    && 'layers' in value
    && Array.isArray((value as StyleSpec).layers)
    && ('version' in value || 'sources' in value)
}

/**
 * Normalize native `VectorTileStyleLayer` items, MapLibre-style layers with
 * `'source-layer'`, or a full `StyleSpec` into `VectorTileStyleLayer[]`,
 * filtering out non-vector layers such as `'background'` and `'raster'`.
 */
export function normalizeVectorStyleLayers(
  input: VectorTileStyleInput | undefined,
  sourceFilter?: string,
): VectorTileStyleLayer[] {
  if (!input)
    return []
  const raw = Array.isArray(input) ? input : (Array.isArray(input.layers) ? input.layers : [])
  const out: VectorTileStyleLayer[] = []
  for (const item of raw) {
    if (!item || !SUPPORTED_VECTOR_LAYER_TYPES.has(item.type))
      continue
    const anyItem = item as any
    if (sourceFilter && anyItem.source && anyItem.source !== sourceFilter)
      continue
    if (typeof anyItem.sourceLayer === 'string') {
      out.push(anyItem as VectorTileStyleLayer)
    }
    else {
      out.push({
        id: anyItem.id,
        type: anyItem.type,
        sourceLayer: anyItem['source-layer'] ?? '',
        minzoom: anyItem.minzoom,
        maxzoom: anyItem.maxzoom,
        filter: anyItem.filter,
        paint: anyItem.paint,
        layout: anyItem.layout,
      })
    }
  }
  return out
}

export interface VectorTilePaintProperties {
  'fill-color'?: string | unknown
  'fill-opacity'?: number | unknown
  'fill-outline-color'?: string | unknown
  'line-color'?: string | unknown
  'line-width'?: number | unknown
  'line-opacity'?: number | unknown
  'line-dasharray'?: number[] | unknown
  'line-cap'?: 'butt' | 'round' | 'square'
  'line-join'?: 'miter' | 'round' | 'bevel'
  // A style expression — typically an `interpolate` over `line-progress` — that
  // evaluates to a color at each sampled t along the line. When present, the
  // line is stroked with a linear gradient rather than a solid color.
  'line-gradient'?: unknown
  'circle-color'?: string | unknown
  'circle-radius'?: number | unknown
  'circle-opacity'?: number | unknown
  'circle-stroke-color'?: string | unknown
  'circle-stroke-width'?: number | unknown

  // Fill-extrusion paint props. Height/base may be literal numbers or a style
  // expression (typically `['get', 'height']` for MVT building datasets).
  'fill-extrusion-color'?: string | unknown
  'fill-extrusion-opacity'?: number | unknown
  'fill-extrusion-height'?: number | unknown
  'fill-extrusion-base'?: number | unknown
  /** Off: roofs exactly the layer's colour, walls one shade. See the style spec. */
  'fill-extrusion-vertical-gradient'?: boolean
  /** `[start, end]` in camera heights; `[0, 0]` never fades. Default `[3, 10]`. */
  'fill-extrusion-fade-range'?: [number, number]

  // Symbol paint props. `text-*` colors use CSS color strings.
  'text-color'?: string | unknown
  'text-halo-color'?: string | unknown
  'text-halo-width'?: number | unknown
  'text-opacity'?: number | unknown
  'icon-opacity'?: number | unknown
  /**
   * Fill for SDF icons. A sprite entry marked `sdf` stores distance from the
   * shape's edge rather than colours, so one icon serves every colour a style
   * asks for — which is how a pin turns red for one category and blue for the
   * next without shipping two sheets. Ignored by ordinary sprites.
   */
  'icon-color'?: string | unknown
  'icon-halo-color'?: string | unknown
  'icon-halo-width'?: number | unknown
}

export interface VectorTileLayoutProperties {
  visibility?: 'visible' | 'none'
  'line-cap'?: 'butt' | 'round' | 'square' | unknown
  'line-join'?: 'miter' | 'round' | 'bevel' | unknown

  // Symbol layout props. `text-field` supports either a plain string or the
  // `['get', 'k']` accessor used by MapLibre/Mapbox styles.
  'text-field'?: string | unknown
  'text-size'?: number | unknown
  'text-font'?: string | string[]
  'text-italic'?: boolean
  'text-bold'?: boolean
  /** Tracking, in ems, as the style spec measures it. */
  'text-letter-spacing'?: number | unknown
  'icon-image'?: string | unknown
  'icon-size'?: number
  'icon-rotate'?: number
  'symbol-placement'?: 'point' | 'line' | 'line-center'
  'symbol-spacing'?: number
  /** Style-spec name for placement priority. */
  'symbol-sort-key'?: unknown
  /** Predates `symbol-sort-key` here; still honoured. */
  'symbol-priority'?: number
  'text-allow-overlap'?: unknown
  'icon-allow-overlap'?: unknown
  'text-ignore-placement'?: unknown
  'icon-ignore-placement'?: unknown
  'text-anchor'?: unknown
  'text-offset'?: unknown
  'text-rotate'?: unknown
  'text-max-angle'?: unknown
  /** Wrap point labels at this many ems. Default 10. */
  'text-max-width'?: unknown
  /** Room kept clear around a label, in pixels. Default 2. */
  'text-padding'?: unknown
  'text-transform'?: unknown
}

export interface QueryRenderedFeature {
  feature: DecodedFeature
  layer: VectorTileStyleLayer
  tile: { x: number, y: number, z: number }
}

export interface QueryRenderedFeaturesOptions {
  /** Container-pixel point to hit-test. */
  point?: [number, number] | Point
  /**
   * Container-pixel bounding box as `[[minX, minY], [maxX, maxY]]`. When
   * both `point` and `bbox` are supplied, `bbox` wins.
   */
  bbox?: [[number, number], [number, number]]
  /** Restrict results to these style-layer ids. */
  layers?: string[]
  /** A filter expression features must also pass, as a layer's `filter`. */
  filter?: unknown
}

type QueryPoint = Point | { x: number, y: number } | [number, number]
/** What `queryRenderedFeatures` is asked about: a point, a box, or the whole view. */
export type QueryGeometry = QueryPoint | [QueryPoint, QueryPoint]

function isQueryPoint(v: unknown): v is QueryPoint {
  if (Array.isArray(v))
    return v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number'
  return !!v && typeof (v as Point).x === 'number' && typeof (v as Point).y === 'number'
}

function queryXY(p: QueryPoint): [number, number] {
  return Array.isArray(p) ? [p[0], p[1]] : [p.x, p.y]
}

/**
 * Read Mapbox's forms of the query: `(geometry?, options?)` with a point
 * (`Point` or `[x, y]`) or a box (`[[x1, y1], [x2, y2]]`, corners in any
 * order), or `(options)` alone, which may carry its own `point` or `bbox`.
 */
export function queryRenderedArgs(geometryOrOpts?: unknown, maybeOpts?: QueryRenderedFeaturesOptions): QueryRenderedFeaturesOptions {
  if (geometryOrOpts == null)
    return { ...maybeOpts }
  if (isQueryPoint(geometryOrOpts)) {
    const [x, y] = queryXY(geometryOrOpts)
    return { ...maybeOpts, bbox: undefined, point: [x, y] }
  }
  if (Array.isArray(geometryOrOpts) && geometryOrOpts.length === 2 && isQueryPoint(geometryOrOpts[0]) && isQueryPoint(geometryOrOpts[1])) {
    const [x1, y1] = queryXY(geometryOrOpts[0])
    const [x2, y2] = queryXY(geometryOrOpts[1])
    return { ...maybeOpts, point: undefined, bbox: [[Math.min(x1, x2), Math.min(y1, y2)], [Math.max(x1, x2), Math.max(y1, y2)]] }
  }
  return { ...(geometryOrOpts as QueryRenderedFeaturesOptions) }
}

export interface QuerySourceFeature {
  feature: DecodedFeature
  sourceLayer: string
  tile: { x: number, y: number, z: number }
}

// Each R-tree entry holds enough info to recover the originating feature
// cheaply during the precise-geometry pass.
interface RTreeItem {
  featureIndex: number
  sourceLayerName: string
  bbox: BBox
}

// Internal bookkeeping: alongside each Canvas we track the decoded tile so
// `queryRenderedFeatures` can re-project hit-tests to tile-local coords.
/** Where one feature's prism is: which mesh, and which of its footprints. */
interface PrismRef {
  item: { layer: string, mesh: BuildingMesh }
  styleLayer: VectorTileStyleLayer
  /** Index into the mesh's `ranges`. */
  footprint: number
  /** The feature's place in its tile layer. */
  feature: number
  /** Its polygons in the tile's occluder index. */
  occluders: number[]
}

interface DecodedTileEntry {
  /** Ancestor this tile draws from, while it holds a claim on it. */
  sourceKey?: string
  sourcePending?: boolean
  canvas: HTMLCanvasElement
  tile: DecodedTile | null
  coords: { x: number, y: number, z: number }
  abort: AbortController
  /** Per-tile spatial index, built on the first query that needs it; null until then. */
  index: RTree<RTreeItem> | null
  /** Lazily-constructed WebGL renderer (only when `renderer: 'webgl'`). */
  gl: WebGLTileRenderer | null
  /**
   * The labels this tile could show, resolved once and placed every frame.
   * Rebuilt when `version` falls behind the layer's — a style or feature-state
   * change, or glyphs arriving.
   */
  labels?: { version: number, list: LabelCandidate[] }
}

// ---------------------------------------------------------------------------
// Class
// ---------------------------------------------------------------------------

/**
 * One decode pool for the whole page.
 *
 * Layers are cheap to create — a style with a basemap and a couple of overlays
 * makes three — and each spawning its own workers would have them competing
 * for the same cores while multiplying the fixed cost of a thread. Sized to
 * leave the main thread a core of its own, since that is the one drawing.
 */
let decodePool: WorkerPool | null = null

/** A shown tile's key, for its trees. */
function treeKey(coords: { x: number, y: number, z: number }): string {
  return `${coords.z}/${coords.x}/${coords.y}`
}

function sharedDecodePool(size?: number): WorkerPool {
  if (!decodePool) {
    const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 4) : 4
    // 2-3 workers saturate tile fetches without multiplying per-worker JS heap overhead.
    decodePool = new WorkerPool({ size: size ?? Math.max(1, Math.min(3, Math.floor(cores / 2))) })
  }
  return decodePool
}

/** Acquire a ref-counted claim on the shared decode pool. */
export function acquireDecodePool(size?: number): WorkerPool {
  const pool = sharedDecodePool(size)
  pool.retain()
  return pool
}

/** Release a ref-counted claim on the shared decode pool, shutting it down when zero remain. */
export async function releaseDecodePool(): Promise<void> {
  const pool = decodePool
  if (!pool)
    return
  await pool.release()
  if (pool.refCount() === 0 && decodePool === pool)
    decodePool = null
}

/** Drop the shared pool immediately. Tests, and teardown in long-lived hosts. */
export async function shutdownDecodePool(): Promise<void> {
  const pool = decodePool
  decodePool = null
  if (pool) {
    pool._refs = 0
    await pool.shutdown()
  }
}

export class VectorTileMapLayer extends GridLayer {
  declare _styleLayers: VectorTileStyleLayer[]
  declare _decodedTiles: globalThis.Map<HTMLCanvasElement, DecodedTileEntry>
  /**
   * Decoded ancestors, shared by every tile that draws from them.
   *
   * When the grid subdivides past a source's top zoom, all `f * f` children
   * are drawn from one published tile. Decoding and indexing it once per child
   * repeats the same parse and the same R-tree build several times over for
   * bytes the HTTP cache already handed back for free.
   *
   * Reference counted rather than LRU: the right lifetime is exactly "while
   * some tile still needs it", which the tile lifecycle already tells us. At
   * `f = 1` every tile has its own ancestor, so this behaves as it did before.
   */
  declare _workersUsable: boolean
  declare _holdsDecodePool?: boolean
  declare _glyphs?: { source: unknown, provider: GlyphProvider }
  declare _sourceCache: globalThis.Map<string, { tile: DecodedTile, index?: RTree<RTreeItem>, refs: number }>
  /** Ancestors currently being fetched, so siblings await one request. */
  declare _sourcePending: globalThis.Map<string, { promise: Promise<{ tile: DecodedTile, index?: RTree<RTreeItem> }>, refs: number, abort: AbortController }>
  /** Background destination pre-warm claims held across a `flyTo` arc. */
  declare _prewarmClaims?: DecodedTileEntry[]
  declare _prewarmKeys?: Set<string>
  declare _prewarmReleaseTimer?: ReturnType<typeof setTimeout>
  declare _prewarmMeshQueue?: Array<{ coords: { x: number, y: number, z: number }, tile: DecodedTile }>
  declare _prewarmMeshFrame?: number
  declare _symbolOverlay?: SymbolOverlay
  declare _symbolHandlers?: Record<string, () => void>
  declare _labelPlacer?: LabelPlacer
  /** The 3D building canvas; `null` once WebGL has been tried and refused. */
  declare _buildingOverlay?: BuildingOverlay | null
  /**
   * Building meshes by published source tile, versioned like the labels.
   * Keyed by source rather than grid tile: past the source's top zoom a dozen
   * grid tiles show parts of one source tile, and meshing it for each would
   * build — and draw — the same buildings a dozen times.
   */
  declare _buildingMeshes?: globalThis.Map<string, {
    version: number
    meshes: Array<{ layer: string, mesh: BuildingMesh }>
    occluders: OccluderIndex
    /** The source tile the meshes were built from, and which one it is. */
    tile: DecodedTile | null
    coords: { x: number, y: number, z: number }
    /** Where each feature's prisms are in the meshes, by feature id. */
    prisms: globalThis.Map<string, PrismRef[]>
    /** Features with an id that made no prism — no height — and might yet. */
    unraised: globalThis.Map<string, Array<{ styleLayer: VectorTileStyleLayer, feature: number }>>
    /** Timestamp when this tile's buildings first appeared (0 once settled or handed off seamlessly). */
    appearAt: number
  }>

  /**
   * What the building meshes and trees were built against, as `_labelVersion`
   * is for labels. Kept apart so that what only labels depend on — glyphs
   * arriving, a text property — does not re-mesh a city.
   */
  declare _meshVersion: number
  /** How many tiles' meshes have been built; for tests and for measuring. */
  declare _meshBuilds: number

  /** The source tiles whose prisms the last frame drew — what a pointer can be on. */
  declare _extrusionDrawn?: Set<string>
  /** Each source tile's trees, built when they are first shown. */
  declare _treeMeshes?: globalThis.Map<string, { version: number, mesh: BuildingMesh }>
  /** This frame's buildings and camera, for hiding the labels behind them. */
  declare _occlusion?: { sources: OcclusionSource[], camera: { x: number, y: number }, rise: number } | null
  /** Occlusion answers by label, kept while the camera has not moved. */
  declare _occlusionMemo?: { signature: string, results: globalThis.Map<string, boolean> }
  /** Bumped whenever cached label candidates stop being valid. */
  declare _labelVersion: number
  declare _featureStateLookup?: (src: string, srcLayer: string, id: number | string) => Record<string, unknown>
  declare _sourceId?: string
  declare _glyphAtlas?: GlyphAtlas
  declare _iconAtlas?: IconAtlas
  declare _offlineCache?: TileCache
  declare _webglFallbackWarned?: boolean
  /** Cached visible symbol layers, invalidated whenever `_styleLayers` mutates. */
  declare _symbolLayersCache?: { src: VectorTileStyleLayer[], list: VectorTileStyleLayer[] }
  /** Zoom level on the previous symbol pass, used to adapt identity matching during fast zooms. */
  declare _lastSymbolZoom?: number
  /** Reused per-frame set of active symbol layer ids to avoid GC churn at 60fps. */
  declare _activeSymbolIds?: Set<string>
  /**
   * For a `pmtiles://` source: the archive's TileJSON once known, and the
   * request for it until then. Tiles wait on it, because which tile to ask
   * the archive for past its top zoom depends on what that top zoom is.
   */
  declare _archive?: { tilejson?: PMTilesTileJSON, loading?: Promise<void> }

  initialize(options?: VectorTileMapLayerOptions | StyleSpec): void {
    const resolvedOptions: VectorTileMapLayerOptions | undefined = isStyleSpecInput(options)
      && !('url' in options)
      && !('localSource' in options)
      ? { style: options }
      : options as VectorTileMapLayerOptions | undefined

    super.initialize(resolvedOptions)

    const styleSpec = this.options!.style
    if (styleSpec?.sources && !this.options!.url && !this.options!.localSource) {
      const targetSourceId = this.options!.source
      const entries = Object.entries(styleSpec.sources)
      const matched = targetSourceId
        ? entries.find(([id, src]) => id === targetSourceId && (src as any)?.type === 'vector')
        : entries.find(([, src]) => (src as any)?.type === 'vector')
      if (matched) {
        const [, src] = matched as [string, any]
        const tileUrl = Array.isArray(src.tiles) && src.tiles.length > 0
          ? src.tiles[0]
          : (typeof src.url === 'string' && src.url.startsWith('pmtiles://') ? src.url : undefined)
        if (tileUrl)
          this.options!.url = tileUrl
        if (!this.options!.attribution && typeof src.attribution === 'string')
          this.options!.attribution = src.attribution
      }
    }

    this._styleLayers = normalizeVectorStyleLayers(
      resolvedOptions?.layers ?? styleSpec ?? this.options!.layers,
      this.options!.source,
    )
    this._decodedTiles = new globalThis.Map()
    this._sourceCache = new globalThis.Map()
    this._sourcePending = new globalThis.Map()
    this._labelVersion = 0
    this._meshVersion = 0
    this._meshBuilds = 0
    this._glyphAtlas = this.options!.glyphAtlas
    this._iconAtlas = this.options!.iconAtlas

    const offline = this.options!.offlineCache
    if (offline instanceof TileCache)
      this._offlineCache = offline
    else if (offline === true)
      this._offlineCache = getDefaultCache()

    if (typeof this.options!.subdomains === 'string')
      this.options!.subdomains = this.options!.subdomains.split('')

    // An archive is addressed by synthetic tile URLs from here on —
    // `pmtiles://<archive>/{z}/{x}/{y}` — so overzoom, offline lookups and
    // the offline planner all work on it exactly as on a tile server's.
    if (isPMTilesUrl(this.options!.url)) {
      this.options!.url = pmtilesTileUrl(this.options!.url)
      this._archive = {}
    }
  }

  /**
   * Resolves once the layer knows enough about its source to ask for tiles:
   * at once for a URL template, after the header and metadata for a
   * `pmtiles://` archive. A failed read rejects, and the next call retries.
   */
  sourceReady(): Promise<void> {
    const archive = this._archive
    if (!archive || archive.tilejson)
      return Promise.resolve()
    archive.loading ??= this._loadArchiveTileJSON().then(
      (tilejson) => {
        archive.tilejson = tilejson
        archive.loading = undefined
        this._applyArchive(tilejson)
      },
      (error) => {
        archive.loading = undefined
        throw error
      },
    )
    return archive.loading
  }

  /**
   * The archive's TileJSON: from the archive itself, or — with no connection,
   * or in "only offline" mode — from a downloaded map or the offline cache,
   * which keep it under the archive's `pmtiles://` URL next to its tiles.
   */
  async _loadArchiveTileJSON(): Promise<PMTilesTileJSON> {
    const key = pmtilesSourceUrl(this.options!.url!)
    const maps = await activeOfflineMaps()
    const offline = async (): Promise<PMTilesTileJSON | undefined> => {
      const hit = (maps?.enabled ? await maps.lookup(key).catch(() => undefined) : undefined)
        ?? await this._offlineCache?.get(key).catch(() => undefined)
      return hit?.data.byteLength ? JSON.parse(new TextDecoder().decode(hit.data)) as PMTilesTileJSON : undefined
    }

    if (maps?.enabled && maps.onlyOffline) {
      const stored = await offline()
      if (!stored)
        throw new Error(`Only using offline maps, and ${key} is not downloaded`)
      return stored
    }

    try {
      const tilejson = await pmtilesTileJSON(key, { fetch: this._map?._archiveFetch?.() })
      // Kept for later offline use, like every tile this layer caches.
      void this._offlineCache?.put(key, new TextEncoder().encode(JSON.stringify(tilejson)), 'application/json').catch(() => {})
      return tilejson
    }
    catch (error) {
      const stored = await offline()
      if (stored)
        return stored
      throw error
    }
  }

  /** The archive's TileJSON, for a `pmtiles://` source that has loaded it. */
  getTileJSON(): PMTilesTileJSON | undefined {
    return this._archive?.tilejson
  }

  /**
   * Fill in what the archive knows and the options left unset. Zooms are the
   * archive's tile zooms shifted into the grid's, the same shift the map
   * applies to a style source's `minzoom` / `maxzoom` (see `_getZoomForUrl`).
   */
  _applyArchive(tilejson: PMTilesTileJSON): void {
    const options = this.options! as VectorTileMapLayerOptions & { bounds?: unknown }
    const tileSize = this.getTileSize().x
    const implied = tileSize > 0 ? Math.round(Math.log2(256 / tileSize)) : 0
    const toGrid = (z: number): number => z - implied - (options.zoomOffset ?? 0)

    // Past the top zoom, tiles draw their ancestor's quadrant: overzoom works
    // exactly as it does for a source whose style states its `maxzoom`.
    if (options.sourceMaxZoom === undefined)
      options.sourceMaxZoom = toGrid(tilejson.maxzoom)

    // The two below change which tiles the grid asks for, so tiles created
    // while the header was on its way are laid out again. Neither happens for
    // a planet (minzoom 0, whole-world bounds), only for regional extracts.
    let regrid = false
    if (options.minNativeZoom === undefined && tilejson.minzoom > 0) {
      options.minNativeZoom = toGrid(tilejson.minzoom)
      regrid = true
    }
    const [west, south, east, north] = tilejson.bounds
    const world = west <= -180 && east >= 180 && south <= -85 && north >= 85
    if (!options.bounds && !world && west < east && south < north) {
      options.bounds = [[south, west], [north, east]]
      regrid = true
    }

    if (!options.attribution && tilejson.attribution) {
      options.attribution = tilejson.attribution
      // Added to the map after the control already read this layer's (empty)
      // credit; the control removes it again with the layer.
      this._map?.attributionControl?.addAttribution(tilejson.attribution)
    }

    if (regrid && this._map)
      this.redraw()
  }

  // Lazy accessors — callers may pass atlases via options, but symbol layers
  // work out-of-the-box without any explicit setup.
  getGlyphAtlas(): GlyphAtlas {
    if (!this._glyphAtlas)
      this._glyphAtlas = new GlyphAtlas()
    return this._glyphAtlas
  }

  getIconAtlas(): IconAtlas {
    if (!this._iconAtlas)
      this._iconAtlas = new IconAtlas()
    return this._iconAtlas
  }

  // -------------------------------------------------------------------------
  // Feature-state wiring
  // -------------------------------------------------------------------------

  setFeatureStateLookup(fn: (src: string, srcLayer: string, id: number | string) => Record<string, unknown>): this {
    this._featureStateLookup = fn
    return this
  }

  setSourceId(id: string): this {
    this._sourceId = id
    return this
  }

  // Re-rasterize every already-decoded tile without refetching. Called from
  // Map when feature-state changes — pure paint-side update.
  _repaintDecodedTiles(): void {
    this._invalidateLabels()
    this._repaintTiles()
  }

  /** The tiles' own pictures, drawn again from what is decoded. */
  _repaintTiles(): void {
    for (const entry of this._decodedTiles.values()) {
      if (!entry.tile)
        continue
      if (entry.gl && !entry.gl.ctx.isLost()) {
        entry.gl.clear()
      }
      else {
        if (entry.gl) {
          entry.gl.destroy()
          entry.gl = null
        }
        const ctx = entry.canvas.getContext('2d')
        if (!ctx)
          continue
        // Untransformed: the backing store is measured in device pixels, and
        // the draw pass sets its own CSS-pixel transform.
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.clearRect(0, 0, entry.canvas.width, entry.canvas.height)
      }
      try {
        this._drawTile(entry.canvas, entry.tile, { x: entry.coords.x, y: entry.coords.y, z: entry.coords.z } as Point & { z: number })
      }
      catch {
        // Swallow repaint errors — the next tile cycle will retry via fetch.
      }
    }
    // For whatever reads the tiles' pictures, as the globe does.
    this.fire('repaint')
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  setStyleLayers(layers: VectorTileStyleInput): this {
    this._styleLayers = normalizeVectorStyleLayers(layers, this.options?.source)
    this._invalidateLabels()
    this._labelPlacer?.reset()
    this.redraw()
    this._refreshSymbols()
    return this
  }

  /**
   * Swap the style layers and re-rasterise what is already decoded.
   *
   * Unlike `setStyleLayers`, this does not refetch: a colour or filter change
   * cannot alter the tile bytes, and throwing away good tiles to re-download
   * identical ones makes a theme switch flash and cost a round trip per tile.
   */
  updateStyleLayers(layers: VectorTileStyleInput): this {
    this._styleLayers = normalizeVectorStyleLayers(layers, this.options?.source)
    this._labelPlacer?.reset()
    this._repaintDecodedTiles()
    this._refreshSymbols()
    return this
  }

  getStyleLayer(id: string): VectorTileStyleLayer | undefined {
    for (const layer of this._styleLayers) {
      if (layer.id === id)
        return layer
    }
    return undefined
  }

  queryRenderedFeatures(opts?: QueryRenderedFeaturesOptions): QueryRenderedFeature[]
  queryRenderedFeatures(geometry: QueryGeometry | undefined, opts?: QueryRenderedFeaturesOptions): QueryRenderedFeature[]
  queryRenderedFeatures(
    geometryOrOpts?: QueryGeometry | QueryRenderedFeaturesOptions,
    maybeOpts?: QueryRenderedFeaturesOptions,
  ): QueryRenderedFeature[] {
    const opts = queryRenderedArgs(geometryOrOpts, maybeOpts)
    let queryPoint: Point | undefined
    let queryBBox: [[number, number], [number, number]] | undefined
    if (opts.bbox) {
      queryBBox = opts.bbox
    }
    else if (opts.point) {
      const p = opts.point
      queryPoint = Array.isArray(p) ? ({ x: p[0], y: p[1] } as Point) : p
    }

    const layerFilter = opts.layers
    const out: QueryRenderedFeature[] = []
    const tileSize = this.getTileSize().x
    const queryZoom = this._map?.getZoom?.() ?? 0
    // The caller's own filter, run as a layer's would be.
    const extraFilter: VectorTileStyleLayer | null = opts.filter == null
      ? null
      : ({ id: '_query', type: 'fill', sourceLayer: '', filter: opts.filter } as VectorTileStyleLayer)
    const passes = (styleLayer: VectorTileStyleLayer, feature: DecodedFeature, coords: { x: number, y: number, z: number }): boolean =>
      filterPasses(styleLayer, feature, queryZoom, coords) && (!extraFilter || filterPasses(extraFilter, feature, queryZoom, coords))

    // Standing prisms are picked by the face under the pointer rather than by
    // the ground under it; everything else, and prisms too where there is no
    // 3D pass to have stood them up, by footprint.
    const standing = queryPoint && this._buildingOverlay?.active ? this._extrusionLayers(queryZoom) : []
    const picked = new Set(standing.map(l => l.id))
    // A feature cut by tile edges is in each tile it touches.
    const seenIds = new Set<string>()

    for (const entry of this._decodedTiles.values()) {
      if (!entry.tile)
        continue

      // If we have no query region at all, return every filtered feature.
      if (queryPoint === undefined && queryBBox === undefined) {
        for (const styleLayer of this._styleLayers) {
          if (layerFilter && !layerFilter.includes(styleLayer.id))
            continue
          if (styleLayer.layout?.visibility === 'none')
            continue
          const mvtLayer = entry.tile.layers[styleLayer.sourceLayer]
          if (!mvtLayer)
            continue
          for (let i = 0; i < mvtLayer.length; i++) {
            const feature = mvtLayer.feature(i)
            if (!passes(styleLayer, feature, entry.coords))
              continue
            out.push({ feature, layer: styleLayer, tile: entry.coords })
          }
        }
        continue
      }

      // Project container coords to this tile's local (tile-extent) space.
      const localQuery = projectQueryToTile(queryPoint, queryBBox, entry.coords, this._map, tileSize, this._subTile(entry.coords))
      if (!localQuery)
        continue

      // Gather candidates via the tile's spatial index (or via a linear scan
      // if the index isn't ready yet — e.g. tests that construct tiles ad hoc).
      const candidates = collectCandidates(entry, localQuery)
      if (candidates.length === 0)
        continue

      // Group candidate feature indexes by source-layer name so we can
      // intersect with the caller's `layers` filter efficiently.
      for (const styleLayer of this._styleLayers) {
        if (layerFilter && !layerFilter.includes(styleLayer.id))
          continue
        if (styleLayer.layout?.visibility === 'none' || picked.has(styleLayer.id))
          continue

        const mvtLayer = entry.tile.layers[styleLayer.sourceLayer]
        if (!mvtLayer)
          continue

        // Dedupe candidate feature indexes for this source layer — a single
        // feature should never land in `out` twice for the same style layer.
        const seen = new Set<number>()
        for (const cand of candidates) {
          if (cand.sourceLayerName !== styleLayer.sourceLayer)
            continue
          if (seen.has(cand.featureIndex))
            continue
          seen.add(cand.featureIndex)

          const feature = mvtLayer.feature(cand.featureIndex)
          if (!passes(styleLayer, feature, entry.coords))
            continue

          if (!featurePreciseHit(feature, localQuery, styleLayer, tileSize, this._map?.getZoom?.() ?? entry.coords.z))
            continue
          // Once per feature, however many tiles it is cut across — or held
          // at, when a parent level is still decoded under the current one.
          if (feature.id !== undefined) {
            const id = `${styleLayer.id}|${typeof feature.id}:${feature.id}`
            if (seenIds.has(id))
              continue
            seenIds.add(id)
          }
          out.push({ feature, layer: styleLayer, tile: entry.coords })
        }
      }
    }

    if (standing.length) {
      const wanted = layerFilter ? standing.filter(l => layerFilter.includes(l.id)) : standing
      out.unshift(...this._pickExtrusions(queryPoint!, wanted, passes))
    }

    return out
  }

  /**
   * Scan every decoded tile for features in a given source-layer, ignoring
   * whether the feature is actually painted in the current style. Matches
   * Mapbox GL JS's `map.querySourceFeatures(...)` for vector sources.
   *
   * Note that the results still reflect only what has been fetched — tiles
   * that the map hasn't requested yet won't contribute features.
   */
  querySourceFeatures(opts: { sourceLayer?: string, filter?: unknown } = {}): QuerySourceFeature[] {
    const out: QuerySourceFeature[] = []
    const wantLayer = opts.sourceLayer
    const queryZoom = this._map?.getZoom?.() ?? 0

    // Delegate to the same filter evaluator the renderer uses so we
    // accept both expression form (`['==', ['get', 'x'], 'y']`) and
    // legacy filter form (`['==', 'x', 'y']`). A `null`/`undefined`
    // filter means no filtering.
    const shimLayer: VectorTileStyleLayer | null = opts.filter === undefined
      ? null
      : ({ id: '_query', type: 'fill', sourceLayer: '', filter: opts.filter } as VectorTileStyleLayer)

    const seen = new Set<string>()
    for (const entry of this._decodedTiles.values()) {
      if (!entry.tile)
        continue
      for (const [layerName, mvtLayer] of Object.entries(entry.tile.layers)) {
        if (wantLayer && layerName !== wantLayer)
          continue
        for (let i = 0; i < mvtLayer.length; i++) {
          const feature = mvtLayer.feature(i)
          if (shimLayer && !filterPasses(shimLayer, feature, queryZoom))
            continue
          // Dedup features that appear in multiple tiles via their id when
          // present; otherwise allow duplicates (no reliable global identity).
          const id = (feature as any).id
          if (id !== undefined) {
            const key = `${layerName}|${typeof id}|${id}`
            if (seen.has(key))
              continue
            seen.add(key)
          }
          out.push({ feature, sourceLayer: layerName, tile: entry.coords })
        }
      }
    }
    return out
  }

  // -------------------------------------------------------------------------
  // GridLayer overrides
  // -------------------------------------------------------------------------

  /**
   * Backing-store pixels per CSS pixel.
   *
   * A tile canvas sized in CSS pixels is stretched across twice as many device
   * pixels on a retina screen, which is why roads and labels looked soft: every
   * tile was being upscaled 2x by the browser. Rendering at the device
   * resolution and letting CSS scale it back down is the whole fix.
   */
  _pixelRatio(): number {
    const ratio = typeof window !== 'undefined' ? window.devicePixelRatio : 1
    // Clamped: 3x costs 9x the fill rate for a difference nobody can see, and
    // a bogus value from a headless environment should not allocate wildly.
    return Math.min(2, Math.max(1, ratio || 1))
  }

  createTile(coords: Point & { z: number }, done: (err: any, tile: HTMLElement) => void): HTMLElement {
    const size = this.getTileSize()
    const ratio = this._pixelRatio()
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(size.x * ratio)
    canvas.height = Math.round(size.y * ratio)
    // GridLayer sizes the element in CSS pixels; the backing store above is
    // what actually gets drawn into. Guarded because the test DOM's canvas has
    // no style object.
    if (canvas.style) {
      canvas.style.width = `${size.x}px`
      canvas.style.height = `${size.y}px`
    }
    canvas.setAttribute('role', 'presentation')

    const abort = new AbortController()
    const entry: DecodedTileEntry = {
      canvas,
      tile: null,
      coords: { x: coords.x, y: coords.y, z: coords.z },
      abort,
      index: null,
      gl: null,
    }
    this._decodedTiles.set(canvas, entry)

    const localSource = this.options!.localSource
    if (localSource) {
      // Local tiles are built in memory, synchronously, but `done` waits for
      // a microtask: GridLayer registers the tile only once `createTile`
      // returns, and a tile reported ready before then was never marked
      // loaded, so it stayed `visibility: hidden`. Every geojson style source
      // drew its tiles and showed none of them.
      this._drawLocalTile(localSource, canvas, entry, coords, (err, tile) => queueMicrotask(() => done(err, tile)))
      return canvas
    }

    // A `pmtiles://` source whose header has not arrived yet: which tile to
    // read past the archive's top zoom is not known, so wait for it. One
    // shared read however many tiles are waiting.
    if (this._archive && !this._archive.tilejson) {
      this.sourceReady().then(
        () => {
          // Removed (or the view moved on) while waiting: nothing to fetch.
          if (entry.abort.signal.aborted) {
            done(new DOMException('aborted', 'AbortError'), canvas)
            return
          }
          this._fetchAndDraw(this.getTileUrl(coords), canvas, entry, coords, done).catch(err => done(err, canvas))
        },
        err => done(err, canvas),
      )
      return canvas
    }

    const url = this.getTileUrl(coords)

    // Use a microtask-friendly fetch: don't throw out of createTile — errors
    // must reach `done()` so GridLayer's tile bookkeeping stays consistent.
    this._fetchAndDraw(url, canvas, entry, coords, done).catch((err) => {
      // Safety net: _fetchAndDraw already funnels errors through `done`.
      // This catch only fires for unexpected programmer errors.
      done(err, canvas)
    })

    return canvas
  }

  getEvents(): Record<string, any> {
    const events = super.getEvents()
    events.flyprewarm = this._onFlyPrewarm
    return events
  }

  _onMoveEnd(e?: any): void {
    super._onMoveEnd(e)
    if (this._prewarmClaims?.length && !this._map?._animatingZoom && !(e && (e.zoomAnim || e.wheelZoom || e.easeTo || e.pinch || e.flyTo))) {
      clearTimeout(this._prewarmReleaseTimer as any)
      this._prewarmReleaseTimer = setTimeout(() => this._clearFlyPrewarm(), 600)
    }
  }

  /**
   * Silently fetch, decode, and pre-mesh the destination's unique source tiles
   * early in a `flyTo` arc so 3D skylines and street tiles are already warm in
   * `_sourceCache` and `_buildingMeshes` before the camera descends to them.
   */
  _onFlyPrewarm(e: { center: any, zoom: number, bearing?: number, pitch?: number }): void {
    this._clearFlyPrewarm()
    if (!this._map || !this.options!.url || this.options!.localSource || !this.options!.updateWhenZooming)
      return
    if (this._archive && !this._archive.tilejson)
      return

    const covering = this._coveringTilesFor(e.center, e.zoom, e.bearing, e.pitch)
    if (!covering.length)
      return

    const seen = new Set<string>()
    const targets: Array<{ key: string, coords: Point & { z: number }, url: string }> = []
    for (const coords of covering) {
      const key = this._sourceKey(coords)
      if (seen.has(key))
        continue
      seen.add(key)
      targets.push({ key, coords, url: this.getTileUrl(coords) })
      if (targets.length >= 8)
        break
    }

    const keys = new Set<string>()
    const claims: DecodedTileEntry[] = []
    this._prewarmKeys = keys
    this._prewarmClaims = claims

    const wantsBuildings = this._styleLayers.some(l =>
      l.type === 'fill-extrusion'
      && l.layout?.visibility !== 'none'
      && !(l.minzoom !== undefined && e.zoom < l.minzoom)
      && !(l.maxzoom !== undefined && e.zoom > l.maxzoom),
    )

    for (const target of targets) {
      keys.add(target.key)
      const abort = new AbortController()
      const claim: DecodedTileEntry = {
        canvas: null as unknown as HTMLCanvasElement,
        tile: null,
        coords: { x: target.coords.x, y: target.coords.y, z: target.coords.z },
        abort,
        index: null,
        gl: null,
      }
      claims.push(claim)
      void this._acquireSource(target.key, target.url, claim).then((source) => {
        if (abort.signal.aborted || this._prewarmClaims !== claims) {
          this._releaseSource(claim)
          return
        }
        claim.tile = source.tile
        if (wantsBuildings && this._buildingsActive()) {
          this._prewarmMeshQueue ??= []
          this._prewarmMeshQueue.push({ coords: claim.coords, tile: source.tile })
          this._pumpPrewarmMeshes()
        }
      }, () => {
        this._releaseSource(claim)
      })
    }
  }

  /** Build at most one pre-warmed building mesh per animation frame to avoid jank. */
  _pumpPrewarmMeshes(): void {
    if (this._prewarmMeshFrame !== undefined || !this._prewarmMeshQueue?.length)
      return
    const step = (): void => {
      this._prewarmMeshFrame = undefined
      const queue = this._prewarmMeshQueue
      if (!queue?.length || !this._map)
        return
      const next = queue.shift()!
      const key = this._sourceKey(next.coords)
      if (this._prewarmKeys?.has(key) && this._buildingsActive()) {
        const all = this._styleLayers.filter(l => l.type === 'fill-extrusion' && l.layout?.visibility !== 'none')
        if (all.length) {
          const dummy: DecodedTileEntry = {
            canvas: null as unknown as HTMLCanvasElement,
            tile: next.tile,
            coords: next.coords,
            abort: new AbortController(),
            index: null,
            gl: null,
          }
          this._buildingsFor(dummy, all)
          const built = this._buildingMeshes?.get(key)
          if (built)
            built.appearAt = 0
        }
      }
      if (queue.length)
        this._pumpPrewarmMeshes()
    }
    this._prewarmMeshFrame = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(step)
      : (setTimeout(step, 0) as unknown as number)
  }

  _clearFlyPrewarm(): void {
    clearTimeout(this._prewarmReleaseTimer as any)
    this._prewarmReleaseTimer = undefined
    if (this._prewarmMeshFrame !== undefined) {
      if (typeof cancelAnimationFrame === 'function')
        cancelAnimationFrame(this._prewarmMeshFrame)
      else
        clearTimeout(this._prewarmMeshFrame as any)
      this._prewarmMeshFrame = undefined
    }
    this._prewarmMeshQueue = undefined
    const claims = this._prewarmClaims
    this._prewarmClaims = undefined
    this._prewarmKeys = undefined
    if (claims) {
      for (const claim of claims) {
        claim.abort.abort()
        this._releaseSource(claim)
      }
    }
  }

  onAdd(map: any): void {
    super.onAdd(map)
    this._initSymbolOverlay()
  }

  onRemove(map: any): void {
    this._clearFlyPrewarm()
    this._destroySymbolOverlay()
    for (const [canvas, entry] of this._decodedTiles) {
      entry.abort.abort()
      this._releaseSource(entry)
      entry.gl?.destroy()
      canvas.width = 0
      canvas.height = 0
    }
    this._decodedTiles.clear()
    for (const pending of this._sourcePending.values())
      pending.abort.abort()
    this._sourcePending.clear()
    this._sourceCache.clear()
    this._buildingMeshes?.clear()
    this._treeMeshes?.clear()
    this._occlusion = null
    this._occlusionMemo = undefined
    this._extrusionDrawn = undefined
    if (this._holdsDecodePool) {
      this._holdsDecodePool = false
      void releaseDecodePool()
    }
    super.onRemove(map)
  }

  _removeTile(key: string): void {
    const tile = this._tiles?.[key]
    if (tile) {
      const canvas = tile.el as HTMLCanvasElement
      const entry = this._decodedTiles.get(canvas)
      if (entry) {
        entry.abort.abort()
        this._releaseSource(entry)
        entry.gl?.destroy()
        this._decodedTiles.delete(canvas)
      }
      canvas.width = 0
      canvas.height = 0
    }
    super._removeTile(key)
    this._refreshSymbols()
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  getTileUrl(coords: Point & { z: number }): string {
    // The ancestor's URL when overzoomed, so every sibling asks for the same
    // one and the HTTP cache serves the rest.
    const sub = this._subTile(coords)
    const data: any = Object.create(this.options!)
    data.s = getSubdomain(sub, this.options!.subdomains ?? 'abc')
    data.x = sub.x
    data.y = sub.y
    data.z = this._getZoomForUrl(sub.z)
    data.r = ''
    return composeTileUrl(this.options!.url ?? '', data)
  }

  /**
   * The zoom to ask the service for.
   *
   * Tile *indices* come from GridLayer, which lays the grid out over the CRS's
   * 256px-per-tile pixel world — so with 512px tiles there are half as many
   * across, and the indices are those of zoom `z - 1`. Requesting zoom `z` with
   * them names a real tile in the wrong part of the world: point a 512px
   * OpenMapTiles source at Santa Monica and it returns open ocean.
   */
  /**
   * Which published tile backs this one, and which part of it to draw.
   *
   * Past `sourceMaxZoom` there are no tiles to fetch, so the grid keeps going
   * and every tile beyond the cap renders a sub-rectangle of its nearest
   * published ancestor. The alternative — clamping the grid and letting the
   * level scale up — magnifies a finished bitmap, which is why overzoomed
   * labels and roads went soft.
   *
   * `f` is how many tiles across the ancestor now covers, and `sx`/`sy` are
   * this tile's position within it.
   */
  _subTile(coords: { x: number, y: number, z: number }): { x: number, y: number, z: number, f: number, sx: number, sy: number } {
    const cap = this.options!.sourceMaxZoom
    if (cap === undefined || coords.z <= cap)
      return { x: coords.x, y: coords.y, z: coords.z, f: 1, sx: 0, sy: 0 }

    const f = 2 ** (coords.z - cap)
    const x = Math.floor(coords.x / f)
    const y = Math.floor(coords.y / f)
    return { x, y, z: cap, f, sx: coords.x - x * f, sy: coords.y - y * f }
  }

  _getZoomForUrl(z: number): number {
    const tileSize = this.getTileSize().x
    const crsTileSize = 256
    const implied = tileSize > 0 ? Math.round(Math.log2(crsTileSize / tileSize)) : 0
    return z + implied + (this.options!.zoomOffset ?? 0)
  }

  /**
   * Create the overlay labels are drawn on, and keep it in step with the map.
   *
   * Labels are placed every frame the camera moves, not only when it stops:
   * the overlay is redrawn in the same frame as the move that prompted it, so
   * a street name stays on its street through a zoom rather than hanging where
   * it was until the gesture ends. See `LabelPlacer` for what keeps that cheap
   * and steady.
   */
  _initSymbolOverlay(): void {
    if (this._symbolOverlay || !this._map)
      return

    this._labelPlacer ??= new LabelPlacer()
    this._symbolOverlay = new SymbolOverlay(this._map, {
      // Buildings and labels move together, in the same frame.
      drawSymbols: (ctx, collision) => {
        const buildings = this._drawBuildings()
        return this._drawSymbols(ctx, collision) || buildings
      },
      createCollisionIndex: () => new CollisionIndex(),
    })

    // Camera changes redraw within the frame; everything else can wait for
    // the next one.
    const follow = (): void => this._symbolOverlay?.scheduleSync()
    const settle = (): void => this._symbolOverlay?.schedule()

    this._symbolHandlers = {
      move: follow,
      zoom: follow,
      rotate: follow,
      pitch: follow,
      moveend: settle,
      zoomend: settle,
      rotateend: settle,
      pitchend: settle,
      resize: follow,
      load: settle,
      viewreset: follow,
      // Landmarks and trees: their own draws need a frame; a landmark taking
      // its building's place, or trees turned on, need the meshes again.
      scene3dchange: ((e: { rebuild?: boolean }) => {
        if (!isSceneHost(this._map, this))
          return
        if (e?.rebuild)
          this._invalidateLabels()
        else
          this._refreshSymbols()
      }) as () => void,
    }
    for (const [event, fn] of Object.entries(this._symbolHandlers))
      this._map.on(event, fn)
  }

  _destroySymbolOverlay(): void {
    if (this._symbolHandlers && this._map) {
      for (const [event, fn] of Object.entries(this._symbolHandlers))
        this._map.off(event, fn)
    }
    this._symbolHandlers = undefined
    this._symbolOverlay?.remove()
    this._symbolOverlay = undefined
    this._labelPlacer?.reset()
    this._buildingOverlay?.remove()
    this._buildingOverlay = undefined
  }

  /**
   * Remake every tile. What was built from the old ones goes with them: a
   * building mesh is kept by source tile, and new data arrives under the same
   * tile numbers, so without this a geojson source given new data kept
   * standing the prisms of the old.
   */
  redraw(): this {
    this._invalidateLabels()
    return super.redraw()
  }

  /** Ask for a label repaint — after tiles decode, or a style change. */
  _refreshSymbols(): void {
    this._symbolOverlay?.schedule()
  }

  /**
   * Throw away everything built from the tiles under the old style or data —
   * every tile's resolved labels, building meshes and trees — and repaint.
   */
  _invalidateLabels(): void {
    this._symbolLayersCache = undefined
    this._labelVersion = (this._labelVersion ?? 0) + 1
    this._meshVersion = (this._meshVersion ?? 0) + 1
    this._refreshSymbols()
  }

  /** The labels alone, where nothing the meshes are built from has changed. */
  _invalidateLabelsOnly(): void {
    this._symbolLayersCache = undefined
    this._labelVersion = (this._labelVersion ?? 0) + 1
    this._refreshSymbols()
  }

  /** The building meshes and trees alone. */
  _invalidateMeshes(): void {
    this._meshVersion = (this._meshVersion ?? 0) + 1
    this._refreshSymbols()
  }

  /**
   * Tile pixels to container pixels for the camera as it is this frame.
   *
   * Written out rather than routed through `latLngToContainerPoint`, for two
   * reasons. Cost: a label's points — every vertex of every street name, every
   * frame — take a few multiplications each instead of an unproject and a
   * reproject. And exactness: `latLngToContainerPoint` rounds to whole pixels,
   * which is right for a marker at rest and wrong for anything derived from
   * it. The previous version solved a per-tile affine from three rounded
   * corners, so every tile's scale and offset were off by up to a pixel in a
   * direction that changed from frame to frame — during a slow zoom, labels
   * shook on the spot, and labels from neighbouring tiles shook differently.
   *
   * Tile pixels to layer pixels is a scale and an offset; bearing and pitch
   * after it are `layerPointToContainerPoint`'s maths, without the rounding.
   */
  _tileProjector(coords: { x: number, y: number, z: number }): ((x: number, y: number) => { x: number, y: number } | null) | null {
    const map = this._map
    if (!map)
      return null
    const size = this.getTileSize().x
    const mapZoom = map.getZoom()
    const k = map.getZoomScale(mapZoom, coords.z)
    const origin = map.getPixelOrigin()
    const ox = coords.x * size * k - origin.x
    const oy = coords.y * size * k - origin.y
    const view = map.getSize()
    const cx = view.x / 2
    const cy = view.y / 2
    const pos = map._getMapPanePos()

    // On terrain: the same camera, with each point raised by the ground's
    // height there, so labels stand on the slope (map/TerrainView.ts).
    if (map._terrainActive?.())
      return map._terrainView.tileProjector(ox, oy, k)

    // Round the globe: the tile pixel's place, onto the sphere. Labels well
    // round towards the rim are left off, where the globe turns
    // away and they would crowd together.
    if (map._globeActive?.()) {
      const cam = map._globeCamera()
      const world = map.options.crs.scale(coords.z)
      return (x, y) => {
        const fx = (coords.x * size + x) / world
        const fy = (coords.y * size + y) / world
        const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * fy))) * 180 / Math.PI
        const g = globeProject(cam, lat, fx * 360 - 180)
        return g.z < 0.35 ? null : { x: g.x, y: g.y }
      }
    }

    if (!map._bearing && !map._pitch)
      return (x, y) => ({ x: x * k + ox + pos.x, y: y * k + oy + pos.y })

    const b = (-(map._bearing ?? 0) * Math.PI) / 180
    const t = ((map._pitch ?? 0) * Math.PI) / 180
    const cb = Math.cos(b)
    const sb = Math.sin(b)
    const ct = Math.cos(t)
    const st = Math.sin(t)
    const { h } = map._cameraGeometry()
    return (x, y) => {
      const dx = x * k + ox - cx
      const dy = y * k + oy - cy
      const rx = dx * cb - dy * sb
      const ry = dx * sb + dy * cb
      const depth = h - ry * st
      // Labels on ground drawn at under a third of its size near the
      // centre are left off: towards the horizon they would be stacked too
      // tightly to read, and Apple Maps thins them out the same way.
      if (depth <= 0 || h / depth < 1 / 3)
        return null
      const scale = h / depth
      return { x: cx + pos.x + rx * scale, y: cy + pos.y + ry * ct * scale }
    }
  }

  /**
   * Which decoded tiles supply labels this frame.
   *
   * The current zoom level's tiles, plus any tile from another level still
   * standing in for current ones that have not arrived yet. Taking every
   * decoded tile would label the same street twice — once from the level
   * being zoomed away from, once from the one being zoomed to — and taking
   * only current ones would blank the labels for the moment it takes the new
   * level to load.
   */
  _labelEntries(isReady: (entry: DecodedTileEntry) => boolean = entry => entry.labels?.version === this._labelVersion): DecodedTileEntry[] {
    const current: DecodedTileEntry[] = []
    const currentSet = new Set<DecodedTileEntry>()
    const others: DecodedTileEntry[] = []
    const currentCoords: Array<{ coords: { x: number, y: number, z: number }, ready: boolean }> = []

    for (const tile of Object.values(this._tiles ?? {}) as any[]) {
      if (!tile?.current || !tile.coords)
        continue
      const entry = this._decodedTiles.get(tile.el as HTMLCanvasElement)
      const resolved = !!entry?.tile && isReady(entry)
      currentCoords.push({ coords: tile.coords, ready: resolved })
      if (entry?.tile) {
        current.push(entry)
        currentSet.add(entry)
      }
    }

    for (const entry of this._decodedTiles.values()) {
      if (!entry.tile || currentSet.has(entry))
        continue
      // Kept only where it still covers something the current level cannot
      // label yet.
      let overlapsAny = false
      let covered = true
      for (const c of currentCoords) {
        if (!tilesOverlap(c.coords, entry.coords))
          continue
        overlapsAny = true
        if (!c.ready) {
          covered = false
          break
        }
      }
      if (overlapsAny && !covered)
        others.push(entry)
    }

    // The fallback level goes after the current one, so where both have the
    // same label the current tile's copy is the one kept.
    return current.concat(others)
  }

  /**
   * Resolve a tile's labels, reusing them until something invalidates them.
   *
   * Evaluated at the tile's own zoom, as the style spec evaluates layout: a
   * tile's labels are a property of the tile, not of the camera, which is
   * what makes them cheap to carry through a zoom.
   */
  /**
   * Whether `fill-extrusion` layers are drawn as 3D buildings. Creates the
   * building canvas the first time it is asked, and remembers a refusal — no
   * WebGL — so tiles fall back to flat footprints without asking again.
   */
  _buildingsActive(): boolean {
    if (this._buildingOverlay === undefined) {
      const pane = this._map?.getPane?.('buildingPane') ?? null
      const scene = sceneBusy(this._map) && isSceneHost(this._map, this)
      if (!pane || !(scene || this._styleLayers.some(l => l.type === 'fill-extrusion')))
        return false
      const overlay = new BuildingOverlay(pane)
      this._buildingOverlay = overlay.active ? overlay : null
    }
    return !!this._buildingOverlay?.active
  }

  /**
   * The building meshes for the source tile behind `entry`, one per
   * `fill-extrusion` layer, built once and kept until something invalidates
   * them (see `_labelVersion`).
   *
   * Built in the source tile's own pixels. Height, base and colour are
   * evaluated at its zoom, as the style spec evaluates layout; opacity is left
   * to the frame, so a layer can fade in with the live zoom.
   */
  _buildingsFor(entry: DecodedTileEntry, layers: VectorTileStyleLayer[]): Array<{ layer: string, mesh: BuildingMesh }> {
    const key = this._sourceKey(entry.coords)
    this._buildingMeshes ??= new globalThis.Map()
    const cached = this._buildingMeshes.get(key)
    if (cached && cached.version === this._meshVersion)
      return cached.meshes
    for (const item of cached?.meshes ?? [])
      this._buildingOverlay?.release(item)

    const meshes: Array<{ layer: string, mesh: BuildingMesh }> = []
    const occluders: Occluder[] = []
    const prisms = new globalThis.Map<string, PrismRef[]>()
    const unraised = new globalThis.Map<string, Array<{ styleLayer: VectorTileStyleLayer, feature: number }>>()
    const tile = entry.tile
    this._meshBuilds = (this._meshBuilds ?? 0) + 1
    if (tile) {
      const sub = this._subTile(entry.coords)
      const source = { x: sub.x, y: sub.y, z: sub.z }
      const size = this.getTileSize().x
      const map = this._map
      // Landmarks standing in for a building take its place.
      const replaced = map && isSceneHost(map, this) ? replacedPoints(map, sceneOf(map).landmarks, source, size) : []
      // And an indoor plan showing takes the place of the building it is in.
      const cleared = map && isSceneHost(map, this) ? clearedBoxes(map, sceneOf(map).cleared?.values(), source, size) : []
      const mpp = this._metresPerPixel(source, size)

      for (const styleLayer of layers) {
        const mvtLayer = tile.layers[styleLayer.sourceLayer]
        if (!mvtLayer)
          continue
        const scale = size / (mvtLayer.extent || 4096)
        const footprints: BuildingFootprint[] = []
        // This layer's prisms, to be pointed at its mesh once that is built.
        const placed: Array<{ key: string, ref: Omit<PrismRef, 'item'> }> = []

        // Pre-compile paint expressions once per style layer instead of
        // re-checking `isExpression` + WeakMap + allocating 3 context objects per building.
        const paint = styleLayer.paint
        const rawHeight = paint?.['fill-extrusion-height']
        const rawBase = paint?.['fill-extrusion-base']
        const rawColor = paint?.['fill-extrusion-color']
        const heightExpr = isExpression(rawHeight) ? compiledPaint(rawHeight as object) : null
        const baseExpr = isExpression(rawBase) ? compiledPaint(rawBase as object) : null
        const colorExpr = isExpression(rawColor) ? compiledPaint(rawColor as object) : null
        const constHeight = !heightExpr ? Number(rawHeight ?? 0) : (!heightExpr.dependsOnFeature && !heightExpr.dependsOnFeatureState ? Number(heightExpr.evaluate({ zoom: source.z }) ?? 0) : Number.NaN)
        const constBase = !baseExpr ? Number(rawBase ?? 0) : (!baseExpr.dependsOnFeature && !baseExpr.dependsOnFeatureState ? Number(baseExpr.evaluate({ zoom: source.z }) ?? 0) : Number.NaN)
        const constColor = !colorExpr
          ? parseCssColor((rawColor as string | undefined) ?? '#000', 1)
          : (!colorExpr.dependsOnFeature && !colorExpr.dependsOnFeatureState ? parseCssColor((colorExpr.evaluate({ zoom: source.z }) as string | undefined) ?? '#000', 1) : null)
        const needsState = (heightExpr?.dependsOnFeatureState ?? false) || (baseExpr?.dependsOnFeatureState ?? false) || (colorExpr?.dependsOnFeatureState ?? false)
        const lookup = needsState ? this._featureStateLookup : undefined
        const sourceId = this._sourceId ?? ''
        const sourceLayerName = styleLayer.sourceLayer
        const hasFilter = styleLayer.filter !== undefined
        const evalFeature: { type: 1 | 2 | 3, id: number | string | undefined, properties: Record<string, unknown> } = { type: 3, id: undefined, properties: {} }
        const evalCtx: EvaluationContext = { zoom: source.z, feature: evalFeature, featureState: undefined }

        for (let i = 0; i < mvtLayer.length; i++) {
          const feature = mvtLayer.feature(i)
          if (feature.type !== 3 || (hasFilter && !filterPasses(styleLayer, feature, source.z, source)))
            continue
          const fid = feature.id as number | string | undefined
          const key = fid === undefined ? undefined : prismKey(fid)

          evalFeature.id = fid
          evalFeature.properties = feature.properties as Record<string, unknown>
          evalCtx.featureState = lookup && fid !== undefined ? lookup(sourceId, sourceLayerName, fid) : undefined

          const height = Number.isNaN(constHeight) ? Number(heightExpr!.evaluate(evalCtx) ?? 0) : constHeight
          const base = Number.isNaN(constBase) ? Number(baseExpr!.evaluate(evalCtx) ?? 0) : constBase
          if (!(height > base)) {
            // No prism now; a feature-state change may raise one.
            if (key !== undefined) {
              let list = unraised.get(key)
              if (!list) {
                list = []
                unraised.set(key, list)
              }
              list.push({ styleLayer, feature: i })
            }
            continue
          }
          const color: [number, number, number, number] = constColor !== null
            ? constColor
            : parseCssColor((colorExpr!.evaluate(evalCtx) as string | undefined) ?? '#000', 1)

          // Scale geometry into tile pixels without mutating cached GeoJSONTileSource points.
          const rawRings = feature.loadGeometry()
          const rings: Array<Array<{ x: number, y: number }>> = new Array(rawRings.length)
          for (let ri = 0; ri < rawRings.length; ri++) {
            const rawRing = rawRings[ri]!
            const rLen = rawRing.length
            const scaled: Array<{ x: number, y: number }> = new Array(rLen)
            for (let pi = 0; pi < rLen; pi++) {
              const pt = rawRing[pi]!
              scaled[pi] = { x: pt.x * scale, y: pt.y * scale }
            }
            rings[ri] = scaled
          }
          if (replaced.length && rings[0] && replaced.some(([x, y]) => insideRing(rings[0]!, x, y)))
            continue
          if (cleared.length && rings[0] && clearedBy(rings[0], cleared))
            continue
          const roof = roofOf(evalFeature.properties)
          footprints.push({ rings, height, base, color, ...(roof ? { roof } : {}) })
          const occluderIds: number[] = []
          const ref = { styleLayer, footprint: footprints.length - 1, feature: i, occluders: occluderIds }
          if (key !== undefined)
            placed.push({ key, ref })

          // What labels are hidden behind, and what a pointer picks: each of
          // the feature's polygons, as the mesh has them.
          if (rings.length === 1) {
            const outer = rings[0]!
            if (outer.length >= 3) {
              const n = outer.length
              const coords = new Float32Array(n * 2)
              let minX = Infinity
              let minY = Infinity
              let maxX = -Infinity
              let maxY = -Infinity
              for (let pi = 0; pi < n; pi++) {
                const p = outer[pi]!
                const px = p.x
                const py = p.y
                coords[pi * 2] = px
                coords[pi * 2 + 1] = py
                if (px < minX) minX = px
                if (py < minY) minY = py
                if (px > maxX) maxX = px
                if (py > maxY) maxY = py
              }
              if (maxX > minX && maxY > minY) {
                occluderIds.push(occluders.length)
                occluders.push({
                  ring: coords,
                  minX,
                  minY,
                  maxX,
                  maxY,
                  top: height,
                  base,
                  layer: styleLayer.id,
                  feature: i,
                  ...(fid !== undefined ? { id: fid } : {}),
                })
              }
            }
          }
          else {
            for (const polygon of groupPolygons(rings).polygons) {
              const outer = polygon[0]!
              const n = outer.length
              const coords = new Float32Array(n * 2)
              let minX = Infinity
              let minY = Infinity
              let maxX = -Infinity
              let maxY = -Infinity
              for (let pi = 0; pi < n; pi++) {
                const p = outer[pi]!
                const px = p.x
                const py = p.y
                coords[pi * 2] = px
                coords[pi * 2 + 1] = py
                if (px < minX) minX = px
                if (py < minY) minY = py
                if (px > maxX) maxX = px
                if (py > maxY) maxY = py
              }
              occluderIds.push(occluders.length)
              occluders.push({
                ring: coords,
                minX,
                minY,
                maxX,
                maxY,
                top: height,
                base,
                ...(polygon.length > 1 ? { holes: polygon.slice(1).map(flatRing) } : {}),
                layer: styleLayer.id,
                feature: i,
                ...(fid !== undefined ? { id: fid } : {}),
              })
            }
          }
        }

        if (footprints.length) {
          const item = { layer: styleLayer.id, mesh: buildBuildingMesh(footprints, size, mpp) }
          meshes.push(item)
          for (const { key, ref } of placed) {
            let list = prisms.get(key)
            if (!list) {
              list = []
              prisms.set(key, list)
            }
            list.push({ ...ref, item })
          }
        }
      }
    }

    const sub = this._subTile(entry.coords)
    const subCoords = { x: sub.x, y: sub.y, z: sub.z }
    const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    // Fade in genuinely new city blocks so they don't snap onto screen, but
    // hand off instantly when rebuilding an existing tile or replacing a parent
    // / child mesh that already covered this ground.
    let hadOverlap = !!cached
    if (!hadOverlap && !reducedMotion && meshes.length > 0) {
      for (const other of this._buildingMeshes.values()) {
        if (other.meshes.length > 0 && tilesOverlap(other.coords, subCoords)) {
          hadOverlap = true
          break
        }
      }
    }
    this._buildingMeshes.set(key, {
      version: this._meshVersion,
      meshes,
      occluders: new OccluderIndex(occluders, this.getTileSize().x),
      tile: tile ?? null,
      coords: subCoords,
      prisms,
      unraised,
      appearAt: hadOverlap || reducedMotion || !meshes.length ? 0 : now(),
    })
    return meshes
  }

  /** A feature's height, base and colour as a `fill-extrusion` layer paints it. */
  _prismPaint(styleLayer: VectorTileStyleLayer, feature: DecodedFeature, zoom: number): { height: number, base: number, color: [number, number, number, number] } {
    const paint = styleLayer.paint
    const lookup = this._featureStateLookup
    const featureState = lookup && feature.id !== undefined
      ? lookup(this._sourceId ?? '', styleLayer.sourceLayer, feature.id as number | string)
      : undefined
    const resolve = (value: unknown): unknown => resolvePaintExpression(value, zoom, feature, featureState)
    const color = parseCssColor((resolve(paint?.['fill-extrusion-color']) as string | undefined) ?? '#000', 1)
    return {
      height: Number(resolve(paint?.['fill-extrusion-height']) ?? 0),
      base: Number(resolve(paint?.['fill-extrusion-base']) ?? 0),
      color: [color[0], color[1], color[2], color[3]],
    }
  }

  /**
   * What a change of feature state can alter in what this layer draws: the
   * tiles' own pictures, the labels, the standing prisms. Asked of the style
   * as it is now; compiled expressions are cached, so it is a few lookups.
   */
  _stateDependencies(): { tiles: boolean, symbols: boolean, extrusions: boolean } {
    const deps = { tiles: false, symbols: false, extrusions: false }
    const reads = (values: object | undefined): boolean => !!values && Object.values(values).some(readsFeatureState)
    for (const l of this._styleLayers) {
      if (l.layout?.visibility === 'none' || !(reads(l.paint) || reads(l.layout)))
        continue
      if (l.type === 'symbol')
        deps.symbols = true
      else if (l.type === 'fill-extrusion' && this._buildingsActive())
        deps.extrusions = true
      else
        deps.tiles = true
    }
    return deps
  }

  /**
   * A feature's state has changed: redo what that touches, and no more.
   *
   * The whole of it used to be redone on every change — each decoded tile
   * redrawn, every label resolved again, every tile's prisms meshed again
   * over several frames, blinking as they went — so hovering over a map of
   * three thousand prisms rebuilt three thousand prisms per pointer move.
   * Most styles read feature state in one place; a style that reads it
   * nowhere is not touched at all.
   *
   * `id` is the feature that changed. Without one, everything that reads
   * feature state is redone.
   */
  _featureStateChanged(id?: number | string): void {
    const deps = this._stateDependencies()
    if (deps.tiles)
      this._repaintTiles()
    if (deps.symbols)
      this._invalidateLabelsOnly()
    if (deps.extrusions) {
      if (id === undefined)
        this._invalidateMeshes()
      else
        this._restatePrisms(id)
    }
    if (deps.tiles || deps.symbols || deps.extrusions)
      this._refreshSymbols()
  }

  /**
   * Give the prisms of feature `id` the height, base and colour its state
   * now makes them, where they lie in their tiles' meshes.
   *
   * A prism that appears or disappears, or one with a pitched roof — whose
   * vertices are not simply at the top or the bottom — is beyond patching:
   * the one tile it is in is meshed again.
   */
  _restatePrisms(id: number | string): void {
    const key = prismKey(id)
    for (const cached of this._buildingMeshes?.values() ?? []) {
      // Already due a rebuild, which will read the state as it is.
      if (cached.version !== this._meshVersion || !cached.tile)
        continue
      const zoom = cached.coords.z
      const featureOf = (styleLayer: VectorTileStyleLayer, index: number): DecodedFeature | undefined =>
        cached.tile!.layers[styleLayer.sourceLayer]?.feature(index)

      let rebuild = (cached.unraised.get(key) ?? []).some(({ styleLayer, feature }) => {
        const f = featureOf(styleLayer, feature)
        if (!f)
          return false
        const { height, base } = this._prismPaint(styleLayer, f, zoom)
        return height > base
      })

      for (const ref of rebuild ? [] : cached.prisms.get(key) ?? []) {
        const feature = featureOf(ref.styleLayer, ref.feature)
        const mesh = ref.item.mesh
        if (!feature || !mesh.ranges)
          continue
        const { height, base, color } = this._prismPaint(ref.styleLayer, feature, zoom)
        if (!(height > base) || mesh.pitched?.[ref.footprint]) {
          rebuild = true
          break
        }
        const first = mesh.ranges[ref.footprint * 2]!
        const count = mesh.ranges[ref.footprint * 2 + 1]!
        patchPrism(mesh, first, count, height, base, color)
        this._buildingOverlay?.patch(ref.item, mesh, first, count)
        // Picked, and hiding labels, at the height it now stands.
        for (const n of ref.occluders) {
          const occluder = cached.occluders.buildings[n]!
          occluder.top = height
          occluder.base = base
        }
        cached.occluders.maxTop = Math.max(cached.occluders.maxTop, height)
      }

      if (rebuild)
        cached.version = -1
    }
    // What labels are behind may have changed with the heights.
    this._occlusionMemo = undefined
  }

  /** Metres to a pixel of a source tile, at its middle. */
  _metresPerPixel(tile: { x: number, y: number, z: number }, size: number): number {
    const map = this._map
    const lat = map ? map.unproject([(tile.x + 0.5) * size, (tile.y + 0.5) * size], tile.z).lat : 0
    const world = map?.options?.crs?.scale ? map.options.crs.scale(tile.z) : 256 * 2 ** tile.z
    return (40075016.686 * Math.cos((lat * Math.PI) / 180)) / world
  }

  /**
   * The trees for the tile `entry` shows, planted in the woods of its source
   * tile. Planted per shown tile rather than per source tile: overzoomed, a
   * source tile is a square kilometre or more, and the trees in the quarter
   * of it on screen would be thinned for all the forest off it.
   */
  _treesFor(entry: DecodedTileEntry): { version: number, mesh: BuildingMesh } | undefined {
    const map = this._map
    const options = map ? sceneOf(map).trees?.options : undefined
    const tile = entry.tile
    if (!options || !tile)
      return undefined
    const key = treeKey(entry.coords)
    this._treeMeshes ??= new globalThis.Map()
    const cached = this._treeMeshes.get(key)
    if (cached && cached.version === this._meshVersion)
      return cached
    if (cached)
      this._buildingOverlay?.release(cached)

    const sub = this._subTile(entry.coords)
    const size = this.getTileSize().x
    const match = options.match ?? treeKind
    const features: TreeFeature[] = []
    // Source pixels to the shown tile's: x·f − sx·size.
    const { f, sx, sy } = sub
    for (const name of Object.keys(tile.layers)) {
      const layer = tile.layers[name]!
      const scale = (size / (layer.extent || 4096)) * f
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i)
        if (feature.type === 2)
          continue
        const kind = match(name, feature.properties as Record<string, unknown>)
        if (!kind || (kind === 'wood' && feature.type !== 3) || (kind === 'tree' && feature.type !== 1))
          continue
        features.push({ kind, geometry: feature.loadGeometry().map(ring => ring.map(pt => ({ x: pt.x * scale - sx * size, y: pt.y * scale - sy * size }))) })
      }
    }
    const mpp = this._metresPerPixel(sub, size)
    const shown = { ...entry.coords, size, mpp: mpp / f }
    // Drawn with the source tile's matrix, so back into its pixels.
    const planted = plantTrees(features, shown, options).map(t => ({ x: (t.x + sx * size) / f, y: (t.y + sy * size) / f, seed: t.seed }))
    const built = { version: this._meshVersion, mesh: buildTreeMesh(planted, { x: sub.x, y: sub.y, z: sub.z, size, mpp }, options) }
    this._treeMeshes.set(key, built)
    return built
  }

  /**
   * The occlusion test for this frame's labels, answering from memory while
   * the camera stays where it was: a label fading in or out asks again every
   * frame of its fade, and nothing it could be hidden by has moved.
   */
  _occlusionTest(occlusion: NonNullable<VectorTileMapLayer['_occlusion']>): (x: number, y: number, key: string) => boolean {
    const map = this._map
    const signature = `${occlusion.camera.x.toFixed(1)},${occlusion.camera.y.toFixed(1)},${occlusion.rise.toFixed(1)},${map.getZoom()},${occlusion.sources.length},${this._labelVersion},${this._meshVersion}`
    let memo = this._occlusionMemo
    if (!memo || memo.signature !== signature)
      memo = this._occlusionMemo = { signature, results: new globalThis.Map() }
    const results = memo.results
    return (x, y, key) => {
      let hidden = results.get(key)
      if (hidden === undefined) {
        hidden = occluded(occlusion.sources, map.containerPointToLayerPoint([x, y]), occlusion.camera, occlusion.rise)
        results.set(key, hidden)
      }
      return hidden
    }
  }

  /**
   * Where the camera stands: the ground under it in layer pixels, and how
   * high above that it is, `rise`.
   *
   * It looks down the view axis from `h` away, at the middle of the view —
   * layer point (W/2, H/2), which the camera transform turns about. Tilted,
   * the axis leans towards the viewer, so the camera stands back from that
   * point by `h·sin(pitch)`, towards the bottom of the screen, and
   * `h·cos(pitch)` up. A sight line from a point on the ground to here is the
   * line of whatever is drawn at that point on screen.
   */
  _cameraGround(): { x: number, y: number, rise: number } {
    const map = this._map
    const size = map.getSize()
    const { h } = map._cameraGeometry()
    const theta = ((map._pitch ?? 0) * Math.PI) / 180
    const toward = map._rotatePoint(new Point(0, 1), map._bearing ?? 0, new Point(0, 0))
    return {
      x: size.x / 2 + toward.x * h * Math.sin(theta),
      y: size.y / 2 + toward.y * h * Math.sin(theta),
      rise: h * Math.cos(theta),
    }
  }

  /** The `fill-extrusion` layers that are showing at `zoom`. */
  _extrusionLayers(zoom: number): VectorTileStyleLayer[] {
    return this._styleLayers.filter((l) => {
      if (l.type !== 'fill-extrusion' || l.layout?.visibility === 'none')
        return false
      if ((l.minzoom !== undefined && zoom < l.minzoom) || (l.maxzoom !== undefined && zoom > l.maxzoom))
        return false
      const opacity = resolvePaintExpression(l.paint?.['fill-extrusion-opacity'], zoom, undefined, undefined)
      return typeof opacity !== 'number' || opacity > 0
    })
  }

  /**
   * The prisms under a pointer, nearest the eye first.
   *
   * A prism stands up off its footprint, so on a tilted map the pointer is
   * on its wall or its roof long before it is over the ground it stands on —
   * and that ground is somewhere else's, often another prism's entirely.
   * Hit-testing footprints picked the county behind the tower being pointed
   * at. Instead the pointer's sight line is followed from the ground under it
   * up to the camera, through the same prisms the building pass drew (see
   * `OccluderIndex.pick`); the one it leaves last is the one on screen there.
   *
   * A prism cut by tile edges is in several tiles; it is reported once, by
   * id, at its nearest hit.
   */
  _pickExtrusions(
    point: Point,
    layers: VectorTileStyleLayer[],
    accept: (layer: VectorTileStyleLayer, feature: DecodedFeature, coords: { x: number, y: number, z: number }) => boolean,
  ): QueryRenderedFeature[] {
    const map = this._map
    const meshes = this._buildingMeshes
    if (!map || !meshes?.size || !layers.length)
      return []
    // At or above the horizon there is no ground under the pointer to sight
    // from. (A tower tall enough to stand against the sky is taller than the
    // camera is high, and is picked by pointing at it lower down.)
    if (map._pitch && point.y <= map.getSize().y / 2 - map._horizonDistance())
      return []

    const ground = map.containerPointToLayerPoint(point)
    const eye = this._cameraGround()
    const ppm = map.getPixelsPerMetre()
    const tileSize = this.getTileSize().x
    const origin = map.getPixelOrigin()
    const mapZoom = map.getZoom()
    const byId = new globalThis.Map<string, VectorTileStyleLayer>(layers.map(l => [l.id, l]))
    const nearest = new globalThis.Map<string, { t: number, hit: QueryRenderedFeature }>()

    for (const [key, cached] of meshes) {
      if (cached.version !== this._meshVersion || !cached.tile)
        continue
      if (this._extrusionDrawn && !this._extrusionDrawn.has(key))
        continue
      const { x, y, z } = cached.coords
      // Layer pixels to this tile's own, as the frame placed it.
      const k = map.getZoomScale(mapZoom, z)
      const ox = x * tileSize * k - origin.x
      const oy = y * tileSize * k - origin.y
      const hits = cached.occluders.pick((ground.x - ox) / k, (ground.y - oy) / k, (eye.x - ox) / k, (eye.y - oy) / k, eye.rise / k, ppm / k)
      for (const { index, t } of hits) {
        const prism = cached.occluders.buildings[index]!
        const styleLayer = prism.layer === undefined ? undefined : byId.get(prism.layer)
        if (!styleLayer || prism.feature === undefined)
          continue
        const feature = cached.tile.layers[styleLayer.sourceLayer]?.feature(prism.feature)
        if (!feature || !accept(styleLayer, feature, cached.coords))
          continue
        const id = prism.id !== undefined ? `${styleLayer.id}|${typeof prism.id}:${prism.id}` : `${styleLayer.id}|${key}|${prism.feature}`
        const known = nearest.get(id)
        if (!known || t > known.t)
          nearest.set(id, { t, hit: { feature, layer: styleLayer, tile: cached.coords } })
      }
    }
    return [...nearest.values()].sort((a, b) => b.t - a.t).map(n => n.hit)
  }

  /**
   * Draw this frame's 3D buildings. Returns true while tiles' meshes are
   * still being built, so the overlay comes back for them next frame.
   */
  _drawBuildings(): boolean {
    const map = this._map
    this._occlusion = null
    if (!map || !this._buildingsActive())
      return false
    const overlay = this._buildingOverlay!

    const size = map.getSize()
    const pos = map._getMapPanePos()
    overlay.resize(size.x, size.y, this._symbolOverlay?._ratio ?? 1, [pos.x, pos.y])

    const mapZoom = map.getZoom()
    const all = this._styleLayers.filter(l => l.type === 'fill-extrusion' && l.layout?.visibility !== 'none')
    const active = all.filter(l =>
      !(l.minzoom !== undefined && mapZoom < l.minzoom)
      && !(l.maxzoom !== undefined && mapZoom > l.maxzoom),
    )
    // Landmarks and trees, where this layer is the one drawing them.
    const scene = isSceneHost(map, this) ? sceneOf(map) : undefined
    const treeOpacity = scene?.trees ? scene.trees.visibility(mapZoom, map._pitch ?? 0) : 0
    if (!active.length && !scene?.landmarks.size && !treeOpacity) {
      overlay.clear()
      // Evict only GPU buffers whose backing tiles have actually been unloaded,
      // keeping live tiles' meshes warm so zooming briefly below minzoom and
      // back in never stutters re-meshing the city.
      if (this._buildingMeshes?.size || this._treeMeshes?.size) {
        const held = new Set<string>(this._prewarmKeys)
        const heldTrees = new Set<string>()
        for (const entry of this._decodedTiles.values()) {
          held.add(this._sourceKey(entry.coords))
          heldTrees.add(treeKey(entry.coords))
        }
        if (this._buildingMeshes?.size) {
          for (const [key, cached] of this._buildingMeshes) {
            if (held.has(key))
              continue
            for (const item of cached.meshes)
              overlay.release(item)
            this._buildingMeshes.delete(key)
          }
        }
        if (this._treeMeshes?.size) {
          for (const [key, cached] of this._treeMeshes) {
            if (heldTrees.has(key))
              continue
            overlay.release(cached)
            this._treeMeshes.delete(key)
          }
        }
      }
      this._extrusionDrawn?.clear()
      return false
    }

    const { h } = map._cameraGeometry()
    const opacity = new globalThis.Map<string, number>()
    // Each layer's own fade into the distance, vertical gradient, and smooth
    // zoom-coupled extrusion rise out of its 2D footprint.
    const look = new globalThis.Map<string, { fog: [number, number], gradient: boolean, rise: number }>()
    let reach = 0
    for (const l of active) {
      const value = resolvePaintExpression(l.paint?.['fill-extrusion-opacity'], mapZoom, undefined, undefined)
      opacity.set(l.id, typeof value === 'number' ? Math.max(0, Math.min(1, value)) : 1)
      const [start, end] = fadeRange(l.paint?.['fill-extrusion-fade-range'])
      reach = Math.max(reach, end > start ? end : Infinity)
      const riseT = l.minzoom !== undefined
        ? Math.max(0, Math.min(1, (mapZoom - l.minzoom) / 1.1))
        : 1
      const rise = 0.06 + 0.94 * (riseT * riseT * (3 - 2 * riseT))
      look.set(l.id, {
        fog: [h * start, h * end],
        gradient: resolvePaintExpression(l.paint?.['fill-extrusion-vertical-gradient'], mapZoom, undefined, undefined) !== false,
        rise,
      })
    }

    const camera = { width: size.x, height: size.y, bearing: map._bearing ?? 0, pitch: map._pitch ?? 0, h, pos: [pos.x, pos.y] as [number, number] }
    const tileSize = this.getTileSize().x
    const origin = map.getPixelOrigin()
    // Pixels per metre, once for the frame, where the view is centred.
    // Mercator stretches the ground by 1/cos(latitude) and a building's height
    // with it — but taken tile by tile, as it was, a prism crossing a tile
    // edge had its two halves drawn to different heights, with a step along
    // the seam, and nothing outside this pass could say how high a roof was
    // drawn. One scale is what `Map.latLngToContainerPoint(latlng, altitude)`
    // uses too, so a marker given a prism's height stands on its roof.
    const heightScale = map.getPixelsPerMetre()
    const treeHeightScale = heightScale * (0.25 + 0.75 * treeOpacity)

    // Meshes are the one expensive step, and a zoom can land a dozen tiles at
    // once; spread them over frames, with stand-in tiles covering meanwhile.
    const started = now()
    let pending = false
    const draws: BuildingDraw[] = []
    const fogEnd = h * 10
    // Trees stop short of the haze: past a few camera heights each is a
    // pixel or two, and a tile of them is thousands of triangles.
    const treeEnd = h * 4
    // Past this a tile has nothing to show. A layer that never fades reaches
    // as far as there are tiles.
    const cutoff = active.length ? Math.max(h * reach, treeOpacity > 0 ? treeEnd : 0) : fogEnd
    const occlusionSources: OcclusionSource[] = []
    const meshes = this._buildingMeshes ??= new globalThis.Map()
    const drawn = new Set<string>()
    // Finest source tiles first so coarser fallback tiles know which of their
    // 4 quadrants are already drawn and clip them cleanly (zero z-fighting).
    const ready = (e: DecodedTileEntry): boolean => meshes.get(this._sourceKey(e.coords))?.version === this._meshVersion
    const entries = this._labelEntries(ready).sort((a, b) => this._subTile(b.coords).z - this._subTile(a.coords).z)
    const drawnCoords = new Set<string>()
    const isCovered = (x: number, y: number, z: number, depth: number): boolean => {
      if (drawnCoords.has(`${z}/${x}/${y}`))
        return true
      if (depth <= 0)
        return false
      return isCovered(x * 2, y * 2, z + 1, depth - 1)
        && isCovered(x * 2 + 1, y * 2, z + 1, depth - 1)
        && isCovered(x * 2, y * 2 + 1, z + 1, depth - 1)
        && isCovered(x * 2 + 1, y * 2 + 1, z + 1, depth - 1)
    }
    // The shown tiles of each source tile, for their trees.
    const shown = new globalThis.Map<string, DecodedTileEntry[]>()
    for (const entry of entries) {
      const key = this._sourceKey(entry.coords)
      let list = shown.get(key)
      if (!list) {
        list = []
        shown.set(key, list)
      }
      list.push(entry)
    }
    for (const entry of entries) {
      // Once per source tile, however many grid tiles show part of it.
      const key = this._sourceKey(entry.coords)
      if (drawn.has(key))
        continue
      drawn.add(key)

      const { x, y, z } = this._subTile(entry.coords)
      // Check if finer already-drawn source tiles cover part or all of this tile.
      const q00 = isCovered(x * 2, y * 2, z + 1, 1) ? 1 : 0
      const q10 = isCovered(x * 2 + 1, y * 2, z + 1, 1) ? 1 : 0
      const q01 = isCovered(x * 2, y * 2 + 1, z + 1, 1) ? 1 : 0
      const q11 = isCovered(x * 2 + 1, y * 2 + 1, z + 1, 1) ? 1 : 0
      if (q00 && q10 && q01 && q11)
        continue
      const skipQuads: [number, number, number, number] | undefined = (q00 || q10 || q01 || q11)
        ? [q00, q10, q01, q11]
        : undefined

      const k = map.getZoomScale(mapZoom, z)
      const matrix = buildingMatrix(camera, k, [x * tileSize * k - origin.x, y * tileSize * k - origin.y])

      // A tile wholly past the haze has nothing to show: skip it before its
      // buildings are ever built. Its nearest ground corner decides — the
      // clip-space w is the distance from the camera.
      let nearest = Infinity
      for (const [cx, cy] of [[0, 0], [tileSize, 0], [0, tileSize], [tileSize, tileSize]])
        nearest = Math.min(nearest, matrix[3]! * cx! + matrix[7]! * cy! + matrix[15]!)
      if (nearest > cutoff)
        continue

      const wantsTrees = treeOpacity > 0 && nearest < treeEnd
      const treesReady = !wantsTrees || shown.get(key)!.every(e => this._treeMeshes?.get(treeKey(e.coords))?.version === this._meshVersion)
      // Out of time this frame. What the tile last showed stays up until its
      // turn comes, where it used to be left out — and a map re-meshing after
      // a change of style or data blinked out tile by tile while it did.
      const meshBudget = draws.length === 0 ? 12 : 8
      const late = (!ready(entry) || !treesReady) && now() - started > meshBudget
      if (late)
        pending = true
      const tileMeshes = late ? (meshes.get(key)?.meshes ?? []) : this._buildingsFor(entry, all)
      const treeMeshes = late ? [] : wantsTrees ? shown.get(key)!.map(e => this._treesFor(e)).filter(t => !!t?.mesh.count) as Array<{ version: number, mesh: BuildingMesh }> : []
      if (!tileMeshes.length && !treeMeshes.length)
        continue

      const cached = meshes.get(key)
      let tileFade = 1
      if (cached && cached.appearAt > 0) {
        const raw = Math.min(1, (started - cached.appearAt) / 130)
        if (raw < 1) {
          tileFade = raw * (2 - raw)
          pending = true
        }
        else {
          cached.appearAt = 0
        }
      }
      let solid = false
      let drewBuildings = false
      let maxRise = 0
      for (const item of tileMeshes) {
        const layerOpacity = opacity.get(item.layer)
        if (layerOpacity === undefined || layerOpacity <= 0 || !item.mesh.count)
          continue
        const layerLook = look.get(item.layer)!
        // When buildings are still rising smoothly from their 2D footprints,
        // skip the redundant X-ray opacity dissolve so the skyline stays solid.
        const effectiveFade = layerLook.rise < 0.35 ? 1 : tileFade
        const effectiveOpacity = layerOpacity * effectiveFade
        const effectiveRise = layerLook.rise
        draws.push({
          key: item,
          mesh: item.mesh,
          matrix,
          heightScale: heightScale * effectiveRise,
          opacity: effectiveOpacity,
          fog: layerLook.fog,
          gradient: layerLook.gradient,
          ...(skipQuads ? { tileHalf: tileSize / 2, skipQuads } : {}),
        })
        drewBuildings = true
        if (effectiveRise > maxRise)
          maxRise = effectiveRise
        if (effectiveOpacity >= 0.5)
          solid = true
      }
      if (drewBuildings)
        drawnCoords.add(`${z}/${x}/${y}`)
      for (const trees of treeMeshes)
        draws.push({ key: trees, mesh: trees.mesh, matrix, heightScale: treeHeightScale, opacity: treeOpacity })
      // Buildings only hide what is behind them once they are mostly there;
      // while they fade in with the zoom, labels stay.
      if (solid && cached)
        occlusionSources.push({ index: cached.occluders, scale: k, origin: [x * tileSize * k - origin.x, y * tileSize * k - origin.y], pxPerMetre: heightScale * (maxRise || 1) })
    }

    if (scene?.landmarks.size) {
      const standing = landmarkDraws(map, scene.landmarks, camera, fogEnd)
      draws.push(...standing.draws)
      occlusionSources.push(...standing.occlusion)
    }

    // Lit from the north-west, as maps traditionally are; distant buildings
    // fade out into the haze over a few camera heights.
    overlay.render(draws, { light: [-Math.SQRT1_2, -Math.SQRT1_2], fog: [h * 3, fogEnd] })

    // What a pointer can be on is what this frame drew.
    this._extrusionDrawn = drawn

    // Where the camera stands, for the labels' lines of sight.
    if (occlusionSources.length) {
      const eye = this._cameraGround()
      this._occlusion = { sources: occlusionSources, camera: { x: eye.x, y: eye.y }, rise: eye.rise }
    }

    // Meshes whose source tile no tile holds any more go, with their buffers.
    const held = new Set<string>(this._prewarmKeys)
    for (const entry of this._decodedTiles.values())
      held.add(this._sourceKey(entry.coords))
    for (const [key, cached] of meshes) {
      if (held.has(key))
        continue
      for (const item of cached.meshes)
        overlay.release(item)
      meshes.delete(key)
    }
    if (this._treeMeshes?.size) {
      const heldTrees = new Set<string>()
      for (const e of this._decodedTiles.values())
        heldTrees.add(treeKey(e.coords))
      for (const [key, cached] of this._treeMeshes) {
        if (heldTrees.has(key))
          continue
        overlay.release(cached)
        this._treeMeshes.delete(key)
      }
    }
    return pending
  }

  _labelsFor(entry: DecodedTileEntry, symbolLayers: VectorTileStyleLayer[]): LabelCandidate[] {
    if (entry.labels && entry.labels.version === this._labelVersion)
      return entry.labels.list

    const list: LabelCandidate[] = []
    const tile = entry.tile
    if (!tile) {
      return list
    }

    const coords = entry.coords
    const size = this.getTileSize().x
    const sub = this._subTile(coords)
    const sourceId = this._sourceId ?? ''
    const lookup = this._featureStateLookup
    const glyphAtlas = this.getGlyphAtlas()
    const provider = this._glyphProvider()
    const crs = this._map?.options?.crs
    const worldSize = crs?.scale ? crs.scale(coords.z) : 256 * 2 ** coords.z
    let order = 0

    symbolLayers.forEach((styleLayer, index) => {
      const mvtLayer = tile.layers[styleLayer.sourceLayer]
      if (!mvtLayer)
        return

      // Extent coordinates cover `f` tiles' worth of pixels once overzoomed,
      // and this tile shows one of them.
      const scale = (size * sub.f) / (mvtLayer.extent || 4096)
      const offsetX = -sub.sx * size
      const offsetY = -sub.sy * size

      const context = {
        // Later style layers are placed first, as in the style spec: the
        // layer drawn on top wins the space.
        rank: symbolLayers.length - 1 - index,
        next: () => order++,
        toTile: (ex: number, ey: number) => ({ x: ex * scale + offsetX, y: ey * scale + offsetY }),
        // Quantised world position, so the same label from tiles of different
        // zoom levels lands on the same key.
        spot: (x: number, y: number, bits: number) => {
          const cells = 2 ** bits
          const u = Math.round(((coords.x * size + x) / worldSize) * cells)
          const w = Math.round(((coords.y * size + y) / worldSize) * cells)
          return `${u},${w}`
        },
      }

      for (let i = 0; i < mvtLayer.length; i++) {
        const feature = mvtLayer.feature(i)
        if (!filterPasses(styleLayer, feature, coords.z, coords))
          continue

        let featureState: Record<string, unknown> | undefined
        if (lookup && feature.id !== undefined)
          featureState = lookup(sourceId, styleLayer.sourceLayer, feature.id as number | string)

        buildSymbolCandidates(
          list,
          feature.loadGeometry(),
          styleLayer,
          feature,
          coords.z,
          featureState,
          glyphAtlas,
          this.getIconAtlas(),
          context,
          provider,
        )
      }
    })

    entry.labels = { version: this._labelVersion, list }
    return list
  }

  /**
   * Place and draw every label on screen for this frame, in one pass over
   * every tile currently held.
   *
   * One pass means one collision index covering the whole viewport, so a label
   * competes with its neighbours regardless of which tile either came from.
   * Returns true while labels are still fading, so the overlay keeps drawing
   * after the camera stops.
   */
  // The collision index argument is kept for callers of the old signature;
  // placement now owns its own, one per frame.
  // eslint-disable-next-line unused-imports/no-unused-vars
  _drawSymbols(ctx: CanvasRenderingContext2D, collision?: CollisionIndex): boolean {
    const map = this._map
    if (!map)
      return false

    const mapZoom = map.getZoom?.() ?? 0
    let symbolCache = this._symbolLayersCache
    if (!symbolCache || symbolCache.src !== this._styleLayers) {
      symbolCache = {
        src: this._styleLayers,
        list: this._styleLayers.filter(styleLayer =>
          styleLayer.type === 'symbol'
          && styleLayer.layout?.visibility !== 'none',
        ),
      }
      this._symbolLayersCache = symbolCache
    }
    const symbolLayers = symbolCache.list
    if (!symbolLayers.length)
      return false

    // A layer's zoom range is checked against the live zoom, so it fades in
    // and out at the right moment of a zoom rather than at the next tile.
    let active = this._activeSymbolIds
    if (!active)
      active = this._activeSymbolIds = new Set()
    else
      active.clear()
    for (const l of symbolLayers) {
      if ((l.minzoom === undefined || mapZoom >= l.minzoom) && (l.maxzoom === undefined || mapZoom <= l.maxzoom))
        active.add(l.id)
    }

    // Resolving a freshly loaded tile's labels is the one expensive step
    // left, and a zoom across a level boundary can land a dozen tiles at
    // once. Spread them over frames rather than stall one; tiles not yet
    // resolved keep their stand-ins (see `_labelEntries`).
    const started = now()
    let pending = false

    const groups: LabelGroup[] = []
    for (const entry of this._labelEntries()) {
      const fresh = entry.labels?.version === this._labelVersion
      if (!fresh && now() - started > 8) {
        pending = true
        continue
      }
      const labels = this._labelsFor(entry, symbolLayers)
      if (!labels.length)
        continue
      const project = this._tileProjector(entry.coords)
      if (!project)
        continue
      groups.push({
        labels: active.size === symbolLayers.length ? labels : labels.filter(l => active.has(l.layer)),
        project,
      })
    }

    const size = map.getSize?.()
    const ratio = this._symbolOverlay?._ratio ?? 1
    this._labelPlacer ??= new LabelPlacer()
    const occlusion = this._occlusion
    const zoomStep = this._lastSymbolZoom !== undefined ? Math.abs(mapZoom - this._lastSymbolZoom) : 0
    this._lastSymbolZoom = mapZoom
    const identityRadius = Math.max(6, Math.min(40, 6 + zoomStep * 180))
    const fading = this._labelPlacer.drawFrame(ctx, groups, {
      width: size?.x ?? 0,
      height: size?.y ?? 0,
      ratio,
      now: now(),
      snap: true,
      occluded: occlusion ? this._occlusionTest(occlusion) : undefined,
      identityRadius,
    })
    return fading || pending
  }

  _drawLocalTile(
    source: { getTile: (z: number, x: number, y: number) => any | null },
    canvas: HTMLCanvasElement,
    entry: DecodedTileEntry,
    coords: Point & { z: number },
    done: (err: any, tile: HTMLElement) => void,
  ): void {
    // Asked in the source's own tile numbers, as a remote tile's URL is: the
    // grid runs a level behind them for 512px tiles, and past the source's
    // top zoom the grid tile is a quarter of a source tile, which `_drawTile`
    // cuts out. Asked in grid numbers, a 512px geojson source answered for
    // the wrong square of the world and its features drew nowhere.
    const sub = this._subTile(coords)
    let tile: DecodedTile | null
    try {
      tile = source.getTile(this._getZoomForUrl(sub.z), sub.x, sub.y) as DecodedTile | null
    }
    catch (err) {
      done(err, canvas)
      return
    }

    // An empty tile is normal for sparse data, not a failure: leave the canvas
    // blank and report success so the tile is not retried.
    if (!tile) {
      done(null, canvas)
      return
    }

    entry.tile = tile
    entry.index = null

    try {
      this._drawTile(canvas, tile, coords)
    }
    catch (err) {
      done(err, canvas)
      return
    }

    // New features on screen: labels and buildings are drawn from the tiles
    // by the overlay, which otherwise waits for the camera to move.
    this._refreshSymbols()
    done(null, canvas)
  }

  /**
   * The glyph server this layer should draw unavailable fonts from.
   *
   * Built on demand and only where a style actually published `glyphs`: the
   * common case is a style whose fonts the viewer has, where none of this
   * costs anything.
   */
  _glyphProvider(): GlyphProvider | undefined {
    const map = this._map as any
    const source = map?.getGlyphSource?.()
    if (!source)
      return undefined

    const existing = this._glyphs
    if (existing !== undefined && existing.source === source)
      return existing.provider

    const { GlyphProvider } = require('../../symbols/GlyphProvider')
    const provider: GlyphProvider = new GlyphProvider({
      source,
      isFontAvailable: (stack: string | string[] | undefined) => map.isFontAvailable?.(stack) ?? true,
      // A range arriving is the moment the labels waiting on it can be drawn,
      // and nothing else will prompt a redraw.
      // Glyphs are for labels; no building is made of them.
      onLoad: () => this._invalidateLabelsOnly(),
    })
    this._glyphs = { source, provider }
    return provider
  }

  /**
   * Drop requests for tiles the map has already moved past.
   *
   * GridLayer calls this whenever the view changes zoom. Without it, a quick
   * sequence of zooms leaves every intermediate level still downloading,
   * competing for the handful of connections the browser allows with the
   * tiles actually wanted now — the map fills in slowest exactly when someone
   * is moving around it fastest.
   *
   * Only requests nothing is waiting on are cancelled; a tile that is still
   * current keeps its claim.
   */
  _abortLoading(): void {
    const wanted = new Set<string>(this._prewarmKeys)
    const staleKeys: string[] = []
    for (const key of Object.keys(this._tiles ?? {})) {
      const tile = this._tiles![key]
      if (!tile)
        continue
      if (tile.current && tile.coords) {
        wanted.add(this._sourceKey(tile.coords))
      }
      else if (!tile.loaded) {
        staleKeys.push(key)
      }
    }

    // Remove abandoned unloaded tile canvases right away so they release their
    // `_sourcePending` refcounts, abort unused fetches, and never linger as
    // invisible placeholders in `_tiles`.
    for (const key of staleKeys) {
      const tile = this._tiles?.[key]
      if (!tile)
        continue
      if (tile.el) {
        const coords = tile.coords
        const el = tile.el
        this._removeTile(key)
        this.fire('tileabort', { tile: el, coords })
      }
      else {
        delete this._tiles![key]
      }
    }

    for (const [key, pending] of [...this._sourcePending.entries()]) {
      if (wanted.has(key))
        continue
      pending.abort.abort()
      this._sourcePending.delete(key)
    }
  }

  /** Key an ancestor by the tile actually published, not the grid tile. */
  _sourceKey(coords: { x: number, y: number, z: number }): string {
    const sub = this._subTile(coords)
    return `${sub.z}/${sub.x}/${sub.y}`
  }

  /**
   * The decoded ancestor for a tile, decoding it at most once.
   *
   * Three ways this can go: already decoded, currently being fetched by a
   * sibling, or nobody has asked yet. Only the last does any work.
   */
  async _acquireSource(
    key: string,
    url: string,
    entry: DecodedTileEntry,
  ): Promise<{ tile: DecodedTile, index?: RTree<RTreeItem> }> {
    const cached = this._sourceCache.get(key)
    if (cached) {
      cached.refs += 1
      entry.sourceKey = key
      return { tile: cached.tile, index: cached.index }
    }

    const pending = this._sourcePending.get(key)
    if (pending) {
      pending.refs += 1
      entry.sourceKey = key
      entry.sourcePending = true
      return pending.promise
    }

    // The shared request gets its own controller: one tile being removed must
    // not cancel a fetch its siblings are still waiting on. It is aborted only
    // when the last of them has gone.
    const abort = new AbortController()
    const record = {
      refs: 1,
      abort,
      promise: (async () => {
        const bytes = await this._fetchTileBytes(url, { abort } as DecodedTileEntry)
        if (abort.signal.aborted)
          throw new DOMException('aborted', 'AbortError')
        const decoded = await this._decode(bytes)
        if (abort.signal.aborted)
          throw new DOMException('aborted', 'AbortError')
        const built: { tile: DecodedTile, index?: RTree<RTreeItem> } = { tile: decoded }
        // Every tile that queued up behind this request still holds a claim,
        // so the count carries over rather than restarting at one.
        const waiting = this._sourcePending.get(key)?.refs ?? 1
        this._sourcePending.delete(key)
        this._sourceCache.set(key, { ...built, refs: waiting })
        return built
      })(),
    }

    this._sourcePending.set(key, record)
    entry.sourceKey = key
    entry.sourcePending = true

    // A failure must not strand the key: the next tile should be free to try.
    record.promise.catch(() => this._sourcePending.delete(key))
    return record.promise
  }

  /**
   * Turn tile bytes into a decoded tile, on a worker where there is one.
   *
   * A pan at speed asks for a dozen tiles at once; decoding them inline means
   * a dozen pauses on the thread that is also drawing the map. What comes back
   * from the worker is flat typed arrays whose buffers are handed over rather
   * than copied, so the win isn't undone at the boundary.
   *
   * If the worker path fails for any reason — a browser that won't build the
   * inline script, a serialisation problem — the layer drops to main-thread
   * decoding permanently and says so once. The map keeps working; it just
   * works the way it did before there was a pool.
   */
  async _decode(bytes: Uint8Array): Promise<DecodedTile> {
    const pool = this._workerPool()
    if (pool) {
      try {
        return new FlatTile(await pool.run({ type: 'mvt-decode', payload: bytes }))
      }
      catch (err: any) {
        // Pool shutdown during layer teardown / style swap is expected; abort
        // instead of falling back to main-thread decoding for a discarded tile.
        if (err?.message === 'pool shut down' || err?.name === 'AbortError')
          throw new DOMException('aborted', 'AbortError')
        this._workersUsable = false
        console.warn('[ts-maps] worker decode failed; falling back to the main thread.', err)
      }
    }
    return new VectorTile(new Pbf(bytes))
  }

  /** The shared pool, unless this layer or this browser has opted out. */
  _workerPool(): WorkerPool | null {
    if (this._workersUsable === false)
      return null
    const setting = this.options?.workers
    if (setting === false)
      return null
    if (!this._holdsDecodePool || !decodePool) {
      const pool = acquireDecodePool(typeof setting === 'number' ? setting : undefined)
      this._holdsDecodePool = true
      return pool.size() > 0 ? pool : null
    }
    return decodePool.size() > 0 ? decodePool : null
  }

  /** Give back a tile's claim on its ancestor, freeing it when nothing holds it. */
  _releaseSource(entry: DecodedTileEntry): void {
    const key = entry.sourceKey
    if (!key)
      return
    entry.sourceKey = undefined

    const cached = this._sourceCache.get(key)
    if (cached) {
      cached.refs -= 1
      if (cached.refs <= 0)
        this._sourceCache.delete(key)
      return
    }

    const pending = this._sourcePending.get(key)
    if (pending) {
      pending.refs -= 1
      // Nobody is waiting any more, so the request is genuinely unwanted.
      if (pending.refs <= 0) {
        pending.abort.abort()
        this._sourcePending.delete(key)
      }
    }
  }

  async _fetchAndDraw(
    url: string,
    canvas: HTMLCanvasElement,
    entry: DecodedTileEntry,
    coords: Point & { z: number },
    done: (err: any, tile: HTMLElement) => void,
  ): Promise<void> {
    let source: { tile: DecodedTile, index?: RTree<RTreeItem> }
    try {
      source = await this._acquireSource(this._sourceKey(coords), url, entry)
    }
    catch (err: any) {
      done(err, canvas)
      return
    }

    // Aborted while the ancestor was in flight: hand the claim straight back.
    if (entry.abort.signal.aborted) {
      this._releaseSource(entry)
      done(new DOMException('aborted', 'AbortError'), canvas)
      return
    }

    entry.tile = source.tile
    entry.index = source.index ?? null

    try {
      this._drawTile(canvas, source.tile, coords)
    }
    catch (err) {
      done(err, canvas)
      return
    }

    // New features on screen, so the labels covering them are stale.
    this._refreshSymbols()
    done(null, canvas)
  }

  async _fetchTileBytes(url: string, entry: DecodedTileEntry): Promise<Uint8Array> {
    // A downloaded map has it: no network, and no connection needed.
    const maps = await activeOfflineMaps()
    if (maps) {
      const hit = await maps.lookup(url).catch(() => undefined)
      if (hit)
        return hit.data
      if (maps.enabled && maps.onlyOffline)
        throw new Error(`Only using offline maps, and ${url} is not downloaded`)
    }

    // The map's `transformRequest` hook: headers, credentials or another URL
    // for the network, while caches stay keyed on `url`.
    const request = transformRequestFor(this._map?._transformRequest, url, 'Tile')

    // Cache-backed path. Serves from IndexedDB (or memory fallback), falls
    // back to cached bytes when the network is down.
    if (this._offlineCache) {
      const res = await cachedFetch(url, {
        cache: this._offlineCache,
        signal: entry.abort.signal,
        request: request && { url: request.url, init: requestInitFor(request) },
      })
      return res.data
    }

    // Read straight from the archive: one range request. A tile the archive
    // does not have is an empty tile, as a server's 204 is — blank, no error.
    // The archive's range requests go through the hook too, as it is at the
    // time of each one.
    if (isPMTilesUrl(url))
      return (await readPMTilesTile(url, { signal: entry.abort.signal, fetch: this._map?._archiveFetch?.() })) ?? new Uint8Array(0)

    const fetchInit: RequestInit = { signal: entry.abort.signal }
    if (this.options!.crossOrigin === true)
      fetchInit.credentials = 'same-origin'
    else if (typeof this.options!.crossOrigin === 'string')
      fetchInit.credentials = 'include'

    const response = await fetchTile(request?.url ?? url, requestInitFor(request, fetchInit), entry.abort.signal)
    if (!response.ok)
      throw new Error(`HTTP ${response.status} fetching ${url}`)
    return new Uint8Array(await response.arrayBuffer())
  }

  _drawTile(canvas: HTMLCanvasElement, tile: DecodedTile, coords: Point & { z: number }): void {
    const size = this.getTileSize().x
    // Which published tile backs this one. Beyond the source's top zoom the
    // ancestor's features are drawn magnified into this tile's own canvas, so
    // the result is native resolution rather than a scaled bitmap — and the
    // style is evaluated at the tile's own grid zoom (`coords.z`), never at the
    // transient live `map.getZoom()`, so pre-warmed and mid-zoom tiles bake
    // consistent street widths and minzoom layers with zero seam mismatches.
    const sub = this._subTile(coords)
    const tileZoom = coords.z
    const sourceId = this._sourceId ?? ''
    const lookup = this._featureStateLookup

    // Pick the rasterization backend. WebGL is opt-in and silently falls
    // back to Canvas2D on unsupported environments.
    const wantsWebGL = this.options!.renderer === 'webgl'
    const entry = this._decodedTiles.get(canvas)
    let glRenderer: WebGLTileRenderer | null = entry?.gl ?? null
    if (glRenderer?.ctx.isLost()) {
      glRenderer.destroy()
      glRenderer = null
      if (entry)
        entry.gl = null
    }
    if (wantsWebGL && entry && !glRenderer) {
      try {
        glRenderer = new WebGLTileRenderer(canvas)
        entry.gl = glRenderer
        // Configure an ortho projection from tile-local (0..size) to clip.
        const proj = ortho(sub.sx * size, (sub.sx + 1) * size, (sub.sy + 1) * size, sub.sy * size, -1, 1)
        glRenderer.setProjectionMatrix(proj)
      }
      catch (err) {
        glRenderer = null
        if (err instanceof WebGLUnsupportedError) {
          if (!this._webglFallbackWarned) {
            this._webglFallbackWarned = true
            console.warn('[ts-maps] WebGL2 unavailable; VectorTileMapLayer falling back to Canvas2D.')
          }
        }
        else {
          // Unexpected error: still fall back rather than crashing the tile.
          if (!this._webglFallbackWarned) {
            this._webglFallbackWarned = true
            console.warn('[ts-maps] WebGL initialization failed; falling back to Canvas2D.', err)
          }
        }
      }
    }

    const ctx = glRenderer ? null : canvas.getContext('2d')
    if (!glRenderer && !ctx)
      return
    if (glRenderer) {
      glRenderer.clear()
    }
    else if (ctx) {
      // Everything below draws in CSS pixels. One transform here buys the
      // extra resolution without a single call site having to know about it —
      // and, when overzoomed, slides the ancestor so this tile's quadrant of
      // it fills the canvas.
      const ratio = this._pixelRatio()
      ctx.setTransform(ratio, 0, 0, ratio, -sub.sx * size * ratio, -sub.sy * size * ratio)
    }

    const buildingsActive = this._buildingsActive()

    for (const styleLayer of this._styleLayers) {
      if (styleLayer.layout?.visibility === 'none')
        continue
      if (styleLayer.type === 'symbol')
        continue
      if (styleLayer.type === 'fill-extrusion' && buildingsActive)
        continue
      if (styleLayer.minzoom !== undefined && tileZoom < styleLayer.minzoom)
        continue
      if (styleLayer.maxzoom !== undefined && tileZoom > styleLayer.maxzoom)
        continue

      const mvtLayer = tile.layers[styleLayer.sourceLayer]
      if (!mvtLayer || mvtLayer.length === 0)
        continue

      // Per-zoom resolution of dasharray (interpolate expression → number[]).
      const paint = styleLayer.paint
      const dashResolved = paint && paint['line-dasharray']
        ? resolvePaintExpression(paint['line-dasharray'], tileZoom, undefined, undefined) as number[] | undefined
        : undefined

      // Compile line-gradient once and cache by expression object.
      const gradientCompiled = styleLayer.type === 'line' && paint && paint['line-gradient'] !== undefined
        ? compiledGradient(paint['line-gradient'])
        : null

      // Hoist flat-extrusion paint object once per layer instead of per feature.
      const extrusionFlat = styleLayer.type === 'fill-extrusion' && !glRenderer
        ? { 'fill-color': paint?.['fill-extrusion-color'], 'fill-opacity': paint?.['fill-extrusion-opacity'] } as VectorTilePaintProperties
        : undefined

      // Hoist feature-independent Canvas2D line & fill properties once per layer
      // so we batch constant-paint opaque lines and avoid re-parsing CSS colors
      // and re-evaluating zoom-only expressions on every single polygon feature.
      let lineBatching = false
      let lineHoisted = false
      let fillHoisted = false
      let hoistedFillOutline: string | undefined
      let hoistedLineColor: string | undefined
      let hoistedLineWidth: number | undefined
      let hoistedLineOpacity: number | undefined
      let hoistedLineCap: CanvasLineCap | undefined
      let hoistedLineJoin: CanvasLineJoin | undefined

      if (ctx) {
        ctx.save()
        if (styleLayer.type === 'line') {
          if (dashResolved && Array.isArray(dashResolved))
            ctx.setLineDash(dashResolved)
          const layout = styleLayer.layout
          if (
            !gradientCompiled
            && isFeatureIndependent(paint?.['line-color'])
            && isFeatureIndependent(paint?.['line-width'])
            && isFeatureIndependent(paint?.['line-opacity'])
            && isFeatureIndependent(layout?.['line-cap'])
            && isFeatureIndependent(layout?.['line-join'])
          ) {
            hoistedLineColor = (resolvePaintExpression(paint?.['line-color'], tileZoom, undefined, undefined) as string | undefined) ?? '#000'
            hoistedLineWidth = (resolvePaintExpression(paint?.['line-width'], tileZoom, undefined, undefined) as number | undefined) ?? 1
            hoistedLineOpacity = resolvePaintExpression(paint?.['line-opacity'], tileZoom, undefined, undefined) as number | undefined
            if (hoistedLineWidth <= 0 || (hoistedLineOpacity !== undefined && hoistedLineOpacity <= 0)) {
              ctx.restore()
              continue
            }
            hoistedLineCap = (resolveLayoutExpression(layout?.['line-cap'], tileZoom, undefined, undefined) as CanvasLineCap | undefined) ?? paint?.['line-cap']
            hoistedLineJoin = (resolveLayoutExpression(layout?.['line-join'], tileZoom, undefined, undefined) as CanvasLineJoin | undefined) ?? paint?.['line-join']
            ctx.strokeStyle = hoistedLineColor
            ctx.lineWidth = hoistedLineWidth
            ctx.globalAlpha = hoistedLineOpacity ?? 1
            if (hoistedLineCap)
              ctx.lineCap = hoistedLineCap
            if (hoistedLineJoin)
              ctx.lineJoin = hoistedLineJoin
            if (hoistedLineOpacity === undefined || hoistedLineOpacity === 1) {
              lineBatching = true
              ctx.beginPath()
            }
            else {
              lineHoisted = true
            }
          }
        }
        else if (styleLayer.type === 'fill' || styleLayer.type === 'fill-extrusion') {
          const fillPaint = styleLayer.type === 'fill-extrusion' ? extrusionFlat : paint
          if (
            isFeatureIndependent(fillPaint?.['fill-color'])
            && isFeatureIndependent(fillPaint?.['fill-opacity'])
            && isFeatureIndependent(fillPaint?.['fill-outline-color'])
          ) {
            const fillOpacity = resolvePaintExpression(fillPaint?.['fill-opacity'], tileZoom, undefined, undefined) as number | undefined
            if (fillOpacity !== undefined && fillOpacity <= 0) {
              ctx.restore()
              continue
            }
            const fillColor = (resolvePaintExpression(fillPaint?.['fill-color'], tileZoom, undefined, undefined) as string | undefined) ?? '#000'
            hoistedFillOutline = resolvePaintExpression(fillPaint?.['fill-outline-color'], tileZoom, undefined, undefined) as string | undefined
            ctx.fillStyle = fillColor
            ctx.globalAlpha = fillOpacity ?? 1
            if (hoistedFillOutline) {
              ctx.strokeStyle = hoistedFillOutline
              ctx.lineWidth = 0.85
              ctx.lineJoin = 'round'
            }
            fillHoisted = true
          }
        }
      }

      let batchedLineCount = 0
      for (let i = 0; i < mvtLayer.length; i++) {
        const feature = mvtLayer.feature(i)

        if (!filterPasses(styleLayer, feature, tileZoom, coords))
          continue

        const rings = feature.loadGeometry()
        // The ancestor's extent spans `f` tiles' worth of pixels; the
        // transform above then slides this tile's share into view.
        const scale = (size * sub.f) / feature.extent

        if (lineBatching && ctx) {
          for (const ring of rings) {
            if (ring.length === 0)
              continue
            ctx.moveTo(ring[0].x * scale, ring[0].y * scale)
            for (let k = 1; k < ring.length; k++)
              ctx.lineTo(ring[k].x * scale, ring[k].y * scale)
            batchedLineCount++
          }
          continue
        }

        if (lineHoisted && ctx) {
          if (rings.length === 0)
            continue
          ctx.beginPath()
          for (const ring of rings) {
            if (ring.length === 0)
              continue
            ctx.moveTo(ring[0].x * scale, ring[0].y * scale)
            for (let k = 1; k < ring.length; k++)
              ctx.lineTo(ring[k].x * scale, ring[k].y * scale)
          }
          ctx.stroke()
          continue
        }

        if (fillHoisted && ctx) {
          if (rings.length === 0)
            continue
          ctx.beginPath()
          for (const ring of rings) {
            if (ring.length === 0)
              continue
            ctx.moveTo(ring[0].x * scale, ring[0].y * scale)
            for (let k = 1; k < ring.length; k++)
              ctx.lineTo(ring[k].x * scale, ring[k].y * scale)
          }
          ctx.fill('evenodd')
          if (hoistedFillOutline)
            ctx.stroke()
          continue
        }

        // Resolve feature state for this feature id, if the host supplied a
        // lookup and the feature carries an id.
        let featureState: Record<string, unknown> | undefined
        if (lookup && feature.id !== undefined)
          featureState = lookup(sourceId, styleLayer.sourceLayer, feature.id as number | string)

        if (styleLayer.type === 'fill') {
          if (glRenderer)
            drawFillGL(glRenderer, rings, scale, paint, tileZoom, feature, featureState)
          else if (ctx)
            drawFill(ctx, rings, scale, paint, tileZoom, feature, featureState)
        }
        else if (styleLayer.type === 'fill-extrusion') {
          if (glRenderer)
            drawFillExtrusionGL(glRenderer, rings, scale, paint, tileZoom, feature, featureState)
          else if (ctx)
            drawFill(ctx, rings, scale, extrusionFlat, tileZoom, feature, featureState)
        }
        else if (styleLayer.type === 'line') {
          if (glRenderer)
            drawLineGL(glRenderer, rings, scale, paint, styleLayer.layout, tileZoom, feature, featureState)
          else if (ctx)
            drawLine(ctx, rings, scale, paint, styleLayer.layout, tileZoom, feature, featureState, gradientCompiled)
        }
        else if (styleLayer.type === 'circle') {
          if (glRenderer)
            drawCircleGL(glRenderer, rings, scale, paint, tileZoom, feature, featureState)
          else if (ctx)
            drawCircle(ctx, rings, scale, paint, tileZoom, feature, featureState)
        }
      }

      if (ctx) {
        if (lineBatching && batchedLineCount > 0)
          ctx.stroke()
        ctx.restore()
      }
    }

    // WebGL post-pass: terrain underlay, custom layers, sky overlay. The
    // map owns all of this state; the tile layer just gives each hook a
    // live GL context + projection matrix.
    if (glRenderer && this._map) {
      const proj = ortho(0, size, size, 0, -1, 1)
      const map = this._map as any
      // The tile's place on the globe: GridLayer indexes 512px tiles over a
      // grid one zoom shallower than `coords.z`, and the DEM is asked for by
      // where it is, not by the map's zoom.
      if (typeof map._drawTerrainForTile === 'function') {
        const tileZ = coords.z + Math.round(Math.log2(256 / this.getTileSize().x))
        map._drawTerrainForTile(glRenderer, { x: coords.x, y: coords.y, z: tileZ }, size, proj)
      }
      if (typeof map._invokeCustomLayerRender === 'function')
        map._invokeCustomLayerRender(glRenderer.ctx.gl, proj)
    }
  }
}

VectorTileMapLayer.setDefaultOptions({
  url: '',
  tileSize: 512,
  // 1 tile ring at 512px is already 512 CSS px of offscreen buffer on every side,
  // cutting offscreen Retina canvas GPU RAM and decode work roughly in half.
  keepBuffer: 1,
  subdomains: 'abc',
  minZoom: 0,
  maxZoom: 22,
  crossOrigin: false,
  layers: [],
  sources: undefined,
  localSource: undefined,
  zoomOffset: 0,
  workers: true,
})

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------

// Resolve a paint value that might be a literal or a style expression. Returns
// `undefined` if the expression fails to compile — callers fall back to a
// reasonable default. Feature state is threaded through the evaluation
// context so `['feature-state', …]` resolves against the lookup table.
function resolvePaintExpression(
  value: unknown,
  zoom: number,
  feature: DecodedFeature | undefined,
  featureState: Record<string, unknown> | undefined,
  coords?: { x: number, y: number, z: number },
): unknown {
  if (!isExpression(value))
    return value
  try {
    const compiled = compiledPaint(value as object)
    if (!compiled)
      return undefined
    // Fast path: zoom-only and constant expressions never touch `feature` or
    // `featureState`, so avoid materializing `FlatTileFeature.properties`.
    if (!compiled.dependsOnFeature && !compiled.dependsOnFeatureState)
      return compiled.evaluate({ zoom })
    const ctx: EvaluationContext = {
      zoom,
      feature: feature
        ? {
            type: feature.type as 1 | 2 | 3,
            id: feature.id as number | string | undefined,
            properties: feature.properties as Record<string, unknown>,
            // Lazy, and memoised for the life of this call: `within` and
            // `distance` need lng/lat, which means projecting the feature back
            // out of tile space — work no other operator asks for.
            geometry: coords ? memoGeometry(feature, coords) : undefined,
          }
        : undefined,
      featureState,
    }
    return compiled.evaluate(ctx)
  }
  catch {
    return undefined
  }
}

const gradientCache = new WeakMap<object, CompiledExpression | null>()

function compiledGradient(expression: unknown): CompiledExpression | null {
  if (!expression || typeof expression !== 'object')
    return null
  let compiled = gradientCache.get(expression)
  if (compiled === undefined) {
    try {
      compiled = compileExpression(expression as any, 'color')
    }
    catch {
      compiled = null
    }
    gradientCache.set(expression, compiled)
  }
  return compiled
}

function isFeatureIndependent(value: unknown): boolean {
  if (!isExpression(value))
    return true
  const compiled = compiledPaint(value as object)
  return !compiled || (!compiled.dependsOnFeature && !compiled.dependsOnFeatureState)
}

/**
 * A paint expression, compiled once. The same array is asked about for every
 * feature of every tile — three thousand counties each resolving a height, a
 * base and a colour — and compiling it afresh each time was most of the cost
 * of a repaint. Keyed by the array itself: a style that changes hands a new
 * one over. `null` remembers an expression that does not compile.
 */
const paintCache = new WeakMap<object, ReturnType<typeof compileExpression> | null>()

function compiledPaint(expression: object): ReturnType<typeof compileExpression> | null {
  let compiled = paintCache.get(expression)
  if (compiled === undefined) {
    try {
      compiled = compileExpression(expression as any, 'value')
    }
    catch {
      compiled = null
    }
    paintCache.set(expression, compiled)
  }
  return compiled
}

/** Whether a paint value reads `feature-state`, so a state change can alter it. */
function readsFeatureState(value: unknown): boolean {
  return isExpression(value) && !!(compiledPaint(value as object) as { dependsOnFeatureState?: boolean } | null)?.dependsOnFeatureState
}

/** A feature id as a key: the number 1 and the string "1" are different features. */
function prismKey(id: number | string): string {
  return `${typeof id}:${id}`
}

/** A layer's `fill-extrusion-fade-range`, or the default for one that names none. */
function fadeRange(value: unknown): [number, number] {
  if (Array.isArray(value) && value.length === 2 && value.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0))
    return [value[0] as number, value[1] as number]
  return [3, 10]
}

/** A ring as flat [x0, y0, x1, y1, …], which the occluder index walks. */
function flatRing(ring: Array<{ x: number, y: number }>): Float32Array {
  const flat = new Float32Array(ring.length * 2)
  for (let n = 0; n < ring.length; n++) {
    flat[n * 2] = ring[n]!.x
    flat[n * 2 + 1] = ring[n]!.y
  }
  return flat
}

/** A `geometry()` accessor that projects once, however many operators ask. */
function memoGeometry(
  feature: DecodedFeature,
  coords: { x: number, y: number, z: number },
): () => unknown {
  let cached: unknown
  let done = false
  return () => {
    if (!done) {
      done = true
      try {
        cached = feature.toGeoJSON(coords.x, coords.y, coords.z)
      }
      catch {
        cached = undefined
      }
    }
    return cached
  }
}

function drawFill(
  ctx: CanvasRenderingContext2D,
  rings: Point[][],
  scale: number,
  paint: VectorTilePaintProperties | undefined,
  zoom: number,
  feature: DecodedFeature,
  featureState?: Record<string, unknown>,
): void {
  if (rings.length === 0)
    return

  const fillOpacity = resolvePaintExpression(paint?.['fill-opacity'], zoom, feature, featureState) as number | undefined
  if (fillOpacity !== undefined && fillOpacity <= 0)
    return
  const fillColor = (resolvePaintExpression(paint?.['fill-color'], zoom, feature, featureState) as string | undefined) ?? '#000'
  const outline = resolvePaintExpression(paint?.['fill-outline-color'], zoom, feature, featureState) as string | undefined

  ctx.beginPath()
  for (const ring of rings) {
    if (ring.length === 0)
      continue
    ctx.moveTo(ring[0].x * scale, ring[0].y * scale)
    for (let i = 1; i < ring.length; i++)
      ctx.lineTo(ring[i].x * scale, ring[i].y * scale)
  }

  ctx.globalAlpha = fillOpacity ?? 1
  ctx.fillStyle = fillColor
  ctx.fill('evenodd')

  if (outline) {
    ctx.strokeStyle = outline
    ctx.lineWidth = 0.85
    ctx.lineJoin = 'round'
    ctx.stroke()
  }
}

// Sample a compiled gradient expression at five `line-progress` stops. These
// become the colour stops of a canvas linear gradient running from the first
// to last vertex of the projected polyline.
const LINE_GRADIENT_SAMPLES: readonly number[] = [0, 0.25, 0.5, 0.75, 1]

function buildLineGradient(
  ctx: CanvasRenderingContext2D,
  firstRing: Point[],
  scale: number,
  gradientCompiled: CompiledExpression,
  zoom: number,
  feature: DecodedFeature,
  featureState: Record<string, unknown> | undefined,
): CanvasGradient | string | null {
  if (firstRing.length < 2)
    return null
  const a = firstRing[0]!
  const b = firstRing[firstRing.length - 1]!
  const grad = ctx.createLinearGradient(a.x * scale, a.y * scale, b.x * scale, b.y * scale)
  const evalCtx: EvaluationContext = {
    zoom,
    feature: {
      type: feature.type as 1 | 2 | 3,
      id: feature.id as number | string | undefined,
      properties: feature.properties as Record<string, unknown>,
    },
    featureState,
    lineProgress: 0,
  }
  for (const t of LINE_GRADIENT_SAMPLES) {
    evalCtx.lineProgress = t
    try {
      const colour = gradientCompiled.evaluate(evalCtx)
      if (typeof colour === 'string')
        grad.addColorStop(t, colour)
    }
    catch {
      // Ignore failing samples; the gradient still has whatever stops were
      // successfully added.
    }
  }
  return grad
}

function drawLine(
  ctx: CanvasRenderingContext2D,
  rings: Point[][],
  scale: number,
  paint: VectorTilePaintProperties | undefined,
  layout: VectorTileLayoutProperties | undefined,
  zoom: number,
  feature: DecodedFeature,
  featureState?: Record<string, unknown>,
  gradientCompiled?: CompiledExpression | null,
): void {
  if (rings.length === 0)
    return

  const width = (resolvePaintExpression(paint?.['line-width'], zoom, feature, featureState) as number | undefined) ?? 1
  const opacity = resolvePaintExpression(paint?.['line-opacity'], zoom, feature, featureState) as number | undefined
  if (width <= 0 || (opacity !== undefined && opacity <= 0))
    return
  const color = (resolvePaintExpression(paint?.['line-color'], zoom, feature, featureState) as string | undefined) ?? '#000'
  const cap = (resolveLayoutExpression(layout?.['line-cap'], zoom, feature, featureState) as CanvasLineCap | undefined) ?? paint?.['line-cap']
  const join = (resolveLayoutExpression(layout?.['line-join'], zoom, feature, featureState) as CanvasLineJoin | undefined) ?? paint?.['line-join']

  if (gradientCompiled) {
    const strokeStyle = buildLineGradient(ctx, rings[0]!, scale, gradientCompiled, zoom, feature, featureState)
    ctx.strokeStyle = strokeStyle ?? color
  }
  else {
    ctx.strokeStyle = color
  }
  ctx.lineWidth = width
  ctx.globalAlpha = opacity ?? 1
  if (cap)
    ctx.lineCap = cap
  if (join)
    ctx.lineJoin = join

  ctx.beginPath()
  for (const ring of rings) {
    if (ring.length === 0)
      continue
    ctx.moveTo(ring[0].x * scale, ring[0].y * scale)
    for (let i = 1; i < ring.length; i++)
      ctx.lineTo(ring[i].x * scale, ring[i].y * scale)
  }
  ctx.stroke()
}

function drawCircle(
  ctx: CanvasRenderingContext2D,
  rings: Point[][],
  scale: number,
  paint: VectorTilePaintProperties | undefined,
  zoom: number,
  feature: DecodedFeature,
  featureState?: Record<string, unknown>,
): void {
  if (rings.length === 0)
    return

  const radius = (resolvePaintExpression(paint?.['circle-radius'], zoom, feature, featureState) as number | undefined) ?? 4
  const opacity = resolvePaintExpression(paint?.['circle-opacity'], zoom, feature, featureState) as number | undefined
  if (radius <= 0 || (opacity !== undefined && opacity <= 0))
    return
  const color = (resolvePaintExpression(paint?.['circle-color'], zoom, feature, featureState) as string | undefined) ?? '#000'
  const strokeColor = resolvePaintExpression(paint?.['circle-stroke-color'], zoom, feature, featureState) as string | undefined
  const strokeWidth = resolvePaintExpression(paint?.['circle-stroke-width'], zoom, feature, featureState) as number | undefined

  ctx.globalAlpha = opacity ?? 1
  ctx.fillStyle = color
  if (strokeColor && strokeWidth) {
    ctx.strokeStyle = strokeColor
    ctx.lineWidth = strokeWidth
  }

  for (const ring of rings) {
    for (const pt of ring) {
      ctx.beginPath()
      ctx.arc(pt.x * scale, pt.y * scale, radius, 0, Math.PI * 2)
      ctx.fill()
      if (strokeColor && strokeWidth)
        ctx.stroke()
    }
  }
}

// ---------------------------------------------------------------------------
// Symbol helpers — text + icon rendering for `type: 'symbol'` style layers.
// Placement is `point` only for now; collision is a flat grid across the
// tile. Expressions are evaluated via the full engine so `text-field` and
// `icon-image` support `['get', …]` in addition to plain strings.
// ---------------------------------------------------------------------------

function resolveLayoutExpression(
  value: unknown,
  zoom: number,
  feature: DecodedFeature | undefined,
  featureState: Record<string, unknown> | undefined,
): unknown {
  return resolvePaintExpression(value, zoom, feature, featureState)
}

function coerceString(v: unknown): string {
  if (v === undefined || v === null)
    return ''
  if (typeof v === 'string')
    return v
  if (typeof v === 'number')
    return String(v)
  if (typeof v === 'boolean')
    return v ? 'true' : 'false'
  return ''
}

/** Milliseconds, from the best clock available. */
function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

/** Whether two tiles, possibly of different zoom levels, cover any of the same ground. */
function tilesOverlap(a: { x: number, y: number, z: number }, b: { x: number, y: number, z: number }): boolean {
  const z = Math.max(a.z, b.z)
  const sa = 2 ** (z - a.z)
  const sb = 2 ** (z - b.z)
  return a.x * sa < (b.x + 1) * sb && b.x * sb < (a.x + 1) * sa
    && a.y * sa < (b.y + 1) * sb && b.y * sb < (a.y + 1) * sa
}

/** Extent coordinates to the tile's own pixels. */
type ToTile = (x: number, y: number) => { x: number, y: number }

interface CandidateContext {
  /** Placement order of this style layer; 0 is placed first. */
  rank: number
  /** Next tie-breaking index. */
  next: () => number
  /** A position key that is the same for the same spot whichever tile it came from. */
  spot: (x: number, y: number, cell: number) => string
  toTile: ToTile
}

/** `text-transform`, applied before anything is measured. */
function transformText(text: string, transform: unknown): string {
  if (transform === 'uppercase')
    return text.toLocaleUpperCase()
  if (transform === 'lowercase')
    return text.toLocaleLowerCase()
  return text
}

/**
 * Break a label into lines no wider than `maxWidth`, as `text-max-width` asks.
 *
 * Greedy, then balanced: a greedy break of "Santa Monica Municipal Airport"
 * leaves one word dangling on the last line, which is the look every good map
 * avoids. Shrinking the width until the line count would change evens them
 * out.
 */
function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  if (words.length < 2 || maxWidth <= 0 || measure(text) <= maxWidth)
    return [text]

  const greedy = (limit: number): string[] => {
    const lines: string[] = []
    let line = ''
    for (const word of words) {
      const next = line ? `${line} ${word}` : word
      if (line && measure(next) > limit) {
        lines.push(line)
        line = word
      }
      else {
        line = next
      }
    }
    if (line)
      lines.push(line)
    return lines
  }

  let best = greedy(maxWidth)
  const count = best.length
  let limit = Math.max(...best.map(measure))
  for (let i = 0; i < 8; i++) {
    const tighter = greedy(limit * 0.92)
    if (tighter.length !== count)
      break
    best = tighter
    limit = Math.max(...tighter.map(measure))
  }
  return best
}

/**
 * Resolve one feature into the labels it could show, independent of where the
 * camera is.
 *
 * Everything expensive and camera-independent — expressions, text shaping,
 * measurement, collision boxes — happens here, once per tile. What is left
 * for each frame is projection, collision and a sprite blit, which is what
 * lets labels be placed every frame instead of only when the map is at rest.
 */
function buildSymbolCandidates(
  out: LabelCandidate[],
  rings: Point[][],
  styleLayer: VectorTileStyleLayer,
  feature: DecodedFeature,
  zoom: number,
  featureState: Record<string, unknown> | undefined,
  glyphAtlas: GlyphAtlas,
  iconAtlas: IconAtlas | undefined,
  context: CandidateContext,
  glyphProvider?: GlyphProvider,
): void {
  if (rings.length === 0 || rings[0].length === 0)
    return

  const layout = styleLayer.layout
  const paint = styleLayer.paint
  const resolve = (value: unknown): unknown => resolveLayoutExpression(value, zoom, feature, featureState)

  // A `format` expression with per-section styling has to stay structured all
  // the way here; one whose sections are all plain is just a string and takes
  // the cheaper path.
  const rawText = resolve(layout?.['text-field'])
  const formatted = isFormatted(rawText) && !isUniform(rawText.sections) ? rawText : null
  const textTransform = resolve(layout?.['text-transform'])
  const text = formatted
    ? formatted.toString()
    : transformText(coerceString(isFormatted(rawText) ? rawText.toString() : rawText), textTransform)
  const textSize = (resolve(layout?.['text-size']) as number | undefined) ?? 16
  // The name carries weight and slant ("Noto Sans Bold Italic"), which a
  // browser wants applied separately.
  const font = glyphAtlas.resolveFont(layout?.['text-font'])
  const italic = font.italic || !!resolve(layout?.['text-italic'])
  const bold = font.bold || !!resolve(layout?.['text-bold'])

  const textColor = (resolve(paint?.['text-color']) as string | undefined) ?? '#000'
  const haloColor = resolve(paint?.['text-halo-color']) as string | undefined
  const haloWidth = resolve(paint?.['text-halo-width']) as number | undefined
  const textOpacity = resolve(paint?.['text-opacity']) as number | undefined

  const iconId = coerceString(resolve(layout?.['icon-image']))
  const iconSize = resolve(layout?.['icon-size']) as number | undefined
  const iconRotate = resolve(layout?.['icon-rotate']) as number | undefined
  // The style's own sprites first; built-in POI badges are drawn on demand.
  const iconEntry = iconId && iconAtlas ? builtinIcon(iconAtlas, iconId) : undefined
  const iconOpacity = resolve(paint?.['icon-opacity']) as number | undefined
  // Only meaningful for SDF entries, and only resolved for them.
  const iconColor = iconEntry?.sdf ? (resolve(paint?.['icon-color']) as string | undefined) ?? '#000000' : undefined
  const iconHaloColor = iconEntry?.sdf ? resolve(paint?.['icon-halo-color']) as string | undefined : undefined
  const iconHaloWidth = iconEntry?.sdf ? resolve(paint?.['icon-halo-width']) as number | undefined : undefined

  // `symbol-sort-key` is the style-spec name, lower placed first. The older
  // `symbol-priority` ran the other way — higher wins — and is kept working by
  // flipping it.
  const sortKeyValue = resolve(layout?.['symbol-sort-key'])
  const legacyPriority = layout?.['symbol-priority']
  const sortKey = typeof sortKeyValue === 'number'
    ? sortKeyValue
    : typeof legacyPriority === 'number' ? -legacyPriority : 0

  // The escape hatches from collision. `allow-overlap` draws regardless of
  // what is already there; `ignore-placement` draws normally but reserves
  // nothing, so it pushes nothing else off the map.
  const allowOverlap = !!(resolve(layout?.['text-allow-overlap']) ?? resolve(layout?.['icon-allow-overlap']))
  const ignorePlacement = !!(resolve(layout?.['text-ignore-placement']) ?? resolve(layout?.['icon-ignore-placement']))
  const padding = (resolve(layout?.['text-padding']) as number | undefined) ?? 2

  // Tracking, in ems per the style spec, converted to pixels. It rides on
  // `textStyle` as well as the draw options because the measurement decides
  // the collision box.
  const letterSpacing = ((resolve(layout?.['text-letter-spacing']) as number | undefined) ?? 0) * textSize

  const textStyle = { italic, bold, family: font.family, letterSpacing }
  const drawOptions = { color: textColor, haloColor, haloWidth, size: textSize, italic, bold, family: font.family, letterSpacing }
  const bleed = Math.ceil((haloWidth ?? 0) + 2)
  const alpha = typeof textOpacity === 'number' ? Math.max(0, Math.min(1, textOpacity)) : 1

  const base = {
    layer: styleLayer.id,
    rank: context.rank,
    sortKey,
    allowOverlap,
    ignorePlacement,
    padding,
    bleed,
  }

  const placeAlongLine = layout?.['symbol-placement'] === 'line' || layout?.['symbol-placement'] === 'line-center'

  if (placeAlongLine && text && feature.type !== 1) {
    const advances = glyphAtlas.advances(text, textSize, textStyle)
    if (!advances.length)
      return
    const widths = advances.map(a => a.advance)
    const labelWidth = widths.reduce((sum, w) => sum + w, 0)
    if (labelWidth <= 0)
      return
    const height = glyphAtlas.measureText(text, textSize, textStyle).height
    const spacing = (resolve(layout?.['symbol-spacing']) as number | undefined) ?? 250
    const maxAngle = (resolve(layout?.['text-max-angle']) as number | undefined) ?? 45
    const centreOnly = layout?.['symbol-placement'] === 'line-center'
    const signature = `${styleLayer.id}\u0000${textSize}\u0000${font.family ?? ''}\u0000${italic}${bold}\u0000${textColor}\u0000${haloColor ?? ''}\u0000${haloWidth ?? 0}\u0000${letterSpacing}\u0000${alpha}`
    const chars = advances.map(a => a.char)
    const repeatDist = Math.max(labelWidth * 1.5, spacing * 0.75)
    // Baseline a little below the line so the text rides on it rather
    // than being bisected by it.
    const paintGlyph = (ctx: CanvasRenderingContext2D, char: string): void => {
      ctx.globalAlpha = alpha
      glyphAtlas.drawText(ctx, char, 0, height * 0.35, drawOptions)
    }

    for (const ring of rings) {
      if (ring.length < 2)
        continue
      const line = ring.map(pt => context.toTile(pt.x, pt.y))
      const length = lineLength(line)
      const starts = centreOnly
        ? (length >= labelWidth ? [(length - labelWidth) / 2] : [])
        : repeatDistances(length, labelWidth, spacing)

      for (const start of starts) {
        const anchor = start + labelWidth / 2
        const at = pointAtDistance(line, anchor)
        if (!at)
          continue
        out.push({
          ...base,
          kind: 'line',
          key: `${styleLayer.id}\u0000${text}\u0000${context.spot(at.x, at.y, 18)}`,
          identity: `${styleLayer.id}\u0000${text}`,
          order: context.next(),
          line,
          anchor,
          text,
          repeatDistance: repeatDist,
          chars,
          advances: widths,
          width: labelWidth,
          height,
          maxAngle,
          signature,
          paintGlyph,
        })
      }
    }
    return
  }

  // Point placement. Multi-point features place one symbol per vertex; a
  // polygon, one at the point inside it with the most room (`polylabel.ts`).
  // A line has no point to stand on and is left to line placement.
  if (feature.type === 2)
    return
  const anchors: Array<{ x: number, y: number, area?: number }> = feature.type === 3 ? polygonLabelPoints(rings, 8) : rings.flat()

  const anchor = ((resolve(layout?.['text-anchor']) as TextAnchor | undefined) ?? 'center')
  const offset = offsetPixels(resolve(layout?.['text-offset']), textSize)
  const rotateDeg = (resolve(layout?.['text-rotate']) as number | undefined) ?? 0
  const rotate = (rotateDeg * Math.PI) / 180

  // A style may name a typeface the viewer does not have. Where that happens
  // and the style published a glyph server, the label is drawn from its
  // distance fields instead — or skipped while they load, since a label a
  // moment late beats one in the wrong face. The provider rebuilds the
  // candidates when the range arrives.
  const needsServer = !!text && !formatted && !!glyphProvider?.needsServer(layout?.['text-font'])
  const serverGlyphs = needsServer ? glyphProvider!.glyphs(layout?.['text-font'], text) : null
  if (needsServer && serverGlyphs === null)
    return

  // Plain text wraps at `text-max-width` ems; the other two paths draw a
  // single run.
  const maxWidthEm = (resolve(layout?.['text-max-width']) as number | undefined) ?? 10
  const lines = text && !formatted && !serverGlyphs
    ? wrapText(text, maxWidthEm * textSize, s => glyphAtlas.measureText(s, textSize, textStyle).width)
    : [text]

  let textWidth = 0
  let textHeight = 0
  let ascent = 0
  const lineWidths: number[] = []
  const lineHeight = textSize * 1.2
  if (text) {
    if (serverGlyphs) {
      const m = measureGlyphs(serverGlyphs, textSize)
      textWidth = m.width
      textHeight = m.height
      ascent = m.ascent ?? m.height
    }
    else if (formatted) {
      const m = measureSections(glyphAtlas, formatted.sections, { ...drawOptions, color: textColor })
      textWidth = m.width
      textHeight = m.height
      ascent = m.ascent ?? m.height
    }
    else {
      for (const line of lines) {
        const m = glyphAtlas.measureText(line, textSize, textStyle)
        lineWidths.push(m.width)
        textWidth = Math.max(textWidth, m.width)
        ascent = m.ascent
        textHeight = m.height + (lines.length - 1) * lineHeight
      }
    }
  }

  // Lines line up on the side the label hangs from, as `text-justify: auto`.
  const justify = anchor.includes('left') ? 0 : anchor.includes('right') ? 1 : 0.5

  // Top-left of the text box relative to the anchor, after anchoring and
  // offsetting.
  const shift = anchorOffset(anchor, textWidth, textHeight)
  const textX = shift.x + offset.x
  const textY = shift.y + offset.y

  let box = { minX: 0, minY: 0, maxX: 0, maxY: 0 }
  if (text && textWidth > 0) {
    const bounds = rotate === 0
      ? { minX: textX, minY: textY, maxX: textX + textWidth, maxY: textY + textHeight }
      : rotatedBounds(textX, textY, textWidth, textHeight, rotate, 0, 0)
    box = { ...bounds }
  }
  if (iconEntry) {
    const target = iconSize ?? iconEntry.width / (iconEntry.pixelRatio ?? 1)
    box.minX = Math.min(box.minX, -target / 2)
    box.minY = Math.min(box.minY, -target / 2)
    box.maxX = Math.max(box.maxX, target / 2)
    box.maxY = Math.max(box.maxY, target / 2)
  }
  if (!text && !iconEntry)
    return

  const paintLabel = (ctx: CanvasRenderingContext2D): void => {
    // Icon first, then text on top.
    if (iconEntry && iconAtlas) {
      iconAtlas.drawIcon(ctx, iconId, 0, 0, {
        size: iconSize ?? iconEntry.width / (iconEntry.pixelRatio ?? 1),
        rotation: iconRotate,
        color: iconColor,
        opacity: iconOpacity,
        haloColor: iconHaloColor,
        haloWidth: iconHaloWidth,
      })
    }
    if (!text || textWidth <= 0)
      return

    ctx.save()
    ctx.globalAlpha = alpha
    if (rotate !== 0)
      ctx.rotate(rotate)
    // drawText takes a baseline, not a box top: sit it an ascent below.
    const baselineY = textY + ascent
    if (serverGlyphs)
      drawGlyphs(ctx, serverGlyphs, textX, baselineY, drawOptions, glyphProvider?.cache)
    else if (formatted)
      drawSections(ctx, glyphAtlas, formatted.sections, textX, baselineY, drawOptions)
    else
      lines.forEach((line, i) => glyphAtlas.drawText(ctx, line, textX + (textWidth - lineWidths[i]!) * justify, baselineY + i * lineHeight, drawOptions))
    ctx.restore()
  }

  const signature = formatted
    ? '' // Formatted runs are rare enough to rasterise per label.
    : `${styleLayer.id}\u0000${lines.join('\n')}\u0000${iconId}\u0000${textSize}\u0000${font.family ?? ''}\u0000${italic}${bold}\u0000${textColor}\u0000${haloColor ?? ''}\u0000${haloWidth ?? 0}\u0000${anchor}\u0000${offset.x},${offset.y}\u0000${rotateDeg}\u0000${iconSize ?? ''}\u0000${iconColor ?? ''}\u0000${iconOpacity ?? ''}\u0000${letterSpacing}\u0000${alpha}`

  // The key's position is quantised, and the same place from two zoom levels
  // can round either side of a cell edge; the identity is what lets the
  // placer see those as one label (see `LabelPlacer`).
  const identity = `${styleLayer.id}\u0000${text}\u0000${iconId}`
  for (const pt of anchors) {
    const at = context.toTile(pt.x, pt.y)
    // A polygon a tile edge cuts in two is one label, whichever tiles hold
    // its pieces: keyed by the feature, and the biggest piece placed first,
    // so the name stands where the room is.
    const piece = pt.area !== undefined && feature.id !== undefined
    const key = piece ? `${identity}\u0000#${feature.id}` : `${identity}\u0000${context.spot(at.x, at.y, 21)}`
    out.push({
      ...base,
      ...(piece ? { sortKey: sortKey - pt.area! * 1e-12 } : {}),
      kind: 'point',
      identity,
      // A bare name over a point is an area's — a district, a city — and
      // stays in view over the buildings; one with an icon marks a place
      // on the ground, and hides behind them.
      occludable: !!iconEntry,
      key,
      order: context.next(),
      x: at.x,
      y: at.y,
      box,
      paint: paintLabel,
      signature: signature || key,
    })
  }
}

// ---------------------------------------------------------------------------
// Minimal filter evaluator — covers the common style-spec forms:
//   ['==', ['get', 'k'], v]    — equality
//   ['!=', ['get', 'k'], v]    — inequality
//   ['in', ['get', 'k'], v1, v2, …]
//   ['has', 'k']               — key presence
//   ['all', …]                 — every child true
//   ['any', …]                 — any child true
//   ['none', …]                — every child false
// Anything else returns true (pass-through) so we don't accidentally suppress
// features the caller intended to draw. The full expression engine owns the
// complete filter semantics; this helper covers the forms commonly needed
// inline during rasterization.
// ---------------------------------------------------------------------------

// Legacy MVT filter fast-path operators — all of these the inline
// evaluator recognises and handles without allocating a compiled
// expression. Anything outside this set triggers the expression-engine
// fallback below.
const LEGACY_FILTER_OPS = new Set<string>([
  'all', 'any', 'none',
  'has', '!has',
  'in', '!in',
  '==', '!=', '<', '<=', '>', '>=',
])

// Entry point used by the style-layer draw loop. Picks the fast inline
// path for plain MVT filters and falls back to the full expression engine
// for anything else (`case`, `match`, `coalesce`, nested `['get', …]`,
// data-driven comparisons, etc.).
//
// The compiled expression is cached on the style layer so a filter with,
// say, 50,000 features only compiles once per tile pass.
function filterPasses(
  styleLayer: VectorTileStyleLayer,
  feature: DecodedFeature,
  mapZoom: number,
  coords?: { x: number, y: number, z: number },
): boolean {
  const filter = styleLayer.filter
  if (!filter)
    return true
  if (!Array.isArray(filter))
    return true

  // Cache whether this filter takes the legacy inline fast path once per
  // style layer instead of recursively scanning the filter AST per feature.
  let isLegacy = (styleLayer as { _isLegacyFilter?: boolean })._isLegacyFilter
  if (isLegacy === undefined) {
    const op = filter[0] as unknown
    isLegacy = typeof op === 'string' && LEGACY_FILTER_OPS.has(op) && isLegacyShape(filter)
    ;(styleLayer as { _isLegacyFilter?: boolean })._isLegacyFilter = isLegacy
  }
  if (isLegacy)
    return evaluateFilterLegacy(filter, feature)

  // Route through the full expression engine. Cache the compiled form.
  if (styleLayer._compiledFilter === undefined) {
    try {
      styleLayer._compiledFilter = compileExpression(filter, 'boolean')
    }
    catch {
      // Compile failure: pass through rather than drop every feature.
      // Marked with `false` so we skip the re-compile next tick.
      styleLayer._compiledFilter = false
    }
  }
  const compiled = styleLayer._compiledFilter
  if (!compiled)
    return true

  try {
    const result = compiled.evaluate({
      zoom: mapZoom,
      feature: {
        type: feature.type,
        id: feature.id,
        properties: feature.properties,
        // `within` and `distance` live here — a filter is where geography
        // decides whether a feature is drawn at all. Lazy, so a filter that
        // never asks pays nothing.
        geometry: coords ? memoGeometry(feature, coords) : undefined,
      },
    })
    return Boolean(result)
  }
  catch {
    // Runtime evaluation failure (e.g. type coercion on bad data) — pass
    // through, matching upstream Mapbox behaviour where bad filters never
    // suppress features silently.
    return true
  }
}

// Returns true when every operand in a legacy-form filter is either a
// literal (string/number/boolean/null) or the single ['get', k] /
// ['geometry-type'] accessor we can resolve inline. When the filter embeds
// sub-expressions we cede to the full engine.
function isLegacyShape(filter: unknown[]): boolean {
  const op = filter[0] as string
  if (op === 'all' || op === 'any' || op === 'none') {
    for (let i = 1; i < filter.length; i++) {
      const child = filter[i]
      if (!Array.isArray(child) || !isLegacyShape(child as unknown[]))
        return false
    }
    return true
  }
  for (let i = 1; i < filter.length; i++) {
    const node = filter[i]
    if (Array.isArray(node)) {
      const head = node[0]
      if (head !== 'get' && head !== 'geometry-type' && head !== '$type')
        return false
    }
  }
  return true
}

function evaluateFilterLegacy(filter: unknown[], feature: DecodedFeature): boolean {
  const op = filter[0]
  const len = filter.length

  if (op === 'all') {
    for (let i = 1; i < len; i++) {
      if (!evaluateFilterLegacy(filter[i] as unknown[], feature))
        return false
    }
    return true
  }
  if (op === 'any') {
    for (let i = 1; i < len; i++) {
      if (evaluateFilterLegacy(filter[i] as unknown[], feature))
        return true
    }
    return false
  }
  if (op === 'none') {
    for (let i = 1; i < len; i++) {
      if (evaluateFilterLegacy(filter[i] as unknown[], feature))
        return false
    }
    return true
  }

  if (op === 'has') {
    const key = filter[1]
    if (typeof key !== 'string')
      return false
    return typeof (feature as any).hasProperty === 'function'
      ? (feature as any).hasProperty(key)
      : key in feature.properties
  }
  if (op === '!has') {
    const key = filter[1]
    if (typeof key !== 'string')
      return false
    return typeof (feature as any).hasProperty === 'function'
      ? !(feature as any).hasProperty(key)
      : !(key in feature.properties)
  }

  const left = resolveLegacyKey(filter[1], feature)

  if (op === '==' || op === '!=') {
    const right = resolveOperand(filter[2], feature)
    return op === '==' ? left === right : left !== right
  }
  if (op === '<' || op === '<=' || op === '>' || op === '>=') {
    const right = resolveOperand(filter[2], feature)
    if (typeof left !== 'number' || typeof right !== 'number')
      return false
    return op === '<' ? left < right : op === '<=' ? left <= right : op === '>' ? left > right : left >= right
  }
  if (op === 'in') {
    for (let i = 2; i < len; i++) {
      if (resolveOperand(filter[i], feature) === left)
        return true
    }
    return false
  }
  if (op === '!in') {
    for (let i = 2; i < len; i++) {
      if (resolveOperand(filter[i], feature) === left)
        return false
    }
    return true
  }

  return true
}

// Back-compat shim for any external caller that imported the old name.
function evaluateFilter(filter: unknown, feature: DecodedFeature): boolean {
  return filterPasses({ id: '_shim', type: 'fill', sourceLayer: '', filter } as VectorTileStyleLayer, feature, 0)
}

/**
 * The left-hand side of a legacy MVT filter is a property name.
 *
 * `["==", "class", "motorway"]` asks whether the feature's `class` property is
 * "motorway" - the first operand names a key, the rest are literals. Running it
 * through `resolveOperand`, which returns any non-array node unchanged, made
 * the comparison `"class" === "motorway"`: false for every feature that ever
 * existed. Legacy filters therefore matched nothing at all, silently, which
 * looks exactly like a style whose colours are wrong rather than one whose
 * features were all filtered out.
 *
 * It survived because the tests for the "legacy fast path" all wrote their
 * filters in the expression form - `["==", ["get", "class"], "motorway"]` -
 * which routes through the array branch and works. The bare-key form is the
 * one every OpenMapTiles-derived style in the wild uses.
 *
 * `$type` and `$id` are the two keys that are not properties, and are the
 * reason this cannot simply be a property lookup.
 */
function resolveLegacyKey(node: unknown, feature: DecodedFeature): unknown {
  if (Array.isArray(node))
    return resolveOperand(node, feature)

  if (node === '$type') {
    const t = feature.type
    return t === 1 ? 'Point' : t === 2 ? 'LineString' : t === 3 ? 'Polygon' : 'Unknown'
  }

  if (node === '$id')
    return feature.id ?? null

  if (typeof node === 'string') {
    const val = typeof (feature as any).getProperty === 'function'
      ? (feature as any).getProperty(node)
      : feature.properties[node]
    return val ?? null
  }

  return node
}

function resolveOperand(node: unknown, feature: DecodedFeature): unknown {
  if (Array.isArray(node)) {
    if (node[0] === 'get' && typeof node[1] === 'string') {
      const val = typeof (feature as any).getProperty === 'function'
        ? (feature as any).getProperty(node[1])
        : feature.properties[node[1]]
      return val ?? null
    }
    if (node[0] === 'geometry-type') {
      const t = feature.type
      return t === 1 ? 'Point' : t === 2 ? 'LineString' : t === 3 ? 'Polygon' : 'Unknown'
    }
  }
  return node
}

// ---------------------------------------------------------------------------
// Spatial index + hit-testing
// ---------------------------------------------------------------------------

// Per-query structure holding the point/bbox already projected into a tile's
// local (MVT extent) coordinate space, plus the tile-local scale needed to
// translate pixel tolerances (circle radius, line half-width) into extent
// units for the precise geometry test.
interface LocalQuery {
  kind: 'point' | 'bbox'
  px: number
  py: number
  bbox: BBox
  scale: number // extent per container pixel
}

function buildTileIndex(tile: DecodedTile): RTree<RTreeItem> {
  const items: Array<{ bbox: BBox, data: RTreeItem }> = []
  for (const sourceLayerName of Object.keys(tile.layers)) {
    const mvtLayer = tile.layers[sourceLayerName]
    for (let i = 0; i < mvtLayer.length; i++) {
      const feature = mvtLayer.feature(i)
      const fb = feature.bbox()
      const bbox: BBox = [fb[0], fb[1], fb[2], fb[3]]
      items.push({ bbox, data: { featureIndex: i, sourceLayerName, bbox } })
    }
  }
  const tree = new RTree<RTreeItem>()
  tree.load(items)
  return tree
}

function projectQueryToTile(
  queryPoint: Point | undefined,
  queryBBox: [[number, number], [number, number]] | undefined,
  coords: { x: number, y: number, z: number },
  map: any,
  tileSize: number,
  sub: { f: number, sx: number, sy: number } = { f: 1, sx: 0, sy: 0 },
): LocalQuery | null {
  if (!map)
    return null

  // Layer pixels are measured from the map's pixel origin, at the live zoom;
  // a tile's own from the world's corner, at the tile's zoom. `k` is how much
  // larger than itself the tile is drawn — 1 only on its own whole level.
  const origin = map._pixelOrigin ?? { x: 0, y: 0 }
  const k = typeof map.getZoomScale === 'function' && typeof map.getZoom === 'function'
    ? map.getZoomScale(map.getZoom(), coords.z) || 1
    : 1
  const toTile = (container: Point): { x: number, y: number } => {
    const p = map.containerPointToLayerPoint?.(container) ?? container
    return { x: (p.x + origin.x) / k - coords.x * tileSize, y: (p.y + origin.y) / k - coords.y * tileSize }
  }

  // At this stage we don't have a feature yet, so we need a representative
  // extent for scaling. Every feature in a given tile shares a layer-level
  // extent that we can't know here without the layer; fall back to 4096
  // (the MVT default) and let the precise hit-test rescale per feature.
  const extent = 4096
  // Indexed geometry is the ancestor's, so a pixel in this tile has to be
  // mapped back into the ancestor's extent — a scale and an offset when
  // overzoomed, and the plain case when not.
  const scale = extent / (tileSize * sub.f)
  const offX = (sub.sx * extent) / sub.f
  const offY = (sub.sy * extent) / sub.f

  if (queryBBox) {
    const [[cx0, cy0], [cx1, cy1]] = queryBBox
    const p0 = toTile({ x: cx0, y: cy0 } as Point)
    const p1 = toTile({ x: cx1, y: cy1 } as Point)
    const localMinX = Math.min(p0.x, p1.x)
    const localMinY = Math.min(p0.y, p1.y)
    const localMaxX = Math.max(p0.x, p1.x)
    const localMaxY = Math.max(p0.y, p1.y)
    // Reject bboxes that don't intersect the tile rectangle at all.
    if (localMaxX < 0 || localMaxY < 0 || localMinX > tileSize || localMinY > tileSize)
      return null

    return {
      kind: 'bbox',
      px: (localMinX + localMaxX) * 0.5 * scale + offX,
      py: (localMinY + localMaxY) * 0.5 * scale + offY,
      bbox: [
        localMinX * scale + offX,
        localMinY * scale + offY,
        localMaxX * scale + offX,
        localMaxY * scale + offY,
      ],
      scale,
    }
  }

  if (queryPoint) {
    const { x: lx, y: ly } = toTile(queryPoint)
    if (lx < 0 || ly < 0 || lx > tileSize || ly > tileSize)
      return null
    const px = lx * scale + offX
    const py = ly * scale + offY
    // Pad the point bbox by a small tolerance so line/circle features whose
    // exact geometry just misses the pixel still get candidate-ed. Eight
    // pixels on screen, whatever size the tile is drawn at.
    const tol = (8 / k) * scale
    return {
      kind: 'point',
      px,
      py,
      bbox: [px - tol, py - tol, px + tol, py + tol],
      scale,
    }
  }

  return null
}

function collectCandidates(entry: DecodedTileEntry, q: LocalQuery): RTreeItem[] {
  if (!entry.index && entry.tile)
    entry.index = buildTileIndex(entry.tile)
  if (entry.index) {
    const hits = entry.index.search(q.bbox)
    return hits.map(h => h.data)
  }
  return []
}

function featurePreciseHit(
  feature: DecodedFeature,
  q: LocalQuery,
  styleLayer: VectorTileStyleLayer,
  tileSize: number,
  zoom: number,
): boolean {
  // Rescale the query to the feature's own extent (layers in a single tile
  // can use different extents).
  const scale = feature.extent / tileSize
  const px = q.px * (scale / q.scale)
  const py = q.py * (scale / q.scale)
  const qbbox: BBox = [
    q.bbox[0] * (scale / q.scale),
    q.bbox[1] * (scale / q.scale),
    q.bbox[2] * (scale / q.scale),
    q.bbox[3] * (scale / q.scale),
  ]

  const rings = feature.loadGeometry()

  if (q.kind === 'bbox') {
    // For bbox queries we consider a feature matched if any of its vertices
    // lie inside, or — for polygons — the bbox centre sits inside the poly.
    if (feature.type === 3) {
      if (pointInPolygon({ x: px, y: py }, rings))
        return true
    }
    for (const ring of rings) {
      for (const pt of ring) {
        if (pt.x >= qbbox[0] && pt.x <= qbbox[2] && pt.y >= qbbox[1] && pt.y <= qbbox[3])
          return true
      }
    }
    return false
  }

  if (feature.type === 3)
    return pointInPolygon({ x: px, y: py }, rings)

  if (feature.type === 2) {
    const resolvedWidth = resolvePaintExpression(styleLayer.paint?.['line-width'], zoom, feature, undefined)
    const width = typeof resolvedWidth === 'number' && Number.isFinite(resolvedWidth) ? resolvedWidth : 1
    const tol = (width / 2 + 4) * scale
    const tolSq = tol * tol
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i++) {
        if (distanceToSegmentSq({ x: px, y: py }, ring[i - 1], ring[i]) <= tolSq)
          return true
      }
    }
    return false
  }

  if (feature.type === 1) {
    const resolvedRadius = resolvePaintExpression(styleLayer.paint?.['circle-radius'], zoom, feature, undefined)
    const radius = typeof resolvedRadius === 'number' && Number.isFinite(resolvedRadius) ? resolvedRadius : 4
    const tol = (radius + 2) * scale
    const tolSq = tol * tol
    for (const ring of rings) {
      for (const pt of ring) {
        const dx = pt.x - px
        const dy = pt.y - py
        if (dx * dx + dy * dy <= tolSq)
          return true
      }
    }
    return false
  }

  return false
}

function pointInPolygon(p: { x: number, y: number }, rings: Point[][]): boolean {
  // Even-odd rule across all rings (matches canvas `fill('evenodd')`).
  let inside = false
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i].x
      const yi = ring[i].y
      const xj = ring[j].x
      const yj = ring[j].y
      const intersects
        = ((yi > p.y) !== (yj > p.y))
          && (p.x < ((xj - xi) * (p.y - yi)) / ((yj - yi) || 1) + xi)
      if (intersects)
        inside = !inside
    }
  }
  return inside
}

// ---------------------------------------------------------------------------
// WebGL draw helpers — thin adapters that triangulate/flatten MVT geometry
// into the buffer layout consumed by `WebGLTileRenderer`. Symbol layers are
// intentionally excluded and still go through Canvas2D.
// ---------------------------------------------------------------------------

function drawFillGL(
  gl: WebGLTileRenderer,
  rings: Point[][],
  scale: number,
  paint: VectorTilePaintProperties | undefined,
  zoom: number,
  feature: DecodedFeature,
  featureState?: Record<string, unknown>,
): void {
  if (rings.length === 0)
    return

  const fillColor = (resolvePaintExpression(paint?.['fill-color'], zoom, feature, featureState) as string | undefined) ?? '#000'
  const fillOpacity = (resolvePaintExpression(paint?.['fill-opacity'], zoom, feature, featureState) as number | undefined) ?? 1
  const rgba = parseCssColor(fillColor, fillOpacity)

  // Scale rings to pixel space before triangulating.
  const ringsAsPoints = rings.map(r => r.map(pt => ({ x: pt.x * scale, y: pt.y * scale })))
  const { vertices, holes } = flatten(ringsAsPoints)
  const indices = earcut(vertices, holes, 2)
  if (indices.length === 0)
    return

  const triBuf = new Float32Array(indices.length * 2)
  for (let i = 0; i < indices.length; i++) {
    triBuf[i * 2] = vertices[indices[i] * 2] as number
    triBuf[i * 2 + 1] = vertices[indices[i] * 2 + 1] as number
  }
  gl.drawFill(triBuf, rgba)
}

// Fill-extrusion draw helper — resolves paint props per feature and forwards
// the footprint to the renderer's 3D extrusion pipeline. Skips features
// whose height does not exceed their base (nothing to extrude).
function drawFillExtrusionGL(
  gl: WebGLTileRenderer,
  rings: Point[][],
  scale: number,
  paint: VectorTilePaintProperties | undefined,
  zoom: number,
  feature: DecodedFeature,
  featureState?: Record<string, unknown>,
): void {
  if (rings.length === 0)
    return

  const color = (resolvePaintExpression(paint?.['fill-extrusion-color'], zoom, feature, featureState) as string | undefined) ?? '#000'
  const opacity = (resolvePaintExpression(paint?.['fill-extrusion-opacity'], zoom, feature, featureState) as number | undefined) ?? 1
  const height = (resolvePaintExpression(paint?.['fill-extrusion-height'], zoom, feature, featureState) as number | undefined) ?? 0
  const base = (resolvePaintExpression(paint?.['fill-extrusion-base'], zoom, feature, featureState) as number | undefined) ?? 0

  if (height <= base)
    return

  const rgba = parseCssColor(color, 1)
  const scaledRings = rings.map(r => r.map(pt => ({ x: pt.x * scale, y: pt.y * scale })))

  gl.drawFillExtrusion(
    [{ rings: scaledRings }],
    [height * scale],
    [base * scale],
    rgba,
    opacity,
  )
}

function drawLineGL(
  gl: WebGLTileRenderer,
  rings: Point[][],
  scale: number,
  paint: VectorTilePaintProperties | undefined,
  layout: VectorTileLayoutProperties | undefined,
  zoom: number,
  feature: DecodedFeature,
  featureState?: Record<string, unknown>,
): void {
  if (rings.length === 0)
    return

  const color = (resolvePaintExpression(paint?.['line-color'], zoom, feature, featureState) as string | undefined) ?? '#000'
  const width = (resolvePaintExpression(paint?.['line-width'], zoom, feature, featureState) as number | undefined) ?? 1
  const opacity = (resolvePaintExpression(paint?.['line-opacity'], zoom, feature, featureState) as number | undefined) ?? 1
  const cap = (resolveLayoutExpression(layout?.['line-cap'], zoom, feature, featureState) as 'butt' | 'round' | 'square' | undefined) ?? paint?.['line-cap']
  const join = (resolveLayoutExpression(layout?.['line-join'], zoom, feature, featureState) as 'miter' | 'round' | 'bevel' | undefined) ?? paint?.['line-join']
  const rgba = parseCssColor(color, opacity)

  for (const ring of rings) {
    if (ring.length < 2)
      continue
    const buf = new Float32Array(ring.length * 2)
    for (let i = 0; i < ring.length; i++) {
      buf[i * 2] = ring[i].x * scale
      buf[i * 2 + 1] = ring[i].y * scale
    }
    gl.drawLine(buf, {
      width,
      color: rgba,
      cap,
      join,
    })
  }
}

function drawCircleGL(
  gl: WebGLTileRenderer,
  rings: Point[][],
  scale: number,
  paint: VectorTilePaintProperties | undefined,
  zoom: number,
  feature: DecodedFeature,
  featureState?: Record<string, unknown>,
): void {
  if (rings.length === 0)
    return

  const color = (resolvePaintExpression(paint?.['circle-color'], zoom, feature, featureState) as string | undefined) ?? '#000'
  const radius = (resolvePaintExpression(paint?.['circle-radius'], zoom, feature, featureState) as number | undefined) ?? 4
  const opacity = (resolvePaintExpression(paint?.['circle-opacity'], zoom, feature, featureState) as number | undefined) ?? 1
  const strokeColor = resolvePaintExpression(paint?.['circle-stroke-color'], zoom, feature, featureState) as string | undefined
  const strokeWidth = (resolvePaintExpression(paint?.['circle-stroke-width'], zoom, feature, featureState) as number | undefined) ?? 0

  const rgba = parseCssColor(color, opacity)
  const strokeRgba = strokeColor ? parseCssColor(strokeColor, opacity) : undefined

  // Flatten every vertex of every ring into a single center buffer.
  let count = 0
  for (const ring of rings)
    count += ring.length
  if (count === 0)
    return
  const centers = new Float32Array(count * 2)
  let i = 0
  for (const ring of rings) {
    for (const pt of ring) {
      centers[i++] = pt.x * scale
      centers[i++] = pt.y * scale
    }
  }

  gl.drawCircles(centers, {
    radius,
    color: rgba,
    strokeColor: strokeRgba,
    strokeWidth,
  })
}

// Tiny CSS color parser — covers `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, and
// `rgb(...)` / `rgba(...)`. Returns normalized RGBA in [0, 1]. Unknown input
// resolves to opaque black; callers may still multiply in a separate opacity.
function parseCssColor(input: string, opacity: number): [number, number, number, number] {
  // Ultra-fast path for canonical `rgba(r,g,b,a)` strings emitted by `interpolate`
  // (avoids regex, split, trim, and cache churn on continuous color ramps).
  if (input.length >= 13 && input.charCodeAt(0) === 114 && input.charCodeAt(1) === 103 && input.charCodeAt(2) === 98 && input.charCodeAt(3) === 97 && input.charCodeAt(4) === 40 && input.charCodeAt(input.length - 1) === 41) {
    let i = 5
    const end = input.length - 1
    let r = 0
    while (i < end) {
      const c = input.charCodeAt(i)
      if (c === 44) {
        i++
        break
      }
      if (c < 48 || c > 57) {
        r = -1
        break
      }
      r = r * 10 + (c - 48)
      i++
    }
    let g = 0
    if (r >= 0) {
      while (i < end) {
        const c = input.charCodeAt(i)
        if (c === 44) {
          i++
          break
        }
        if (c < 48 || c > 57) {
          g = -1
          break
        }
        g = g * 10 + (c - 48)
        i++
      }
    }
    let b = 0
    if (r >= 0 && g >= 0) {
      while (i < end) {
        const c = input.charCodeAt(i)
        if (c === 44) {
          i++
          break
        }
        if (c < 48 || c > 57) {
          b = -1
          break
        }
        b = b * 10 + (c - 48)
        i++
      }
    }
    if (r >= 0 && g >= 0 && b >= 0 && i < end) {
      const a = i === end - 1 && input.charCodeAt(i) === 49 ? 1 : Number(input.slice(i, end))
      if (!Number.isNaN(a))
        return [r / 255, g / 255, b / 255, a * opacity]
    }
  }
  const parsed = parseColorReadonly(input)
  if (parsed)
    return [parsed[0], parsed[1], parsed[2], parsed[3] * opacity]
  return [0, 0, 0, opacity]
}

function distanceToSegmentSq(p: { x: number, y: number }, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  let t = 0
  if (dx !== 0 || dy !== 0) {
    t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)
    if (t > 1)
      t = 1
    else if (t < 0)
      t = 0
  }
  const x = a.x + t * dx - p.x
  const y = a.y + t * dy - p.y
  return x * x + y * y
}

/**
 * Whether a building stands on cleared ground: a corner of it inside the
 * cleared box, or the box's middle or a corner of it inside the building — a
 * terminal much bigger than the plan drawn over part of it.
 */
function clearedBy(ring: ReadonlyArray<{ x: number, y: number }>, boxes: Array<{ minX: number, minY: number, maxX: number, maxY: number }>): boolean {
  return boxes.some(b => ring.some(p => p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY)
    || [[(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2], [b.minX, b.minY], [b.maxX, b.minY], [b.minX, b.maxY], [b.maxX, b.maxY]].some(([x, y]) => insideRing(ring, x!, y!)))
}
