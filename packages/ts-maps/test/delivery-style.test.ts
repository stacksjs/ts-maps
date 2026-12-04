import { describe, expect, test } from 'bun:test'
import { CalloutIcon, calloutIcon, control, Map, PinIcon, pinIcon, RecenterControl, styles } from '../src/core-map'
import { validateStyle } from '../src/core-map/style-spec/validate'
import { IconAtlas } from '../src/core-map/symbols/IconAtlas'
import { builtinIcon, POI_MUTED_DARK_PREFIX, POI_MUTED_PREFIX } from '../src/core-map/symbols/poiIcons'

const TILES = 'https://example.test/tiles/{z}/{x}/{y}.pbf'

function makeMap(options: Record<string, unknown> = {}): Map {
  const container = document.createElement('div')
  container.style.width = '400px'
  container.style.height = '400px'
  document.body.appendChild(container)
  return new Map(container, { zoomAnimation: false, ...options })
}

describe('delivery basemap preset', () => {
  test('light and dark delivery styles validate and share one layer skeleton', () => {
    const light = styles.delivery({ tiles: TILES, theme: 'light' })
    const dark = styles.delivery({ tiles: TILES, theme: 'dark' })

    expect(validateStyle(light)).toEqual([])
    expect(validateStyle(dark)).toEqual([])
    expect(light.layers.map(l => l.id)).toEqual(dark.layers.map(l => l.id))
  })

  test('emphasis: delivery works on styles.light and styles.dark too', () => {
    expect(validateStyle(styles.light({ tiles: TILES, emphasis: 'delivery' }))).toEqual([])
    expect(validateStyle(styles.dark({ tiles: TILES, emphasis: 'delivery' }))).toEqual([])
  })

  test('uses outlined 2D buildings, uppercase street labels, and muted POI badges', () => {
    const light = styles.delivery({ tiles: TILES })
    const dark = styles.delivery({ tiles: TILES, theme: 'dark' })

    const building = light.layers.find(l => l.id === 'building') as any
    expect(building.type).toBe('fill')
    expect(building.paint['fill-color']).toBe(styles.DELIVERY_LIGHT.buildings)
    expect(building.paint['fill-outline-color']).toBe(styles.DELIVERY_LIGHT.buildingOutline)

    const roadLabel = light.layers.find(l => l.id === 'road-label') as any
    expect(roadLabel.layout['text-transform']).toBe('uppercase')
    expect(roadLabel.layout['text-font']).toEqual(['Semibold'])

    const lightPoi = light.layers.find(l => l.id === 'poi') as any
    const darkPoi = dark.layers.find(l => l.id === 'poi') as any
    expect(JSON.stringify(lightPoi.layout['icon-image'])).toContain(POI_MUTED_PREFIX)
    expect(JSON.stringify(darkPoi.layout['icon-image'])).toContain(POI_MUTED_DARK_PREFIX)
  })

  test('forwards tileSize onto vector sources when specified', () => {
    const style = styles.delivery({ tiles: TILES, tileSize: 256, maxzoom: 14 })
    const source = style.sources.basemap as any
    expect(source.tileSize).toBe(256)
    expect(source.maxzoom).toBe(14)
  })

  test('builtinIcon draws muted POI badges alongside standard badges', () => {
    const atlas = new IconAtlas()
    const lightMuted = builtinIcon(atlas, `${POI_MUTED_PREFIX}food`)
    const darkMuted = builtinIcon(atlas, `${POI_MUTED_DARK_PREFIX}food`)
    // In happy-dom without a 2D canvas context, drawPoiIcon returns null; if
    // canvas exists, both entries are registered under their distinct ids.
    if (lightMuted) {
      expect(lightMuted.id).toBe(`${POI_MUTED_PREFIX}food`)
      expect(darkMuted?.id).toBe(`${POI_MUTED_DARK_PREFIX}food`)
    }
    else {
      expect(lightMuted).toBeUndefined()
    }
  })
})

describe('delivery markers and recenter control', () => {
  test('pinIcon supports stem pin and compact target dot variants', () => {
    const pin = pinIcon()
    expect(pin).toBeInstanceOf(PinIcon)
    const pinEl = pin.createIcon()
    expect(pinEl.className).toContain('tsmap-pin-icon-pin')
    expect(pinEl.innerHTML).toContain('tsmap-pin-head')
    expect(pinEl.innerHTML).toContain('tsmap-pin-stem')

    const dot = pinIcon({ variant: 'dot', color: '#111111', coreColor: '#ffffff' })
    const dotEl = dot.createIcon()
    expect(dotEl.className).toContain('tsmap-pin-icon-dot')
    expect(dotEl.innerHTML).toContain('tsmap-pin-dot')
    expect(dotEl.innerHTML).toContain('--tsmap-pin-bg:#111111')
  })

  test('calloutIcon escapes text and anchors a card over the pin', () => {
    const icon = calloutIcon({
      title: 'Ban Ban <Burger>',
      subtitle: 'Preparing & packing',
      iconHtml: '<span class="pot"></span>',
      placement: 'top-left',
    })
    expect(icon).toBeInstanceOf(CalloutIcon)
    const el = icon.createIcon()
    expect(el.className).toContain('tsmap-callout-icon')
    expect(el.innerHTML).toContain('tsmap-callout-top-left')
    expect(el.innerHTML).toContain('Ban Ban &lt;Burger&gt;')
    expect(el.innerHTML).toContain('Preparing &amp; packing')
    expect(el.innerHTML).toContain('<span class="pot"></span>')
    expect(el.innerHTML).toContain('tsmap-pin-dot')
  })

  test('RecenterControl renders a circular crosshair button and fires callbacks', () => {
    const map = makeMap()
    let clicked = 0
    let fired = 0
    map.on('recenter', () => { fired += 1 })

    const recenter = control.recenter({
      position: 'bottomright',
      title: 'Recenter delivery',
      onClick: () => { clicked += 1 },
    })
    expect(recenter).toBeInstanceOf(RecenterControl)
    recenter.addTo(map)

    const button = map.getContainer().querySelector('.tsmap-control-recenter-button') as HTMLElement | null
    expect(button).not.toBeNull()
    expect(button?.getAttribute('aria-label')).toBe('Recenter delivery')
    expect(button?.parentElement?.className).toContain('tsmap-control-recenter-circle')

    button?.click()
    expect(clicked).toBe(1)
    expect(fired).toBe(1)

    map.remove()
  })
})
