// First-class theming for ts-maps: curated signature themes, popular
// Snazzy Maps classics, a 1-line `defineTheme()` builder, and a drop-in
// `snazzyToPalette()` / `fromSnazzyMaps()` converter for Google/Snazzy Maps JSON.

import type { Style as StyleSpec } from '../style-spec/types'
import type { BasemapStyleOptions } from './basemap'
import type { Palette } from './palette'
import { buildBasemap } from './basemap'
import { DARK, DELIVERY_DARK, DELIVERY_LIGHT, LIGHT } from './palette'

export type ThemeCategory = 'default' | 'minimal' | 'dark' | 'vibrant' | 'retro' | 'nature' | 'snazzy'

export interface ThemeDefinition {
  /** Stable URL-safe slug (e.g. `'midnight-commander'`, `'nord'`). */
  id: string
  /** Human-readable display name. */
  name: string
  /** Short description of the visual mood and best use cases. */
  description: string
  /** Base chrome mode (`'light' | 'dark'`). */
  mode: 'light' | 'dark'
  /** Discovery category. */
  category: ThemeCategory
  /** Optional attribution / inspiration credit (e.g. `'Snazzy Maps Classic'`). */
  inspiration?: string
  /** Full colour palette driving every layer in the basemap. */
  palette: Palette
  /** Optional basemap emphasis override. */
  emphasis?: 'explore' | 'driving' | 'delivery'
  /** Searchable tags. */
  tags?: string[]
}

export interface DefineThemeInput {
  id: string
  name: string
  description?: string
  /** Built-in theme ID or base mode to inherit missing tokens from. Default `'light'`. */
  extends?: BuiltinThemeId | ThemeDefinition | 'light' | 'dark'
  mode?: 'light' | 'dark'
  category?: ThemeCategory
  inspiration?: string
  emphasis?: 'explore' | 'driving' | 'delivery'
  tags?: string[]
  /** Override only the palette tokens you want to customise; the rest inherit cleanly. */
  palette: Partial<Palette>
}

/** A single rule in a Snazzy Maps / Google Maps style JSON array. */
export interface SnazzyStyleRule {
  featureType?: string
  elementType?: string
  stylers?: Array<Record<string, string | number | boolean>>
}

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean
  if (full.length < 6)
    return false
  const r = Number.parseInt(full.slice(0, 2), 16) / 255
  const g = Number.parseInt(full.slice(2, 4), 16) / 255
  const b = Number.parseInt(full.slice(4, 6), 16) / 255
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b))
    return false
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.42
}

/** Shift a `#rrggbb` colour lighter (`amount > 0`) or darker (`amount < 0`), in `[-1, 1]`. */
function shiftHex(hex: string, amount: number): string {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean
  if (full.length < 6)
    return hex
  const clamp = (n: number): number => Math.max(0, Math.min(255, Math.round(n)))
  const parts = [0, 2, 4].map((i) => {
    const v = Number.parseInt(full.slice(i, i + 2), 16)
    if (Number.isNaN(v))
      return 0
    return amount >= 0 ? clamp(v + (255 - v) * amount) : clamp(v * (1 + amount))
  })
  return `#${parts.map(v => v.toString(16).padStart(2, '0')).join('')}`
}

function derivePalette(base: Palette, overrides: Partial<Palette>): Palette {
  const merged: Palette = { ...base, ...overrides }
  // Automatically derive crisp shoreline & waterway accents whenever `water`
  // is customised without explicitly supplying `waterOutline` / `waterway`.
  if (overrides.water) {
    const darkWater = isDarkHex(overrides.water)
    if (!overrides.waterOutline)
      merged.waterOutline = shiftHex(overrides.water, darkWater ? 0.16 : -0.16)
    if (!overrides.waterway)
      merged.waterway = shiftHex(overrides.water, darkWater ? 0.08 : -0.09)
  }
  return merged
}

/**
 * Define a custom map theme from just the palette tokens you want to override.
 * Missing tokens inherit from `extends` (default `'light'`), and shoreline /
 * waterway accents are derived automatically when `palette.water` changes.
 */
