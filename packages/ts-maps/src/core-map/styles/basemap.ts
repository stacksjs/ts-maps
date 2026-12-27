import type { Style as StyleSpec } from '../style-spec/types'
import type { Palette } from './palette'
import { DARK, DELIVERY_DARK, DELIVERY_LIGHT, LIGHT } from './palette'
import { labelName } from './labels'
import { POI_ICON_PREFIX, POI_MUTED_DARK_PREFIX, POI_MUTED_PREFIX, poiCategoryExpression, poiColorExpression } from '../symbols/poiIcons'

/**
 * Built-in basemap styles.
 *
 * These are functions rather than constants because ts-maps ships no tile
 * service: a style is only meaningful once it is pointed at a source. Call
 * `styles.dark({ tiles })` with a vector tile URL and you get a complete
 * StyleSpec; the palette, layer order and zoom ramps are the parts worth not
 * hand-writing.
 *
 * Layer names default to the OpenMapTiles schema, which is what the keyless
 * public services publish (OpenFreeMap, MapTiler, a self-hosted Tileserver
 * GL). A source using different names — Mapbox Streets, say — is accommodated
 * by `sourceLayers` rather than by forking the style.
 */
export interface BasemapStyleOptions {
  /**
   * Tile URL template(s) with `{z}/{x}/{y}`. This, or `url`.
   */
  tiles?: string | string[]
  /**
   * A TileJSON to read the tiles from, as Mapbox and MapLibre styles name
   * their sources: `'https://tiles.openfreemap.org/planet'`. The map reads it
   * when the style is set, and its zoom range and attribution with it. This,
   * or `tiles`.
   */
  url?: string
  /**
   * `'vector'` builds the full styled basemap. `'raster'` wraps pre-rendered
   * image tiles in a one-layer style — the fallback for a source that only
   * publishes pictures, where none of the palette applies.
   */
  mode?: 'vector' | 'raster'
  /** Required by most tile services, and rendered by AttributionControl. */
  attribution?: string
  minzoom?: number
  maxzoom?: number
  /** Tile size in px. Vector defaults to 512, raster to 256. */
  tileSize?: number
  /** Remap OpenMapTiles source-layer names onto another schema. */
  sourceLayers?: Partial<Record<SourceLayerKey, string>>
  /** Overrides for individual palette entries. */
  palette?: Partial<Palette>
  name?: string
  glyphs?: string
  sprite?: string
  /**
   * Fonts for the labels, by the three faces the style uses: `regular` for
   * street and POI names, `semibold` for places, `italic` for water. Each is a
   * `text-font` stack; a face left out keeps the default.
   */
  fonts?: BasemapFonts
  /**
   * The language of the labels, such as `'de'`: a place's name in it, where
   * the tiles have one (`name:de` or `name_de`), else its name in Latin
   * letters where the language uses them, else the local name. Without it,
   * every label is in the local language.
   */
  language?: string
  /**
   * Read tiles through the shared offline cache, so the basemap draws from
   * what a "download for offline" stored. See `offlineCache` on a source.
   */
  offlineCache?: boolean
  /**
   * What the map is for. `'driving'` is Apple's Driving map: roads wider and
   * stronger, major roads in amber, and only the places a driver stops at.
   * `'delivery'` is a calm architectural street map with wide white corridors,
   * crisp outlined 2D buildings, bold uppercase street names, and muted
   * monochrome POIs so pins and order status cards stand out cleanly.
   * Default `'explore'`.
   */
  emphasis?: 'explore' | 'driving' | 'delivery'
}

export interface BasemapFonts {
  regular?: string[]
  semibold?: string[]
  italic?: string[]
}

export type SourceLayerKey
  = | 'water'
    | 'waterway'
    | 'landcover'
    | 'landuse'
    | 'building'
    | 'transportation'
    | 'transportationName'
    | 'boundary'
    | 'place'
    | 'waterName'
    | 'poi'

const OPENMAPTILES: Record<SourceLayerKey, string> = {
  water: 'water',
  waterway: 'waterway',
  landcover: 'landcover',
  landuse: 'landuse',
  building: 'building',
  transportation: 'transportation',
  transportationName: 'transportation_name',
  boundary: 'boundary',
  place: 'place',
  waterName: 'water_name',
  poi: 'poi',
}

const SOURCE_ID = 'basemap'

