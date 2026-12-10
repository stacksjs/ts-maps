import { describe, expect, test } from 'bun:test'
import { defineTheme, fromSnazzyMaps, getTheme, listThemes, snazzyToPalette, styles, themes } from '../src/core-map'
import { validateStyle } from '../src/core-map/style-spec/validate'

const TILES = 'https://example.test/tiles/{z}/{x}/{y}.pbf'

function hexToRgb(hex: string): [number, number, number] {
  const c = hex.replace('#', '')
  const full = c.length === 3 ? c.split('').map(x => x + x).join('') : c
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ]
}

function colorDistance(a: string, b: string): number {
  const [r1, g1, b1] = hexToRgb(a)
  const [r2, g2, b2] = hexToRgb(b)
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2)
}

describe('ts-maps theming & Snazzy Maps presets', () => {
  test('ships 20 validated built-in and Snazzy Maps classic themes', () => {
    const all = listThemes()
    expect(all.length).toBeGreaterThanOrEqual(20)

    const snazzy = listThemes({ category: 'snazzy' })
    expect(snazzy.length).toBeGreaterThanOrEqual(8)
    expect(getTheme('midnight-commander')?.mode).toBe('dark')
    expect(getTheme('subtle-grayscale')?.mode).toBe('light')
    expect(getTheme('blue-water')?.mode).toBe('light')
    expect(getTheme('retro')?.mode).toBe('light')
    expect(getTheme('nord')?.mode).toBe('dark')

    for (const def of all) {
      const style = styles.theme(def.id, { tiles: TILES })
      expect(validateStyle(style)).toEqual([])
      const waterLayer = style.layers.find(l => l.id === 'water') as any
      const waterwayLayer = style.layers.find(l => l.id === 'waterway') as any
      expect(waterLayer.paint['fill-color']).toBe(def.palette.water)
      expect(waterLayer.paint['fill-outline-color']).toBe(def.palette.waterOutline)
      expect(waterwayLayer.paint['line-color']).toBe(def.palette.waterway)
    }
  })

  test('every theme keeps water clearly distinguishable from land and background', () => {
    for (const def of listThemes()) {
      expect(def.palette.waterOutline).toBeTruthy()
      expect(def.palette.waterway).toBeTruthy()
      // Euclidean RGB distance >= 24 guarantees water never blends invisibly into dark or light land.
      expect(colorDistance(def.palette.water, def.palette.land)).toBeGreaterThanOrEqual(24)
      expect(colorDistance(def.palette.water, def.palette.background)).toBeGreaterThanOrEqual(24)
    }
    // Dark theme specifically separates Thames/rivers cleanly from charcoal ground.
    expect(colorDistance(themes.dark.palette.water, themes.dark.palette.land)).toBeGreaterThanOrEqual(45)
  })

  test('defineTheme inherits missing tokens and derives shoreline/waterway accents automatically', () => {
    const custom = defineTheme({
      id: 'acme-midnight',
      name: 'Acme Midnight',
      extends: 'dark',
      palette: {
        water: '#154a73',
        roadMajor: '#4d7ea8',
      },
    })
    expect(custom.mode).toBe('dark')
    expect(custom.palette.water).toBe('#154a73')
    expect(custom.palette.waterOutline).toBeTruthy()
    expect(custom.palette.waterOutline).not.toBe(themes.dark.palette.waterOutline)
    expect(custom.palette.waterway).toBeTruthy()
    expect(custom.palette.background).toBe(themes.dark.palette.background)

    const spec = styles.theme(custom, { tiles: TILES })
    expect(validateStyle(spec)).toEqual([])
  })

  test('snazzyToPalette and fromSnazzyMaps import Snazzy Maps JSON cleanly', () => {
    const snazzyJson = [
      { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#193341' }] },
      { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: '#2c5a71' }] },
      { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: '#29768a' }] },
      { featureType: 'road.local', elementType: 'geometry.fill', stylers: [{ color: '#1c4257' }] },
      { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#1f4f46' }] },
      { featureType: 'all', elementType: 'labels.text.fill', stylers: [{ color: '#ffffff' }] },
      { featureType: 'all', elementType: 'labels.text.stroke', stylers: [{ color: '#1a3646' }] },
    ]
    const palette = snazzyToPalette(snazzyJson, 'dark')
    expect(palette.water).toBe('#193341')
    expect(palette.land).toBe('#2c5a71')
    expect(palette.motorway).toBe('#29768a')
    expect(palette.roadMinor).toBe('#1c4257')
    expect(palette.green).toBe('#1f4f46')
    expect(palette.label).toBe('#ffffff')

    const imported = fromSnazzyMaps(snazzyJson, { id: 'imported-night', name: 'Imported Night' })
    expect(imported.mode).toBe('dark')
    expect(imported.category).toBe('snazzy')
    expect(imported.palette.waterOutline).toBeTruthy()
    expect(validateStyle(styles.theme(imported, { tiles: TILES }))).toEqual([])
  })

  test('styles.mapshq accepts built-in theme slugs and custom ThemeDefinitions', () => {
    const nord = styles.mapshq({ key: 'mapshq_pk_test', theme: 'nord' })
    expect(validateStyle(nord)).toEqual([])
    expect(nord.name).toBe('MapsHQ nord')
    expect((nord.layers.find(l => l.id === 'water') as any).paint['fill-color']).toBe(themes.nord.palette.water)

    const custom = defineTheme({ id: 'coral', name: 'Coral', extends: 'light', palette: { water: '#4db6e5' } })
    const customSpec = styles.mapshq({ key: 'mapshq_pk_test', theme: custom })
    expect(validateStyle(customSpec)).toEqual([])
    expect((customSpec.layers.find(l => l.id === 'water') as any).paint['fill-color']).toBe('#4db6e5')
  })

  test('listThemes filters by mode, category, and search query', () => {
    expect(listThemes({ mode: 'dark' }).every(t => t.mode === 'dark')).toBe(true)
    expect(listThemes({ mode: 'light' }).every(t => t.mode === 'light')).toBe(true)
    expect(listThemes({ query: 'midnight' }).some(t => t.id === 'midnight-commander')).toBe(true)
  })
})