export function defineTheme(input: DefineThemeInput): ThemeDefinition {
  const baseDef = typeof input.extends === 'string'
    ? (BUILTIN_THEMES as Record<string, ThemeDefinition>)[input.extends]
    : input.extends
  const basePalette = baseDef?.palette ?? (input.mode === 'dark' ? DARK : LIGHT)
  const palette = derivePalette(basePalette, input.palette)
  const mode = input.mode ?? (isDarkHex(palette.background) ? 'dark' : 'light')
  return {
    id: input.id,
    name: input.name,
    description: input.description ?? `${input.name} custom map theme.`,
    mode,
    category: input.category ?? (mode === 'dark' ? 'dark' : 'minimal'),
    ...(input.inspiration ? { inspiration: input.inspiration } : {}),
    palette,
    ...(input.emphasis ?? baseDef?.emphasis ? { emphasis: input.emphasis ?? baseDef?.emphasis } : {}),
    ...(input.tags ? { tags: input.tags } : {}),
  }
}

// ---------------------------------------------------------------------------
// Built-in signature & Snazzy Maps classic themes
// Every single theme maintains clear water + shoreline + waterway separation.
// ---------------------------------------------------------------------------

export type BuiltinThemeId
  = | 'light'
    | 'dark'
    | 'delivery-light'
    | 'delivery-dark'
    | 'nord'
    | 'oceanic'
    | 'emerald'
    | 'terracotta'
    | 'blueprint'
    | 'high-contrast'
    | 'subtle-grayscale'
    | 'midnight-commander'
    | 'ultra-light'
    | 'shades-of-grey'
    | 'pale-dawn'
    | 'blue-water'
    | 'apple-maps-esque'
    | 'blue-essence'
    | 'retro'
    | 'aubergine'