/** Where the tiles come from: the templates given, or the TileJSON to read them from. */
function tileSource(options: BasemapStyleOptions, zooms: { minzoom: number, maxzoom: number }): Record<string, unknown> {
  if (options.tiles === undefined && options.url) {
    // The TileJSON says its own zoom range; only what was asked for overrides it.
    return {
      url: options.url,
      ...(options.minzoom !== undefined ? { minzoom: options.minzoom } : {}),
      ...(options.maxzoom !== undefined ? { maxzoom: options.maxzoom } : {}),
    }
  }
  if (options.tiles === undefined)
    throw new Error('A basemap style needs `tiles` or `url`')
  return {
    tiles: Array.isArray(options.tiles) ? options.tiles : [options.tiles],
    minzoom: options.minzoom ?? zooms.minzoom,
    maxzoom: options.maxzoom ?? zooms.maxzoom,
  }
}

function rasterStyle(palette: Palette, options: BasemapStyleOptions, name: string): StyleSpec {
  return {
    version: 8,
    name,
    sources: {
      [SOURCE_ID]: {
        type: 'raster',
        ...tileSource(options, { minzoom: 0, maxzoom: 19 }),
        tileSize: options.tileSize ?? 256,
        ...(options.attribution ? { attribution: options.attribution } : {}),
        ...(options.offlineCache ? { offlineCache: true } : {}),
      },
    },
    layers: [
      // Painted behind the tiles so a slow or missing tile shows the theme's
      // ground colour rather than a bright gap.
      { id: 'background', type: 'background', paint: { 'background-color': palette.background } },
      { id: 'basemap', type: 'raster', source: SOURCE_ID, paint: { 'raster-opacity': 1 } },
    ],
  }
}

