// The two palettes the built-in styles are cut from.
//
// Light and dark share one layer skeleton (see `basemap.ts`) and differ only
// in this table, so a colour added to one is a compile error until it exists
// in the other. That is the whole point: the usual way a pair of themes drifts
// is one of them quietly gaining a layer the other never got.

export interface Palette {
  /** Ground beneath everything, including where no data has loaded. */
  background: string
  land: string
  /** Parks, grass, meadows. */
  green: string
  /** Forests and woods (deeper canopy shade than meadows). */
  wood?: string
  /** Glaciers and alpine snowfields. */
  ice?: string
  /** Exposed alpine rock and scree. */
  rock?: string
  /** Beaches and desert sand. */
  sand?: string
  water: string
  /** Optional shoreline casing drawn along rivers, lakes, and coasts for clear water separation. */
  waterOutline?: string
  /** Optional line colour for linear waterways (rivers, streams, canals); defaults to `water`. */
  waterway?: string
  /** Motorways and trunk roads — the widest, brightest class. */
  roadMajor: string
  /** Optional motorway/trunk accent colour (Apple Maps amber in light mode). */
  motorway?: string
  /** Everything else drivable. */
  roadMinor: string
  /** Outline drawn under a road so it separates from its surroundings. */
  roadCasing: string
  /** Pedestrian paths and hiking trails. */
  path?: string
  /** Rail tracks. */
  rail?: string
  buildings: string
  /** Optional architectural footprint outline (used by 2D delivery/clean maps). */
  buildingOutline?: string
  boundary: string
  /** Place and road label ink. */
  label: string
  /** Halo behind label ink, so text survives crossing a road or a park. */
  labelHalo: string
  /** Secondary labels — smaller places, road names. */
  labelMuted: string
  /** Neighbourhood and district names, set small in capitals. */
  labelMinor: string
  /** Seas, lakes, rivers. */
  waterLabel: string
}

/**
 * Dark palette, tuned for data on top.
 *
 * Roads sit close to the background rather than reading as bright lines: on a
 * dark incident or fleet map the overlay is the subject, and a road network at
 * high contrast competes with it. Water is desaturated navy rather than blue
 * for the same reason — it should read as "not land" without pulling the eye.
 */
export const DARK: Palette = {
  background: '#12141a',
  land: '#171a21',
  green: '#18251c',
  wood: '#142119',
  ice: '#283548',
  rock: '#212630',
  sand: '#26241d',
  water: '#16324d',
  waterOutline: '#244d73',
  waterway: '#1e4468',
  roadMajor: '#3a3f4b',
  motorway: '#474f61',
  roadMinor: '#282c35',
  roadCasing: '#0f1116',
  path: '#2e3440',
  rail: '#343b49',
  buildings: '#1d212a',
  boundary: '#2f3540',
  label: '#c8ccd4',
  labelHalo: '#0d0f13',
  labelMuted: '#8c93a1',
  labelMinor: '#7a8290',
  waterLabel: '#78aad6',
}

/**
 * Light palette, after the look of Apple Maps: warm paper ground, parks that
 * read as green and water that reads as blue, white roads lifted off the
 * ground by a soft casing, and near-black ink kept for the names that matter.
 */
export const LIGHT: Palette = {
  background: '#f5f3ee',
  land: '#f5f3ee',
  green: '#d4ebc4',
  wood: '#c4e2b1',
  ice: '#eef5fb',
  rock: '#dbd8d0',
  sand: '#f0e7d0',
  water: '#a9d3f5',
  waterOutline: '#84bae6',
  waterway: '#8ec4ef',
  roadMajor: '#ffffff',
  motorway: '#f7d88b',
  roadMinor: '#ffffff',
  roadCasing: '#dedad1',
  path: '#d2cdc2',
  rail: '#c2bdb2',
  buildings: '#e9e5dc',
  boundary: '#c9c3b8',
  label: '#1d1d1f',
  labelHalo: '#ffffff',
  labelMuted: '#6e6e73',
  labelMinor: '#86868b',
  waterLabel: '#3a78b8',
}

/**
 * Delivery light palette: crisp cool-grey architectural ground, bold white
 * corridors with clean casings, outlined building footprints, uppercase
 * street labels, and quiet monochrome POIs so pins and status cards lead.
 */
export const DELIVERY_LIGHT: Palette = {
  background: '#eff0f3',
  land: '#eaecf0',
  green: '#dce9dc',
  wood: '#d1e2d1',
  ice: '#edf2f7',
  rock: '#e0e2e7',
  sand: '#ece8dc',
  water: '#b9daf5',
  waterOutline: '#91c0e6',
  waterway: '#9ecbef',
  roadMajor: '#ffffff',
  motorway: '#ffffff',
  roadMinor: '#ffffff',
  roadCasing: '#d9dce3',
  path: '#d4d8e0',
  rail: '#c5cad4',
  buildings: '#e2e5ec',
  buildingOutline: '#d0d5df',
  boundary: '#cfd3dc',
  label: '#272a30',
  labelHalo: '#ffffff',
  labelMuted: '#3b3f47',
  labelMinor: '#6b707b',
  waterLabel: '#477cb2',
}

/**
 * Delivery dark palette: deep cool slate ground with crisp outlined buildings
 * and legible uppercase street names, tuned so pins and live status cards pop.
 */
export const DELIVERY_DARK: Palette = {
  background: '#14171d',
  land: '#181c24',
  green: '#18261f',
  wood: '#15221b',
  ice: '#253042',
  rock: '#222731',
  sand: '#25231e',
  water: '#173452',
  waterOutline: '#26507a',
  waterway: '#1f456b',
  roadMajor: '#343b49',
  motorway: '#3c4556',
  roadMinor: '#262b36',
  roadCasing: '#0c0e13',
  path: '#2b313e',
  rail: '#333b4a',
  buildings: '#1f242f',
  buildingOutline: '#2b3241',
  boundary: '#2e3542',
  label: '#d4d8e0',
  labelHalo: '#11141a',
  labelMuted: '#bcc3d0',
  labelMinor: '#838b99',
  waterLabel: '#7caad4',
}