const BUILTIN_THEMES: Record<BuiltinThemeId, ThemeDefinition> = {
  light: {
    id: 'light',
    name: 'Light',
    description: 'Warm paper ground, crisp green parks, luminous sky-blue waterways, and Apple-inspired hierarchy.',
    mode: 'light',
    category: 'default',
    inspiration: 'ts-maps',
    palette: LIGHT,
    tags: ['default', 'light', 'clean', 'day'],
  },
  dark: {
    id: 'dark',
    name: 'Dark',
    description: 'Deep charcoal slate tuned for data overlays, with unmistakable slate-ocean waterways and crisp shoreline accents.',
    mode: 'dark',
    category: 'default',
    inspiration: 'ts-maps',
    palette: DARK,
    tags: ['default', 'dark', 'night', 'data'],
  },
  'delivery-light': {
    id: 'delivery-light',
    name: 'Delivery Light',
    description: 'Clean architectural light logistics basemap with wide white corridors, outlined 2D buildings, and clear waterways.',
    mode: 'light',
    category: 'default',
    inspiration: 'ts-maps',
    palette: DELIVERY_LIGHT,
    emphasis: 'delivery',
    tags: ['delivery', 'logistics', 'clean', 'light'],
  },
  'delivery-dark': {
    id: 'delivery-dark',
    name: 'Delivery Dark',
    description: 'Calm cool-slate logistics basemap with crisp outlined footprints, legible street names, and clear marine-blue rivers.',
    mode: 'dark',
    category: 'default',
    inspiration: 'ts-maps',
    palette: DELIVERY_DARK,
    emphasis: 'delivery',
    tags: ['delivery', 'logistics', 'dark'],
  },
  nord: {
    id: 'nord',
    name: 'Nord',
    description: 'Arctic polar-night slate paired with frosty fjord-blue rivers, muted pine parks, and soft snow labels.',
    mode: 'dark',
    category: 'dark',
    inspiration: 'ts-maps',
    palette: {
      background: '#242933',
      land: '#2e3440',
      green: '#2a3d36',
      wood: '#24352f',
      ice: '#3b485c',
      rock: '#353c4a',
      sand: '#3d3930',
      water: '#244866',
      waterOutline: '#3b6a91',
      waterway: '#2f5c82',
      roadMajor: '#4c566a',
      motorway: '#5e81ac',
      roadMinor: '#3b4252',
      roadCasing: '#1f242d',
      path: '#434c5e',
      rail: '#4c566a',
      buildings: '#373e4d',
      boundary: '#4c566a',
      label: '#eceff4',
      labelHalo: '#1f242d',
      labelMuted: '#b8c2d1',
      labelMinor: '#8f9bb0',
      waterLabel: '#88c0d0',
    },
    tags: ['nord', 'arctic', 'dark', 'blue', 'developer'],
  },
  oceanic: {
    id: 'oceanic',
    name: 'Oceanic',
    description: 'Deep nautical teal-navy cartography where rivers, harbors, and coastlines glow cleanly against dark marine stone.',
    mode: 'dark',
    category: 'vibrant',
    inspiration: 'ts-maps',
    palette: {
      background: '#0d1b24',
      land: '#12222d',
      green: '#14332d',
      wood: '#102a25',
      ice: '#224152',
      rock: '#1b2d3a',
      sand: '#252b27',
      water: '#0c4361',
      waterOutline: '#1a6a91',
      waterway: '#13577a',
      roadMajor: '#2d4d61',
      motorway: '#2c7da0',
      roadMinor: '#1c3545',
      roadCasing: '#09141c',
      path: '#243e4f',
      rail: '#2a4659',
      buildings: '#182c3a',
      boundary: '#284a5e',
      label: '#d9eef7',
      labelHalo: '#09141c',
      labelMuted: '#8eb5c9',
      labelMinor: '#6b93a8',
      waterLabel: '#61c3e8',
    },
    tags: ['ocean', 'teal', 'marine', 'dark', 'water'],
  },
  emerald: {
    id: 'emerald',
    name: 'Emerald Forest',
    description: 'Rich botanical dark-jade greens, warm moss parks, and deep cerulean waterways built for outdoor and trail maps.',
    mode: 'dark',
    category: 'nature',
    inspiration: 'ts-maps',
    palette: {
      background: '#111b17',
      land: '#16221d',
      green: '#1e382b',
      wood: '#172e22',
      ice: '#2d403d',
      rock: '#242e29',
      sand: '#2b2a21',
      water: '#123a4d',
      waterOutline: '#1f5c75',
      waterway: '#184b61',
      roadMajor: '#374d42',
      motorway: '#4b735c',
      roadMinor: '#24362d',
      roadCasing: '#0c1411',
      path: '#354f3f',
      rail: '#31453b',
      buildings: '#1d2c25',
      boundary: '#2e453a',
      label: '#d8ebe0',
      labelHalo: '#0c1411',
      labelMuted: '#93b3a2',
      labelMinor: '#739483',
      waterLabel: '#6bb8d9',
    },
    tags: ['forest', 'nature', 'emerald', 'dark', 'trails'],
  },
  terracotta: {
    id: 'terracotta',
    name: 'Terracotta',
    description: 'Warm Mediterranean sandstone and sun-baked clay roads contrasted with crisp azure rivers and olive parks.',
    mode: 'light',
    category: 'vibrant',
    inspiration: 'ts-maps',
    palette: {
      background: '#f5ece1',
      land: '#f2e6d8',
      green: '#d7e2c3',
      wood: '#c5d4ad',
      ice: '#edf3f5',
      rock: '#dfd3c3',
      sand: '#f0dec4',
      water: '#89c4e1',
      waterOutline: '#62a4c7',
      waterway: '#72b4d6',
      roadMajor: '#fffaf2',
      motorway: '#e3976b',
      roadMinor: '#fffdf9',
      roadCasing: '#d9c5b0',
      path: '#ccb7a1',
      rail: '#bfa993',
      buildings: '#e6d5c3',
      boundary: '#c9b199',
      label: '#3b2b22',
      labelHalo: '#faf3ea',
      labelMuted: '#735b4c',
      labelMinor: '#8f7565',
      waterLabel: '#2b6f94',
    },
    tags: ['warm', 'mediterranean', 'clay', 'light', 'editorial'],
  },
  blueprint: {
    id: 'blueprint',
    name: 'Blueprint',
    description: 'Technical architectural cyanotype map with electric cyan street vectors, crisp drafting lines, and deep Prussian water.',
    mode: 'dark',
    category: 'vibrant',
    inspiration: 'ts-maps',
    palette: {
      background: '#112c52',
      land: '#14335e',
      green: '#163d6b',
      wood: '#12355e',
      ice: '#22508a',
      rock: '#193e70',
      sand: '#193b69',
      water: '#07172e',
      waterOutline: '#3680cf',
      waterway: '#1e5aa1',
      roadMajor: '#5cb3ff',
      motorway: '#8fd0ff',
      roadMinor: '#2e6bad',
      roadCasing: '#0a1e3b',
      path: '#397dc4',
      rail: '#529be3',
      buildings: '#1b447a',
      boundary: '#4287cf',
      label: '#e3f2ff',
      labelHalo: '#081830',
      labelMuted: '#99c9f5',
      labelMinor: '#6ea8e0',
      waterLabel: '#78c2ff',
    },
    tags: ['blueprint', 'architectural', 'technical', 'blue', 'dark'],
  },
  'high-contrast': {
    id: 'high-contrast',
    name: 'High Contrast',
    description: 'Accessibility-first map with sharp ink labels, vivid cobalt water, amber highways, and zero ambiguous edges.',
    mode: 'light',
    category: 'minimal',
    inspiration: 'ts-maps',
    palette: {
      background: '#ffffff',
      land: '#fafafa',
      green: '#c5e8b7',
      wood: '#a8db95',
      ice: '#e8f4ff',
      rock: '#dcdcdc',
      sand: '#f5ebd1',
      water: '#5da9f6',
      waterOutline: '#2a7ad4',
      waterway: '#3d90eb',
      roadMajor: '#ffffff',
      motorway: '#ffbe3d',
      roadMinor: '#ffffff',
      roadCasing: '#7a7a80',
      path: '#8c8c94',
      rail: '#595960',
      buildings: '#dcdce0',
      boundary: '#525259',
      label: '#000000',
      labelHalo: '#ffffff',
      labelMuted: '#222226',
      labelMinor: '#38383d',
      waterLabel: '#0f4c94',
    },
    tags: ['accessibility', 'contrast', 'crisp', 'light'],
  },

  // -------------------------------------------------------------------------
  // Popular Snazzy Maps Classics (https://snazzymaps.com/)
  // -------------------------------------------------------------------------

  'subtle-grayscale': {
    id: 'subtle-grayscale',
    name: 'Subtle Grayscale',
    description: 'Whisper-soft editorial monochrome with cool silver-slate water and crisp charcoal typography.',
    mode: 'light',
    category: 'snazzy',
    inspiration: 'Snazzy Maps Classic',
    palette: {
      background: '#f4f4f4',
      land: '#f2f2f2',
      green: '#e5eae5',
      wood: '#dce3dc',
      ice: '#f0f4f7',
      rock: '#e4e4e4',
      sand: '#eeece6',
      water: '#c8d7e4',
      waterOutline: '#a5bccf',
      waterway: '#b2c7d9',
      roadMajor: '#ffffff',
      motorway: '#ffffff',
      roadMinor: '#ffffff',
      roadCasing: '#d9d9d9',
      path: '#d4d4d4',
      rail: '#c2c2c2',
      buildings: '#e5e5e5',
      boundary: '#cccccc',
      label: '#333333',
      labelHalo: '#ffffff',
      labelMuted: '#666666',
      labelMinor: '#888888',
      waterLabel: '#5a7894',
    },
    tags: ['snazzy', 'grayscale', 'minimal', 'light', 'monochrome'],
  },
  'midnight-commander': {
    id: 'midnight-commander',
    name: 'Midnight Commander',
    description: 'Deep indigo night canvas with electric marine-blue rivers, cool steel roads, and luminous labels.',
    mode: 'dark',
    category: 'snazzy',
    inspiration: 'Snazzy Maps Classic',
    palette: {
      background: '#081b2e',
      land: '#0b2239',
      green: '#0d2e38',
      wood: '#0a2630',
      ice: '#183d5e',
      rock: '#122c47',
      sand: '#182b3b',
      water: '#154d75',
      waterOutline: '#2774ab',
      waterway: '#1e6291',
      roadMajor: '#24527a',
      motorway: '#2f6da3',
      roadMinor: '#153654',
      roadCasing: '#061524',
      path: '#1b4061',
      rail: '#20496e',
      buildings: '#102d4a',
      boundary: '#23517a',
      label: '#d9ecff',
      labelHalo: '#061321',
      labelMuted: '#89b4db',
      labelMinor: '#6693bd',
      waterLabel: '#78c6ff',
    },
    tags: ['snazzy', 'midnight', 'indigo', 'dark', 'blue'],
  },
  'ultra-light': {
    id: 'ultra-light',
    name: 'Ultra Light',
    description: 'Airy snow-white canvas with soft ice-blue waterways, delicate hairlines, and understated labels.',
    mode: 'light',
    category: 'snazzy',
    inspiration: 'Snazzy Maps Classic',
    palette: {
      background: '#f7f8f9',
      land: '#f5f6f7',
      green: '#e8f0e8',
      wood: '#dde8dd',
      ice: '#f2f7fb',
      rock: '#e8eaed',
      sand: '#f2efe6',
      water: '#cfe3f5',
      waterOutline: '#a9cbe8',
      waterway: '#b7d4ee',
      roadMajor: '#ffffff',
      motorway: '#ffffff',
      roadMinor: '#ffffff',
      roadCasing: '#e1e4e8',
      path: '#dcdfe3',
      rail: '#cfd3d9',
      buildings: '#eceef1',
      boundary: '#d6dae0',
      label: '#3b4048',
      labelHalo: '#ffffff',
      labelMuted: '#737982',
      labelMinor: '#969ca6',
      waterLabel: '#5b8ab8',
    },
    tags: ['snazzy', 'ultra-light', 'white', 'minimal', 'light'],
  },
  'shades-of-grey': {
    id: 'shades-of-grey',
    name: 'Shades of Grey',
    description: 'Dramatic matte graphite monochrome with subtle steel-blue water separation and crisp silver text.',
    mode: 'dark',
    category: 'snazzy',
    inspiration: 'Snazzy Maps Classic',
    palette: {
      background: '#161616',
      land: '#1c1c1c',
      green: '#212622',
      wood: '#1c211d',
      ice: '#2c3238',
      rock: '#242424',
      sand: '#262420',
      water: '#1e3040',
      waterOutline: '#314b63',
      waterway: '#273e52',
      roadMajor: '#3a3a3a',
      motorway: '#4a4a4a',
      roadMinor: '#2b2b2b',
      roadCasing: '#0f0f0f',
      path: '#303030',
      rail: '#383838',
      buildings: '#232323',
      boundary: '#383838',
      label: '#d4d4d4',
      labelHalo: '#0d0d0d',
      labelMuted: '#999999',
      labelMinor: '#7a7a7a',
      waterLabel: '#7aa0bf',
    },
    tags: ['snazzy', 'grey', 'monochrome', 'dark', 'minimal'],
  },
  'pale-dawn': {
    id: 'pale-dawn',
    name: 'Pale Dawn',
    description: 'Warm morning cream, soft blush highways, gentle sage parks, and serene powder-blue rivers.',
    mode: 'light',
    category: 'snazzy',
    inspiration: 'Snazzy Maps Classic',
    palette: {
      background: '#f7f3ea',
      land: '#f5efe4',
      green: '#dce8cf',
      wood: '#cddcb9',
      ice: '#eff5fa',
      rock: '#e3dcd0',
      sand: '#f3e7cf',
      water: '#a5cfe8',
      waterOutline: '#7fb5d6',
      waterway: '#8ec0de',
      roadMajor: '#fffcf7',
      motorway: '#f5c29b',
      roadMinor: '#ffffff',
      roadCasing: '#dfd4c3',
      path: '#d4c8b6',
      rail: '#c4b8a6',
      buildings: '#eae1d3',
      boundary: '#cfc2af',
      label: '#453e38',
      labelHalo: '#fcf9f2',
      labelMuted: '#7a7066',
      labelMinor: '#968b80',
      waterLabel: '#437da3',
    },
    tags: ['snazzy', 'pastel', 'warm', 'dawn', 'light'],
  },
  'blue-water': {
    id: 'blue-water',
    name: 'Blue Water',
    description: 'Ultra-clean alabaster streets paired with bold, unmistakable Mediterranean-blue rivers, lakes, and seas.',
    mode: 'light',
    category: 'snazzy',
    inspiration: 'Snazzy Maps Classic',
    palette: {
      background: '#f4f6f8',
      land: '#f2f4f6',
      green: '#dcedd8',
      wood: '#cbe3c5',
      ice: '#eaf4fc',
      rock: '#e2e5e8',
      sand: '#efe9d8',
      water: '#46bcec',
      waterOutline: '#249ad1',
      waterway: '#31ade3',
      roadMajor: '#ffffff',
      motorway: '#ffffff',
      roadMinor: '#ffffff',
      roadCasing: '#d9dfe5',
      path: '#d2d8de',
      rail: '#c2c8cf',
      buildings: '#e5e9ed',
      boundary: '#ccd2d9',
      label: '#2b323b',
      labelHalo: '#ffffff',
      labelMuted: '#636c78',
      labelMinor: '#838c99',
      waterLabel: '#0f5c82',
    },
    tags: ['snazzy', 'blue', 'water', 'vibrant', 'light'],
  },
  'apple-maps-esque': {
    id: 'apple-maps-esque',
    name: 'Apple Maps-esque',
    description: 'Soft ivory land, fresh mint parks, clear cerulean water, and warm butter-amber motorways.',
    mode: 'light',
    category: 'snazzy',
    inspiration: 'Snazzy Maps Classic',
    palette: {
      background: '#f4f2ec',
      land: '#f2f0e9',
      green: '#c9e8bd',
      wood: '#b5dc9f',
      ice: '#ecf5fc',
      rock: '#dedbd2',
      sand: '#f2e8cd',
      water: '#9ed2f7',
      waterOutline: '#73b5e6',
      waterway: '#84c2f0',
      roadMajor: '#ffffff',
      motorway: '#f9d478',
      roadMinor: '#ffffff',
      roadCasing: '#d9d4c7',
      path: '#cdc8ba',
      rail: '#bdb8aa',
      buildings: '#e6e2d8',
      boundary: '#c7c1b4',
      label: '#1f2328',
      labelHalo: '#ffffff',
      labelMuted: '#636870',
      labelMinor: '#82878f',
      waterLabel: '#2f72b5',
    },
    tags: ['snazzy', 'apple', 'classic', 'light'],
  },
  'blue-essence': {
    id: 'blue-essence',
    name: 'Blue Essence',
    description: 'Airy cool-white streets with tranquil periwinkle rivers and soft sky-tinted minimalist detail.',
    mode: 'light',
    category: 'snazzy',
    inspiration: 'Snazzy Maps Classic',
    palette: {
      background: '#f3f6fb',
      land: '#eef2f9',
      green: '#d8ece4',
      wood: '#c6e2d7',
      ice: '#e8f2fc',
      rock: '#dce3ee',
      sand: '#ece9df',
      water: '#76b5e8',
      waterOutline: '#5196cf',
      waterway: '#60a4dc',
      roadMajor: '#ffffff',
      motorway: '#ffffff',
      roadMinor: '#fbfdff',
      roadCasing: '#d1dce8',
      path: '#c8d4e3',
      rail: '#b6c4d6',
      buildings: '#dfe7f2',
      boundary: '#c2cfe0',
      label: '#27364a',
      labelHalo: '#ffffff',
      labelMuted: '#5e718a',
      labelMinor: '#7f93ad',
      waterLabel: '#225e94',
    },
    tags: ['snazzy', 'blue', 'calm', 'minimal', 'light'],
  },
  retro: {
    id: 'retro',
    name: 'Retro Atlas',
    description: 'Classic vintage road-atlas parchment with sage greenwoods, burnt-ochre highways, and slate-teal rivers.',
    mode: 'light',
    category: 'retro',
    inspiration: 'Snazzy Maps Classic',
    palette: {
      background: '#ebe3cd',
      land: '#ebe3cd',
      green: '#c9d7a7',
      wood: '#b5c78f',
      ice: '#e8efeb',
      rock: '#d6ccb4',
      sand: '#e8d7ae',
      water: '#9ec4bf',
      waterOutline: '#73a39d',
      waterway: '#84b2ac',
      roadMajor: '#f8f0dc',
      motorway: '#df9c5f',
      roadMinor: '#fdf7e7',
      roadCasing: '#cfc2a3',
      path: '#c4b697',
      rail: '#b3a384',
      buildings: '#dfd4b8',
      boundary: '#b8a88a',
      label: '#4a3d2e',
      labelHalo: '#f5eedc',
      labelMuted: '#756450',
      labelMinor: '#8f7d67',
      waterLabel: '#3d6e68',
    },
    tags: ['snazzy', 'retro', 'vintage', 'atlas', 'light'],
  },
  aubergine: {
    id: 'aubergine',
    name: 'Aubergine',
    description: 'Rich twilight plum-indigo night style with luminous sapphire-blue waterways and soft lavender road hierarchy.',
    mode: 'dark',
    category: 'snazzy',
    inspiration: 'Snazzy Maps Classic',
    palette: {
      background: '#1b1a2e',
      land: '#222138',
      green: '#1e3236',
      wood: '#18292d',
      ice: '#2d3757',
      rock: '#2a2942',
      sand: '#302c3d',
      water: '#153a63',
      waterOutline: '#2a5f99',
      waterway: '#1e4e82',
      roadMajor: '#4a436e',
      motorway: '#665b94',
      roadMinor: '#332f50',
      roadCasing: '#141324',
      path: '#3c375c',
      rail: '#47416b',
      buildings: '#2a2845',
      boundary: '#4a436e',
      label: '#e2dff2',
      labelHalo: '#141324',
      labelMuted: '#a59ec4',
      labelMinor: '#847da6',
      waterLabel: '#7ab8f5',
    },
    tags: ['snazzy', 'aubergine', 'purple', 'dark', 'night'],
  },
}