function vectorStyle(palette: Palette, options: BasemapStyleOptions, name: string): StyleSpec {
  const label = labelName(options.language)
  const layer = { ...OPENMAPTILES, ...options.sourceLayers }

  return {
    version: 8,
    name,
    ...(options.glyphs ? { glyphs: options.glyphs } : {}),
    ...(options.sprite ? { sprite: options.sprite } : {}),
    sources: {
      [SOURCE_ID]: {
        type: 'vector',
        ...tileSource(options, { minzoom: 0, maxzoom: 14 }),
        ...(options.tileSize !== undefined ? { tileSize: options.tileSize } : {}),
        ...(options.attribution ? { attribution: options.attribution } : {}),
        ...(options.offlineCache ? { offlineCache: true } : {}),
      },
    },
    // Order is the whole game in a basemap: ground, areas, water, roads,
    // buildings, boundaries, labels. Anything out of order either buries a
    // feature or floats it over one it should sit under.
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: { 'background-color': palette.background },
      },
      {
        id: 'landcover',
        type: 'fill',
        source: SOURCE_ID,
        'source-layer': layer.landcover,
        paint: {
          'fill-color': [
            'match',
            ['get', 'class'],
            'ice',
            palette.ice ?? '#eef5fb',
            'rock',
            palette.rock ?? '#dbd8d0',
            'sand',
            palette.sand ?? '#f0e7d0',
            'wood',
            palette.wood ?? palette.green,
            palette.green,
          ],
          'fill-opacity': 0.85,
        },
      },
      {
        id: 'landuse',
        type: 'fill',
        source: SOURCE_ID,
        'source-layer': layer.landuse,
        paint: {
          'fill-color': [
            'match',
            ['get', 'class'],
            ['park', 'pitch', 'cemetery', 'recreation_ground', 'garden'],
            palette.green,
            palette.land,
          ],
        },
      },
      {
        id: 'water',
        type: 'fill',
        source: SOURCE_ID,
        'source-layer': layer.water,
        paint: {
          'fill-color': palette.water,
          ...(palette.waterOutline ? { 'fill-outline-color': palette.waterOutline } : {}),
        },
      },
      {
        id: 'waterway',
        type: 'line',
        source: SOURCE_ID,
        'source-layer': layer.waterway,
        minzoom: 8,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.waterway ?? palette.water,
          'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 8, 0.7, 12, 2.0, 15, 4.5, 18, 9.5],
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 8, 0, 9.5, 0.95],
        },
      },
      {
        id: 'road-path',
        type: 'line',
        source: SOURCE_ID,
        'source-layer': layer.transportation,
        minzoom: 14,
        filter: ['in', ['get', 'class'], ['literal', ['path', 'track']]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.path ?? palette.roadCasing,
          'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 14, 0.8, 17, 2.1, 19, 3.6],
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, 0.8],
          'line-dasharray': [2, 2],
        },
      },
      {
        id: 'road-rail',
        type: 'line',
        source: SOURCE_ID,
        'source-layer': layer.transportation,
        minzoom: 12,
        filter: ['==', ['get', 'class'], 'rail'],
        paint: {
          'line-color': palette.rail ?? palette.roadCasing,
          'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 0.7, 16, 1.8, 19, 3.4],
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 12, 0, 13.2, 0.85],
          'line-dasharray': [4, 3],
        },
      },
      // Separate casings for minor vs major/motorway classes with street-level
      // exponential growth so widths stay consistent across tile zoom swaps
      // instead of snapping skinnier on every level change.
      {
        id: 'road-minor-casing',
        type: 'line',
        source: SOURCE_ID,
        'source-layer': layer.transportation,
        minzoom: 11,
        filter: ['!', ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'path', 'track', 'rail', 'transit', 'ferry']]]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.roadCasing,
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0, 12, 0.75, 13.5, 1],
          'line-width': [
            'interpolate',
            ['exponential', 1.75],
            ['zoom'],
            11,
            1.4,
            14,
            4.2,
            16,
            11.5,
            18,
            32,
            20,
            88,
          ],
        },
      },
      {
        id: 'road-casing',
        type: 'line',
        source: SOURCE_ID,
        'source-layer': layer.transportation,
        minzoom: 6,
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.roadCasing,
          'line-width': [
            'interpolate',
            ['exponential', 1.7],
            ['zoom'],
            6,
            1.5,
            12,
            4.6,
            14,
            8.2,
            16,
            16.5,
            18,
            42,
            20,
            108,
          ],
        },
      },
      {
        id: 'road-minor',
        type: 'line',
        source: SOURCE_ID,
        'source-layer': layer.transportation,
        minzoom: 11,
        filter: ['!', ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'path', 'track', 'rail', 'transit', 'ferry']]]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.roadMinor,
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0, 12, 0.85, 13, 1],
          'line-width': ['interpolate', ['exponential', 1.75], ['zoom'], 11, 0.8, 14, 2.6, 16, 8.5, 18, 25.5, 20, 72],
        },
      },
      {
        id: 'road-major',
        type: 'line',
        source: SOURCE_ID,
        'source-layer': layer.transportation,
        minzoom: 6,
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.roadMajor,
          'line-width': ['interpolate', ['exponential', 1.7], ['zoom'], 6, 0.9, 12, 3, 14, 5.6, 16, 12.5, 18, 34, 20, 90],
        },
      },
      {
        id: 'road-motorway',
        type: 'line',
        source: SOURCE_ID,
        'source-layer': layer.transportation,
        minzoom: 6,
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': palette.motorway ?? palette.roadMajor,
          'line-width': ['interpolate', ['exponential', 1.7], ['zoom'], 6, 1.1, 12, 3.6, 14, 6.4, 16, 13.5, 18, 36, 20, 96],
        },
      },
      {
        // Flat 2D building footprints arrive first so city blocks read clearly
        // before 3D extrusions smoothly rise straight out of their bases.
        id: 'building-footprint',
        type: 'fill',
        source: SOURCE_ID,
        'source-layer': layer.building,
        minzoom: 12.5,
        paint: {
          'fill-color': palette.buildings,
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], 12.5, 0, 13.8, 0.55, 15.2, 0.72],
        },
      },
      {
        // 3D buildings, as in Apple Maps: extruded to their mapped height,
        // lit from the north-west, standing up as the map tilts. They fade and
        // rise smoothly out of their 2D footprints with the zoom.
        id: 'building',
        type: 'fill-extrusion',
        source: SOURCE_ID,
        'source-layer': layer.building,
        minzoom: 13.8,
        paint: {
          'fill-extrusion-color': palette.buildings,
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], ['get', 'height'], 8],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], ['get', 'min_height'], 0],
          'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 13.8, 0, 14.5, 0.96, 15.2, 1],
        },
      },
      {
        id: 'boundary',
        type: 'line',
        source: SOURCE_ID,
        'source-layer': layer.boundary,
        // Maritime boundaries are lines drawn on open water: a dashed rule
        // across the sea that marks nothing anyone can see.
        filter: ['all', ['<=', ['get', 'admin_level'], 4], ['!=', ['coalesce', ['get', 'maritime'], 0], 1]],
        paint: {
          'line-color': palette.boundary,
          'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.5, 10, 1.5],
          'line-dasharray': [3, 2],
        },
      },
      // Labels last. Later layers are placed first when labels compete for
      // space, so the order below is lowest priority first: a street name
      // gives way to a water name, which gives way to a neighbourhood, which
      // gives way to a city.
      {
        id: 'road-label',
        type: 'symbol',
        source: SOURCE_ID,
        'source-layer': layer.transportationName,
        minzoom: 12,
        // Names arrive by road class as the map zooms in — arterials first,
        // side streets only once there is room to read them — rather than
        // every street at once.
        filter: [
          'any',
          ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]],
          ['all', ['==', ['get', 'class'], 'tertiary'], ['>=', ['zoom'], 13]],
          ['>=', ['zoom'], 14],
        ],
        layout: {
          'text-field': label,
          'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10, 16, 12, 19, 14],
          'symbol-placement': 'line',
          'text-max-angle': 30,
          'symbol-spacing': 320,
          'text-padding': 4,
          // Bigger roads are named first, so an avenue keeps its label where
          // it meets a lane.
          'symbol-sort-key': ['match', ['get', 'class'], ['motorway', 'trunk'], 0, 'primary', 1, 'secondary', 2, 'tertiary', 3, 4],
        },
        paint: {
          'text-color': palette.labelMuted,
          'text-halo-color': palette.labelHalo,
          'text-halo-width': 1.5,
        },
      },
      {
        // Points of interest, as Apple Maps shows them: a round badge in the
        // category's colour, and the name beside it in the same colour. More
        // appear as the map zooms in, most important first.
        id: 'poi',
        type: 'symbol',
        source: SOURCE_ID,
        'source-layer': layer.poi,
        minzoom: 15,
        filter: [
          'all',
          ['has', 'name'],
          ['<=', ['coalesce', ['get', 'rank'], 99], ['step', ['zoom'], 6, 16, 12, 17, 25, 18, 99]],
          // Bus and tram stops are everywhere downtown and would bury
          // everything else; like Apple Maps, they wait until street level.
          // Stations stay.
          [
            'any',
            ['>=', ['zoom'], 18],
            [
              'all',
              ['!=', ['get', 'class'], 'bus'],
              ['!', ['in', ['coalesce', ['get', 'subclass'], ''], ['literal', ['bus_stop', 'tram_stop', 'halt', 'platform', 'stop_position']]]],
            ],
          ],
        ],
        layout: {
          'icon-image': ['concat', POI_ICON_PREFIX, poiCategoryExpression()],
          'text-field': label,
          'text-size': ['interpolate', ['linear'], ['zoom'], 15, 11, 18, 13],
          'text-anchor': 'left',
          'text-offset': [1.15, 0],
          'text-max-width': 8,
          'text-padding': 4,
          'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
        },
        paint: {
          'text-color': poiColorExpression(c => isDark(palette) ? c.textDark : c.textLight),
          'text-halo-color': palette.labelHalo,
          'text-halo-width': 1.5,
        },
      },
      {
        id: 'water-label',
        type: 'symbol',
        source: SOURCE_ID,
        'source-layer': layer.waterName,
        layout: {
          'text-field': label,
          'text-font': ['Italic'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 3, 11, 10, 13, 16, 15],
          'text-max-width': 7,
          'text-letter-spacing': 0.04,
        },
        paint: {
          'text-color': palette.waterLabel,
          'text-halo-color': palette.water,
          'text-halo-width': 1,
        },
      },
      {
        // Suburbs and neighbourhoods: small capitals, tracked out and grey,
        // so they label an area without competing with the streets inside it.
        id: 'place-minor',
        type: 'symbol',
        source: SOURCE_ID,
        'source-layer': layer.place,
        minzoom: 10,
        filter: ['in', ['get', 'class'], ['literal', ['suburb', 'quarter', 'neighbourhood', 'hamlet', 'isolated_dwelling', 'island']]],
        layout: {
          'text-field': label,
          'text-font': ['Semibold'],
          'text-transform': 'uppercase',
          'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10, 16, 12],
          'text-letter-spacing': 0.1,
          'text-max-width': 8,
          'text-padding': 6,
          'symbol-sort-key': ['coalesce', ['get', 'rank'], 20],
        },
        paint: {
          'text-color': palette.labelMinor,
          'text-halo-color': palette.labelHalo,
          'text-halo-width': 1.5,
        },
      },
      {
        id: 'place-label',
        type: 'symbol',
        source: SOURCE_ID,
        'source-layer': layer.place,
        filter: ['!', ['in', ['get', 'class'], ['literal', ['suburb', 'quarter', 'neighbourhood', 'hamlet', 'isolated_dwelling', 'island']]]],
        layout: {
          'text-field': label,
          'text-font': ['Semibold'],
          'text-size': [
            'interpolate',
            ['linear'],
            ['zoom'],
            4,
            ['match', ['get', 'class'], ['country', 'state'], 12, 'city', 12, 10],
            10,
            ['match', ['get', 'class'], ['country', 'state'], 15, 'city', 17, 'town', 14, 12],
            16,
            ['match', ['get', 'class'], 'city', 22, 'town', 18, 14],
          ],
          'text-max-width': 8,
          'text-padding': 8,
          // Lower OpenMapTiles rank is the more important place.
          'symbol-sort-key': ['coalesce', ['get', 'rank'], 20],
        },
        paint: {
          'text-color': palette.label,
          'text-halo-color': palette.labelHalo,
          'text-halo-width': 1.5,
        },
      },
    ] as StyleSpec['layers'],
  }
}

/** Whether a palette is for a dark map, judged by its ground. */
function isDark(palette: Palette): boolean {
  const hex = palette.background.replace('#', '')
  if (hex.length < 6)
    return false
  const [r, g, b] = [0, 2, 4].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.4
}

/**
 * Swaps in the caller's fonts. A label's face is read off the font the style
 * gave it: none is regular, `['Semibold']` and `['Italic']` are the others.
 */
function applyFonts(style: StyleSpec, fonts: BasemapFonts): StyleSpec {
  for (const layer of style.layers) {
    if (layer.type !== 'symbol')
      continue
    const layout = (layer.layout ??= {}) as { 'text-font'?: string[] }
    const current = layout['text-font']?.[0]
    const face = current === 'Semibold' ? fonts.semibold : current === 'Italic' ? fonts.italic : fonts.regular
    if (face)
      layout['text-font'] = [...face]
  }
  return style
}

/** A zoom ramp with every output scaled by `k`: `interpolate` must stay the top of a zoom expression. */
function scaleRamp(value: unknown, k: number): unknown {
  if (!Array.isArray(value) || value[0] !== 'interpolate')
    return typeof value === 'number' ? value * k : value
  return value.map((v, i) => i >= 3 && (i - 3) % 2 === 1 && typeof v === 'number' ? v * k : v)
}