/** All built-in signature and Snazzy Maps classic themes, keyed by slug. */
export const themes: Readonly<Record<BuiltinThemeId, ThemeDefinition>> = BUILTIN_THEMES

/** Look up a built-in theme by slug (case-insensitive). */
export function getTheme(id: string): ThemeDefinition | undefined {
  const key = id.trim().toLowerCase()
  return (BUILTIN_THEMES as Record<string, ThemeDefinition>)[key]
}

/** List built-in themes, optionally filtered by mode, category, or search text. */
export function listThemes(filter?: { mode?: 'light' | 'dark', category?: ThemeCategory, query?: string }): ThemeDefinition[] {
  let list = Object.values(BUILTIN_THEMES) as ThemeDefinition[]
  if (filter?.mode)
    list = list.filter(t => t.mode === filter.mode)
  if (filter?.category)
    list = list.filter(t => t.category === filter.category)
  if (filter?.query) {
    const q = filter.query.trim().toLowerCase()
    if (q) {
      list = list.filter(t =>
        t.id.includes(q)
        || t.name.toLowerCase().includes(q)
        || t.description.toLowerCase().includes(q)
        || (t.tags ?? []).some(tag => tag.includes(q)),
      )
    }
  }
  return list
}

/**
 * Resolve a theme slug or custom `ThemeDefinition` into a full `StyleSpec`.
 *
 * ```ts
 * const style = styles.theme('midnight-commander', { tiles })
 * const custom = styles.theme(defineTheme({ id: 'ocean', name: 'Ocean', extends: 'dark', palette: { water: '#14426b' } }), { tiles })
 * ```
 */
export function theme(idOrDef: BuiltinThemeId | ThemeDefinition | string, options: BasemapStyleOptions): StyleSpec {
  const def = typeof idOrDef === 'string' ? (getTheme(idOrDef) ?? BUILTIN_THEMES.light) : idOrDef
  const emphasis = options.emphasis ?? def.emphasis
  return buildBasemap(def.palette, { ...options, ...(emphasis ? { emphasis } : {}) }, options.name ?? `ts-maps ${def.name}`)
}

// ---------------------------------------------------------------------------
// Snazzy Maps / Google Maps JSON importer
// ---------------------------------------------------------------------------

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

function extractStylerColor(stylers: Array<Record<string, string | number | boolean>> | undefined): { color?: string, lightness?: number } {
  if (!Array.isArray(stylers))
    return {}
  let color: string | undefined
  let lightness: number | undefined
  for (let i = 0; i < stylers.length; i++) {
    const s = stylers[i]!
    const c = s.color
    if (typeof c === 'string') {
      const trimmed = c.trim()
      if (HEX_COLOR_RE.test(trimmed))
        color = trimmed
    }
    else if (!color && typeof s.hue === 'string') {
      const trimmed = s.hue.trim()
      if (HEX_COLOR_RE.test(trimmed))
        color = trimmed
    }
    if (typeof s.lightness === 'number' && Number.isFinite(s.lightness))
      lightness = s.lightness
  }
  return { color, lightness }
}