/** Where a driver stops: fuel, charging, parking, a quick bite. */
const DRIVING_POIS = ['fuel', 'charging_station', 'parking', 'car_wash', 'car_repair', 'fast_food', 'toilets']

/** The Driving map: roads up, everything a driver does not stop for down. */
function applyDriving(style: StyleSpec, palette: Palette): StyleSpec {
  const dark = isDark(palette)
  for (const layer of style.layers as any[]) {
    if (layer.id === 'road-major' || layer.id === 'road-motorway' || layer.id === 'road-minor' || layer.id === 'road-casing' || layer.id === 'road-minor-casing') {
      layer.paint['line-width'] = scaleRamp(layer.paint['line-width'], layer.id === 'road-minor' || layer.id === 'road-minor-casing' ? 1.25 : 1.45)
      if (layer.id === 'road-major')
        layer.paint['line-color'] = dark ? '#8c6d2f' : '#f6c55d'
    }
    else if (layer.id === 'poi') {
      layer.minzoom = 16
      layer.filter = ['all', layer.filter, ['in', ['coalesce', ['get', 'subclass'], ['get', 'class']], ['literal', DRIVING_POIS]]]
    }
    else if (layer.id === 'building') {
      layer.paint['fill-extrusion-opacity'] = ['interpolate', ['linear'], ['zoom'], 13.8, 0, 15, 0.6]
    }
  }
  return style
}

/**
 * Delivery map: crisp architectural 2D buildings with subtle outlines, wide
 * zoom-scaled white corridors, bold uppercase street labels, and quiet
 * monochrome slate POI badges so delivery pins and callouts stay the hero.
 */
function applyDelivery(style: StyleSpec, palette: Palette): StyleSpec {
  const dark = isDark(palette)
  const buildingOutline = palette.buildingOutline ?? (dark ? '#2b3241' : '#d0d5df')
  const poiPrefix = dark ? POI_MUTED_DARK_PREFIX : POI_MUTED_PREFIX
  const poiText = dark ? '#9ca4b4' : '#4a505c'

  // Delivery draws outlined 2D buildings directly in the `building` layer; drop
  // the separate 3D-precursor footprint layer so buildings aren't painted twice.
  style.layers = style.layers.filter(l => l.id !== 'building-footprint')

  for (const layer of style.layers as any[]) {
    if (layer.id === 'road-minor-casing') {
      layer.paint['line-width'] = [
        'interpolate',
        ['exponential', 1.75],
        ['zoom'],
        11,
        1.5,
        14,
        5,
        16,
        13.5,
        17,
        22,
        19,
        44,
      ]
    }
    else if (layer.id === 'road-casing') {
      layer.paint['line-width'] = [
        'interpolate',
        ['exponential', 1.7],
        ['zoom'],
        6,
        1.5,
        12,
        4.5,
        15,
        12,
        17,
        26,
        19,
        50,
      ]
    }
    else if (layer.id === 'road-minor') {
      layer.paint['line-width'] = [
        'interpolate',
        ['exponential', 1.75],
        ['zoom'],
        11,
        0.8,
        14,
        3.5,
        16,
        11,
        17,
        18,
        19,
        36,
      ]
    }
    else if (layer.id === 'road-major' || layer.id === 'road-motorway') {
      layer.paint['line-width'] = [
        'interpolate',
        ['exponential', 1.7],
        ['zoom'],
        6,
        1.2,
        12,
        3.5,
        15,
        9.5,
        17,
        22,
        19,
        42,
      ]
    }
    else if (layer.id === 'building') {
      layer.type = 'fill'
      layer.minzoom = 13.5
      layer.paint = {
        'fill-color': palette.buildings,
        'fill-outline-color': buildingOutline,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 14.5, 1],
      }
    }
    else if (layer.id === 'road-label') {
      layer.layout['text-font'] = ['Semibold']
      layer.layout['text-transform'] = 'uppercase'
      layer.layout['text-letter-spacing'] = 0.05
      layer.layout['text-size'] = ['interpolate', ['linear'], ['zoom'], 12, 9.5, 15, 11, 17, 12.5, 19, 14]
      layer.layout['symbol-spacing'] = 260
      layer.paint['text-color'] = palette.labelMuted
      layer.paint['text-halo-width'] = 2
    }
    else if (layer.id === 'poi') {
      layer.minzoom = 15
      layer.layout['icon-image'] = ['concat', poiPrefix, poiCategoryExpression()]
      layer.layout['text-size'] = ['interpolate', ['linear'], ['zoom'], 15, 11, 18, 12.5]
      layer.layout['text-offset'] = [1.05, 0]
      layer.paint['text-color'] = poiText
      layer.paint['text-halo-width'] = 1.75
    }
  }
  return style
}

/** Build a full StyleSpec from any Palette and basemap options. */
export function buildBasemap(base: Palette, options: BasemapStyleOptions, name: string): StyleSpec {
  const palette: Palette = { ...base, ...options.palette }
  if (options.mode === 'raster')
    return rasterStyle(palette, options, name)
  let style = vectorStyle(palette, options, name)
  if (options.emphasis === 'driving')
    style = applyDriving(style, palette)
  else if (options.emphasis === 'delivery')
    style = applyDelivery(style, palette)
  return options.fonts ? applyFonts(style, options.fonts) : style
}

/** The dark basemap. Pair it with `theme: 'dark'` so the chrome matches. */
export function dark(options: BasemapStyleOptions): StyleSpec {
  return buildBasemap(DARK, options, options.name ?? 'ts-maps dark')
}

/** The light basemap. The default `theme: 'light'` chrome already matches. */
export function light(options: BasemapStyleOptions): StyleSpec {
  return buildBasemap(LIGHT, options, options.name ?? 'ts-maps light')
}

export interface DeliveryStyleOptions extends Omit<BasemapStyleOptions, 'emphasis'> {
  /** Default `'light'`. Pair `'dark'` with the map's `theme: 'dark'`. */
  theme?: 'light' | 'dark'
}

/**
 * Clean architectural delivery basemap (light or dark): crisp outlined 2D
 * buildings, wide white corridors, bold uppercase street names, and calm
 * monochrome POI badges designed to showcase pins and live status cards.
 */
export function delivery(options: DeliveryStyleOptions): StyleSpec {
  const { theme = 'light', ...basemap } = options
  const base = theme === 'dark' ? DELIVERY_DARK : DELIVERY_LIGHT
  return buildBasemap(base, { ...basemap, emphasis: 'delivery' }, basemap.name ?? `ts-maps delivery ${theme}`)
}