/**
 * Convert a Snazzy Maps / Google Maps JSON style array into a `ts-maps`
 * `Partial<Palette>` ready for `defineTheme()` or `styles.theme()`.
 */
export function snazzyToPalette(rules: SnazzyStyleRule[], base: 'light' | 'dark' = 'light'): Partial<Palette> {
  if (!Array.isArray(rules))
    return {}
  const basePalette = base === 'dark' ? DARK : LIGHT
  const out: Partial<Palette> = {}

  const applyColor = (key: keyof Palette, raw: { color?: string, lightness?: number }): void => {
    if (raw.color)
      out[key] = raw.color
    else if (raw.lightness !== undefined)
      out[key] = shiftHex(basePalette[key] ?? basePalette.background, Math.max(-0.85, Math.min(0.85, raw.lightness / 100)))
  }

  for (const rule of rules) {
    if (!rule || typeof rule !== 'object')
      continue
    const ft = (rule.featureType ?? 'all').toLowerCase()
    const et = (rule.elementType ?? 'all').toLowerCase()
    const styler = extractStylerColor(rule.stylers)
    if (!styler.color && styler.lightness === undefined)
      continue

    const isFill = et === 'all' || et === 'geometry' || et === 'geometry.fill'
    const isStroke = et === 'geometry.stroke'
    const isTextFill = et === 'labels' || et === 'labels.text' || et === 'labels.text.fill'
    const isTextStroke = et === 'labels.text.stroke'

    if (ft === 'all') {
      if (isTextFill && !out.label)
        applyColor('label', styler)
      if (isTextStroke && !out.labelHalo)
        applyColor('labelHalo', styler)
    }
    else if (ft === 'water') {
      if (isFill)
        applyColor('water', styler)
      if (isStroke)
        applyColor('waterOutline', styler)
      if (isTextFill)
        applyColor('waterLabel', styler)
    }
    else if (ft === 'landscape' || ft === 'landscape.natural' || ft === 'landscape.natural.landcover') {
      if (isFill) {
        applyColor('background', styler)
        applyColor('land', styler)
      }
    }
    else if (ft === 'landscape.man_made') {
      if (isFill)
        applyColor('buildings', styler)
    }
    else if (ft === 'poi.park' || ft === 'poi.park.geometry' || ft === 'landscape.natural.terrain') {
      if (isFill) {
        applyColor('green', styler)
        if (!out.wood && styler.color)
          out.wood = shiftHex(styler.color, -0.08)
      }
    }
    else if (ft === 'road.highway' || ft === 'road.highway.controlled_access') {
      if (isFill) {
        applyColor('motorway', styler)
        if (!out.roadMajor)
          applyColor('roadMajor', styler)
      }
      if (isStroke && !out.roadCasing)
        applyColor('roadCasing', styler)
    }
    else if (ft === 'road.arterial') {
      if (isFill)
        applyColor('roadMajor', styler)
      if (isStroke && !out.roadCasing)
        applyColor('roadCasing', styler)
    }
    else if (ft === 'road.local') {
      if (isFill)
        applyColor('roadMinor', styler)
      if (isStroke && !out.roadCasing)
        applyColor('roadCasing', styler)
    }
    else if (ft === 'road') {
      if (isFill) {
        if (!out.roadMinor)
          applyColor('roadMinor', styler)
        if (!out.roadMajor)
          applyColor('roadMajor', styler)
      }
      if (isStroke)
        applyColor('roadCasing', styler)
      if (isTextFill)
        applyColor('labelMuted', styler)
    }
    else if (ft === 'transit' || ft === 'transit.line') {
      if (isFill || isStroke)
        applyColor('rail', styler)
    }
    else if (ft === 'administrative' || ft.startsWith('administrative.')) {
      if (isStroke)
        applyColor('boundary', styler)
      if (isTextFill) {
        if (ft === 'administrative.neighborhood' || ft === 'administrative.locality')
          applyColor('labelMinor', styler)
        else
          applyColor('label', styler)
      }
      if (isTextStroke)
        applyColor('labelHalo', styler)
    }
  }

  // Keep buildings subtly distinct from land when the Snazzy JSON didn't specify man_made.
  if (out.land && !out.buildings) {
    const dark = isDarkHex(out.land)
    out.buildings = shiftHex(out.land, dark ? 0.08 : -0.06)
  }
  return out
}

/**
 * Turn any Snazzy Maps JSON array directly into a full `ThemeDefinition`.
 */
export function fromSnazzyMaps(
  rules: SnazzyStyleRule[],
  meta: { id: string, name: string, description?: string, inspiration?: string, tags?: string[] },
): ThemeDefinition {
  const probe = snazzyToPalette(rules, 'light')
  const mode: 'light' | 'dark' = probe.background ? (isDarkHex(probe.background) ? 'dark' : 'light') : 'light'
  const palette = mode === 'light' ? probe : snazzyToPalette(rules, 'dark')
  return defineTheme({
    id: meta.id,
    name: meta.name,
    description: meta.description ?? `Imported from Snazzy Maps.`,
    extends: mode,
    mode,
    category: 'snazzy',
    inspiration: meta.inspiration ?? 'Snazzy Maps',
    tags: meta.tags ?? ['snazzy', mode],
    palette,
  })
}
