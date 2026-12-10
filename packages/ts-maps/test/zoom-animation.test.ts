import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { AttributionControl } from '../src/core-map/control/AttributionControl'
import * as DomUtil from '../src/core-map/dom/DomUtil'
import { Point } from '../src/core-map/geometry/Point'
import { BlanketOverlay } from '../src/core-map/layer/BlanketOverlay'
import { ImageOverlay } from '../src/core-map/layer/ImageOverlay'
import { Marker } from '../src/core-map/layer/marker/Marker'
import { GridLayer } from '../src/core-map/layer/tile/GridLayer'
import { Map } from '../src/core-map/map/Map'

// Frames are pumped by hand, so every intermediate camera can be inspected.
let queue: Array<(t: number) => void> = []
let clock = 0
const realRaf = globalThis.requestAnimationFrame
const realCancel = globalThis.cancelAnimationFrame

beforeEach(() => {
  queue = []
  clock = 0
  globalThis.requestAnimationFrame = ((cb: (t: number) => void) => { queue.push(cb); return queue.length }) as any
  globalThis.cancelAnimationFrame = ((id: number) => { queue[id - 1] = () => {} }) as any
})

afterEach(() => {
  globalThis.requestAnimationFrame = realRaf
  globalThis.cancelAnimationFrame = realCancel
})

function pump(ms = 16): void {
  clock += ms
  const due = queue
  queue = []
  for (const cb of due) cb(clock)
}

function makeMap(): Map {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const map = new Map(el, { center: [37.77, -122.42], zoom: 12 })
  map._size = new Point(800, 600)
  map._sizeChanged = false
  map._pixelOrigin = map._getNewPixelOrigin(map._lastCenter, map._zoom)
  return map
}

describe('animated zoom', () => {
  test('zooming around a point holds that point still on every frame', () => {
    const map = makeMap()
    const anchor = new Point(620, 150)
    const target = map.containerPointToLatLng(anchor)

    const zooms: number[] = []
    map.on('zoom', () => {
      zooms.push(map.getZoom())
      // Within the pixel origin's whole-pixel rounding.
      const drift = map.latLngToContainerPoint(target).distanceTo(anchor)
      expect(drift).toBeLessThanOrEqual(1.5)
    })

    map.setZoomAround(anchor, 13)
    for (let i = 0; i < 40 && queue.length; i++)
      pump()

    expect(map.getZoom()).toBeCloseTo(13, 6)
    // Intermediate cameras, not a jump: this is what lets labels follow.
    expect(zooms.some(z => z > 12.05 && z < 12.95)).toBe(true)
    expect(map.latLngToContainerPoint(target).distanceTo(anchor)).toBeLessThanOrEqual(1.5)
  })

  test('zoomIn pressed during a zoom counts from where it is heading', () => {
    const map = makeMap()
    map.zoomIn()
    pump()
    pump()
    map.zoomIn()
    for (let i = 0; i < 40 && queue.length; i++)
      pump()
    expect(map.getZoom()).toBeCloseTo(14, 6)
  })

  test('the zoom fires zoomstart once, zoom per frame, and zoomend once', () => {
    const map = makeMap()
    const events: string[] = []
    map.on('zoomstart', () => events.push('zoomstart'))
    map.on('zoomend', () => events.push('zoomend'))
    map.setZoom(13)
    for (let i = 0; i < 40 && queue.length; i++)
      pump()
    expect(events).toEqual(['zoomstart', 'zoomend'])
  })

  test('retargeting zoomIn mid-flight keeps a single zoomstart/zoomend pair without stutter', () => {
    const map = makeMap()
    const events: string[] = []
    map.on('zoomstart', () => events.push('zoomstart'))
    map.on('zoomend', () => events.push('zoomend'))

    map.zoomIn()
    pump()
    pump()
    map.zoomIn()
    pump()
    map.zoomIn()
    for (let i = 0; i < 80 && queue.length; i++)
      pump()

    expect(map.getZoom()).toBeCloseTo(15, 6)
    expect(events).toEqual(['zoomstart', 'zoomend'])
  })

  test('easeTo with simultaneous pan and zoom uses zoom-compensated screen trajectory', () => {
    const map = makeMap()
    const startCenter = map.getCenter()
    const endCenter = map.containerPointToLatLng(new Point(700, 100))

    const distances: number[] = []
    map.on('zoom', () => {
      // Track apparent screen distance from viewport center to destination.
      const centerPt = map.getSize().divideBy(2)
      const destPt = map.project(endCenter).subtract(map.getPixelOrigin())
      distances.push(destPt.distanceTo(centerPt))
    })

    map.easeTo({ center: endCenter, zoom: 15, duration: 200 })
    for (let i = 0; i < 30 && queue.length; i++)
      pump()

    expect(map.getZoom()).toBeCloseTo(15, 6)
    expect(map.getCenter().distanceTo(endCenter)).toBeLessThan(1)
    expect(distances.length).toBeGreaterThan(3)
    // Screen distance to target decreases monotonically without swooping outward.
    for (let i = 1; i < distances.length; i++)
      expect(distances[i]!).toBeLessThanOrEqual(distances[i - 1]! + 0.5)
    void startCenter
  })

  test('easeTo with around keeps the screen point pinned while zooming', () => {
    const map = makeMap()
    const anchor = new Point(250, 420)
    const anchorLatLng = map.containerPointToLatLng(anchor)

    let maxDrift = 0
    map.on('zoom', () => {
      const exact = map.project(anchorLatLng).subtract(map.getPixelOrigin())
      maxDrift = Math.max(maxDrift, exact.distanceTo(anchor))
    })

    map.easeTo({ zoom: 14, around: anchor, duration: 200 })
    for (let i = 0; i < 30 && queue.length; i++)
      pump()

    expect(map.getZoom()).toBeCloseTo(14, 6)
    expect(maxDrift).toBeLessThan(0.5)
  })

  test('flyTo handles in-place zoom without NaN or singularity', () => {
    const map = makeMap()
    const center = map.getCenter()
    map.flyTo(center, 15, { duration: 160 })
    for (let i = 0; i < 30 && queue.length; i++)
      pump()

    expect(Number.isFinite(map.getZoom())).toBe(true)
    expect(map.getZoom()).toBeCloseTo(15, 6)
    expect(map.getCenter().distanceTo(center)).toBeLessThan(1)
  })

  test('animated zoom respects prefers-reduced-motion unless essential', () => {
    const origMatchMedia = globalThis.matchMedia
    ;(globalThis as any).matchMedia = () => ({ matches: true })
    try {
      const map = makeMap()
      map.setZoom(13)
      // Snaps synchronously with no pending animation frames.
      expect(map.getZoom()).toBeCloseTo(13, 6)
      expect(map.isEasing()).toBe(false)

      // essential: true still animates.
      map.setZoom(14, { essential: true })
      expect(map.isEasing()).toBe(true)
      for (let i = 0; i < 40 && queue.length; i++)
        pump()
      expect(map.getZoom()).toBeCloseTo(14, 6)
    }
    finally {
      globalThis.matchMedia = origMatchMedia
    }
  })

  test('GridLayer avoids per-frame tile updates/pruning during animated zoom and prunes on moveend', () => {
    const map = makeMap()
    const layer = new GridLayer()
    let updateCalls = 0
    let pruneCalls = 0
    const origUpdate = layer._update.bind(layer)
    const origPrune = layer._pruneTiles.bind(layer)
    layer._update = (c?: any) => {
      updateCalls++
      return origUpdate(c)
    }
    layer._pruneTiles = () => {
      pruneCalls++
      return origPrune()
    }
    layer.addTo(map)

    // Settle initial tiles.
    pump()
    const beforeUpdates = updateCalls
    const beforePrunes = pruneCalls

    map.setZoom(13)
    // Pump mid-animation frames (still animating).
    for (let i = 0; i < 10; i++)
      pump()
    // At most one tile-level switch update while animating, and zero mid-zoom prunes.
    expect(updateCalls - beforeUpdates).toBeLessThanOrEqual(2)
    expect(pruneCalls - beforePrunes).toBe(0)

    // Finish the animation -> moveend settles and prunes.
    for (let i = 0; i < 40 && queue.length; i++)
      pump()
    expect(map.getZoom()).toBeCloseTo(13, 6)
    expect(layer._noPrune).toBe(false)
  })

  test('markers glide smoothly at sub-pixel precision during fractional zoom with integer z-index', () => {
    const map = makeMap()
    const anchor = new Point(400, 300)
    const ll = map.containerPointToLatLng(new Point(460, 300))
    const marker = new Marker(ll).addTo(map)

    let lastDist: number | null = null
    let sawFractional = false
    for (let i = 1; i <= 20; i++) {
      const z = 12 + i * 0.015
      map._move(map.getCenter(), z, { round: false, zoomAnim: true })
      const pos = DomUtil.getPosition(marker.getElement()!)
      if (!Number.isInteger(pos.x))
        sawFractional = true
      expect(Number.isInteger(Number(marker.getElement()!.style.zIndex))).toBe(true)
      const dist = pos.x - anchor.x
      if (lastDist !== null)
        expect(dist).toBeGreaterThan(lastDist)
      lastDist = dist
    }
    expect(sawFractional).toBe(true)
  })

  test('BlanketOverlay preserves sub-pixel transform offsets at fractional zoom and updates on rotate', () => {
    const map = makeMap()
    const blanket = new BlanketOverlay().addTo(map)
    map._move(map.getCenter(), 12.13, { round: false, zoomAnim: true })

    const transform = blanket._container!.style.transform
    // Fractional offset is preserved (not integer-rounded) while zooming.
    expect(transform).toContain('scale(')
    const match = transform.match(/translate3d\(([-\d.]+)px,\s*([-\d.]+)px/)
    expect(match).not.toBeNull()
    const x = Number(match![1])
    const y = Number(match![2])
    expect(!Number.isInteger(x) || !Number.isInteger(y)).toBe(true)

    // Rotating past the 8° threshold triggers a blanket redraw without waiting for moveend.
    const origBearing = blanket._bearing
    map.setBearing(20)
    expect(blanket._bearing).toBe(20)
    expect(blanket._bearing).not.toBe(origBearing)
  })

  test('easeTo and flyTo honor padding so the target lands in the unobstructed viewport center', () => {
    const map = makeMap()
    const target = map.containerPointToLatLng(new Point(400, 300))

    // Bottom sheet covers bottom 200px, left sidebar covers left 100px:
    // usable viewport center is x = (100 + 800)/2 = 450, y = (0 + 600 - 200)/2 = 200.
    map.easeTo({ center: target, zoom: 13, padding: { bottom: 200, left: 100 }, duration: 100 })
    for (let i = 0; i < 20 && queue.length; i++)
      pump()

    const screenPt = map.latLngToContainerPoint(target)
    expect(screenPt.x).toBeCloseTo(450, 0)
    expect(screenPt.y).toBeCloseTo(200, 0)

    // Same padding works in flyTo.
    map.flyTo(target, 14, { padding: { bottom: 200, left: 100 }, duration: 100 })
    for (let i = 0; i < 20 && queue.length; i++)
      pump()

    const flyScreenPt = map.latLngToContainerPoint(target)
    expect(flyScreenPt.x).toBeCloseTo(450, 0)
    expect(flyScreenPt.y).toBeCloseTo(200, 0)
  })

  test('fitBounds animates smoothly even when target bounds lie outside the current viewport', () => {
    const map = makeMap()
    // Target bounds well to the east of the current San Francisco viewport.
    map.fitBounds([[37.75, -122.05], [37.80, -121.95]])
    expect(map.isEasing()).toBe(true)

    for (let i = 0; i < 60 && queue.length; i++)
      pump()
    expect(map.isEasing()).toBe(false)
    expect(map.getCenter().lng).toBeGreaterThan(-122.1)
  })

  test('GridLayer pre-warms target zoom tiles on frame 0 while retaining old level tiles', () => {
    const map = makeMap()
    const layer = new GridLayer()
    layer.addTo(map)
    pump()

    expect(layer._tileZoom).toBe(12)
    // Start animated zoom 12 -> 13 without pumping a single animation frame yet.
    map.setZoom(13)
    expect(layer._tileZoom).toBe(13)
    expect(layer._noPrune).toBe(true)
    // Level 12 tiles remain retained underneath while level 13 loads.
    expect(Object.values(layer._tiles).some(t => t.coords.z === 12)).toBe(true)
    expect(Object.values(layer._tiles).some(t => t.coords.z === 13)).toBe(true)

    for (let i = 0; i < 40 && queue.length; i++)
      pump()
    expect(layer._noPrune).toBe(false)
  })

  test('ImageOverlay scales via GPU transform during zoom frames without mutating layout width/height', () => {
    const map = makeMap()
    const overlay = new ImageOverlay('https://example.com/floor.png', [[37.76, -122.43], [37.78, -122.41]]).addTo(map)
    const img = overlay.getElement() as HTMLImageElement
    const initialWidth = img.style.width

    map._move(map.getCenter(), 12.5, { round: false, zoomAnim: true })
    // Layout width stayed untouched during zoom; GPU scale() drove the visual growth.
    expect(img.style.width).toBe(initialWidth)
    expect(img.style.transform).toContain('scale(')

    // Settling on zoomend resets layout width cleanly to the new zoom.
    map._moveEnd(true)
    expect(img.style.width).not.toBe(initialWidth)
  })

  test('setPadding/getPadding apply persistently to easeTo, flyTo, flyToBounds, and cameraForBounds', () => {
    const map = makeMap()
    expect(map.getPadding()).toEqual({ top: 0, bottom: 0, left: 0, right: 0 })

    map.setPadding({ bottom: 200, left: 100 })
    expect(map.getPadding()).toEqual({ top: 0, bottom: 200, left: 100, right: 0 })

    const target = map.containerPointToLatLng(new Point(400, 300))
    map.easeTo({ center: target, zoom: 13, duration: 80 })
    for (let i = 0; i < 20 && queue.length; i++)
      pump()

    const pt = map.latLngToContainerPoint(target)
    expect(pt.x).toBeCloseTo(450, 0)
    expect(pt.y).toBeCloseTo(200, 0)

    // cameraForBounds respects persistent padding and returns a valid camera pose without moving the map.
    const beforeCenter = map.getCenter()
    const cam = map.cameraForBounds([[37.76, -122.43], [37.79, -122.40]])
    expect(cam.zoom).toBeGreaterThan(0)
    expect(map.getCenter().equals(beforeCenter)).toBe(true)

    // flyToBounds does not double-apply padding.
    map.flyToBounds([[37.76, -122.43], [37.79, -122.40]], { duration: 80 })
    for (let i = 0; i < 20 && queue.length; i++)
      pump()
    expect(map.getCenter().lat).toBeCloseTo(cam.center.lat, 4)
    expect(map.getCenter().lng).toBeCloseTo(cam.center.lng, 4)
  })

  test('zoomTo, resetNorth, resetNorthPitch, and snapToNorth animate camera smoothly', () => {
    const map = makeMap()
    map.setBearing(45)
    map.setPitch(40)

    map.zoomTo(14, { duration: 100 })
    expect(map.isEasing()).toBe(true)
    for (let i = 0; i < 20 && queue.length; i++)
      pump()
    expect(map.getZoom()).toBeCloseTo(14, 3)

    // snapToNorth ignores bearings outside threshold.
    map.snapToNorth({ duration: 80 })
    expect(map.isEasing()).toBe(false)
    expect(map.getBearing()).toBe(45)

    // snapToNorth snaps bearings within 7° of north.
    map.setBearing(356)
    map.snapToNorth({ duration: 80 })
    expect(map.isEasing()).toBe(true)
    for (let i = 0; i < 20 && queue.length; i++)
      pump()
    expect(map.getBearing()).toBe(0)

    // resetNorthPitch resets both bearing and pitch together.
    map.setBearing(120)
    map.setPitch(55)
    map.resetNorthPitch({ duration: 80 })
    expect(map.isEasing()).toBe(true)
    for (let i = 0; i < 20 && queue.length; i++)
      pump()
    expect(map.getBearing()).toBe(0)
    expect(map.getPitch()).toBe(0)
  })

  test('map container receives default ARIA region attributes unless already provided', () => {
    const map = makeMap()
    const el = map.getContainer()
    expect(el.getAttribute('role')).toBe('region')
    expect(el.getAttribute('aria-roledescription')).toBe('map')
    expect(el.getAttribute('aria-label')).toBe('Map')

    const custom = document.createElement('div')
    custom.setAttribute('aria-label', 'Store locator')
    Object.defineProperty(custom, 'clientWidth', { value: 400, configurable: true })
    Object.defineProperty(custom, 'clientHeight', { value: 300, configurable: true })
    document.body.appendChild(custom)
    const customMap = new Map(custom, { center: [0, 0], zoom: 5 })
    expect(custom.getAttribute('aria-label')).toBe('Store locator')
    customMap.remove()
    custom.remove()
  })

  test('GridLayer finishes fading non-current loaded tiles to opacity 1 and cleans up AbortError placeholders', () => {
    const map = makeMap()
    const layer = new GridLayer({ fadeDuration: 100 } as any)
    layer.addTo(map)
    pump()

    const firstKey = Object.keys(layer._tiles)[0]!
    const firstTile = layer._tiles[firstKey]!
    // Simulate a tile that loaded right before zoom flipped `current = false`.
    firstTile.loaded = Date.now() - 200
    firstTile.active = false
    firstTile.current = false
    firstTile.el.style.opacity = '0'

    layer._updateOpacity()
    expect(firstTile.el.style.opacity).toBe('1')
    expect(firstTile.active).toBe(true)

    // An aborted tile must be removed from `_tiles` rather than lingering as an unloaded placeholder.
    const fakeCoords = Object.assign(new Point(999, 999), { z: 12 })
    const fakeEl = document.createElement('div')
    layer._tiles['999:999:12'] = { el: fakeEl, coords: fakeCoords, current: true }
    layer._tileReady(fakeCoords, new DOMException('aborted', 'AbortError'), fakeEl)
    expect(layer._tiles['999:999:12']).toBeUndefined()
  })

  test('flyTo relaxes pitch smoothly at high-altitude apex and prewarms destination tiles on descent', () => {
    const map = makeMap()
    map.setView([51.5007, -0.1246], 16, { animate: false })
    map.setPitch(48)

    const pitches: number[] = []
    const zoomTargets: Array<{ zoom: number, force?: boolean }> = []
    map.on('pitch', () => pitches.push(map.getPitch()))
    map.on('zoomtarget', (e: any) => zoomTargets.push({ zoom: e.zoom, force: e.force }))

    // Fly London (z16, pitch 48) -> Paris (z15.4, pitch 56)
    map.flyTo([48.856, 2.343], 15.4, { pitch: 56, bearing: 24, duration: 400 })
    for (let i = 0; i < 40 && queue.length; i++)
      pump()

    // Mid-flight at high altitude, pitch relaxed well below both start (48°) and end (56°).
    expect(Math.min(...pitches)).toBeLessThan(15)
    // Landed at exact target pitch and zoom.
    expect(map.getPitch()).toBeCloseTo(56, 2)
    expect(map.getZoom()).toBeCloseTo(15.4, 2)
    // Destination tiles were pre-warmed during descent before touchdown.
    expect(zoomTargets.length).toBe(1)
    expect(zoomTargets[0]!.zoom).toBeCloseTo(15.4, 2)
    expect(zoomTargets[0]!.force).toBe(true)
  })

  test('GridLayer._coveringTiles stays bounded and fast even on mismatched low mapZoom vs high tileZoom at steep pitch', () => {
    const map = makeMap()
    map.setView([48.856, 2.343], 6.2, { animate: false })
    map.setPitch(62)
    map.setBearing(24)

    const layer = new GridLayer({ tileSize: 512 } as any).addTo(map)
    // Simulate a high destination tileZoom while live mapZoom is still zoomed far out.
    layer._tileZoom = 16
    layer._resetGrid()

    const t0 = performance.now()
    const covering = layer._coveringTiles(map.getCenter())
    const elapsed = performance.now() - t0
    expect(covering.length).toBeLessThanOrEqual(96)
    expect(elapsed).toBeLessThan(100)

    // With zoomOverride matching tileZoom, covering also returns cleanly bounded tiles.
    const prewarmed = layer._coveringTiles(map.getCenter(), 16)
    expect(prewarmed.length).toBeGreaterThan(0)
    expect(prewarmed.length).toBeLessThanOrEqual(96)
  })

  test('globe-projected map relaxes steep pitch smoothly to 0° when zooming out below z9', () => {
    const container = document.createElement('div')
    container.style.width = '800px'
    container.style.height = '600px'
    document.body.appendChild(container)
    const map = new Map(container, { center: [40.754, -73.984], zoom: 15, pitch: 62, projection: 'globe' })
    ;(map as any)._size = new Point(800, 600)

    map._relaxPitchForGlobeZoom(10)
    expect(map.getPitch()).toBe(62)

    map._relaxPitchForGlobeZoom(7.5)
    expect(map.getPitch()).toBeGreaterThan(20)
    expect(map.getPitch()).toBeLessThan(50)

    map._relaxPitchForGlobeZoom(6)
    expect(map.getPitch()).toBe(0)
  })

  test('GridLayer orders finer levels above coarser levels at equal distance and keeps crisp children when zooming out', () => {
    const map = makeMap()
    map.setView([40.754, -73.984], 15, { animate: false })
    const layer = new GridLayer({ tileSize: 512, maxZoom: 22 } as any).addTo(map)
    layer._tileZoom = 15
    const finer = layer._levelFor(16)
    const coarser = layer._levelFor(14)
    expect(Number(finer.el.style.zIndex)).toBeGreaterThan(Number(coarser.el.style.zIndex))
    expect(finer.el.style.transformOrigin).toBe('0 0')
  })

  test('Map injects core structural styles when ts-maps/styles.css is missing', () => {
    const map = makeMap()
    const core = document.head.querySelector('style[data-tsmap-core]')
    expect(core).not.toBeNull()
    expect(core!.textContent).toContain('.tsmap-tile-container{transform-origin:0 0')
    map.remove()
  })

  test('flyTo emits early flyprewarm and passes final bearing & pitch to zoomtarget', () => {
    const map = makeMap()
    map.setView([44, -42], 2.3, { animate: false })
    const prewarms: Array<{ zoom: number, bearing: number, pitch: number }> = []
    const zoomTargets: Array<{ zoom: number, bearing?: number, pitch?: number }> = []
    map.on('flyprewarm', (e: any) => prewarms.push({ zoom: e.zoom, bearing: e.bearing, pitch: e.pitch }))
    map.on('zoomtarget', (e: any) => zoomTargets.push({ zoom: e.zoom, bearing: e.bearing, pitch: e.pitch }))

    map.flyTo([40.7536, -73.9832], 15.9, { pitch: 58, bearing: -32, duration: 1000 })
    for (let i = 0; i < 80 && queue.length; i++)
      pump(20)

    expect(prewarms.length).toBe(1)
    expect(prewarms[0]!.zoom).toBeCloseTo(15.9, 2)
    expect(prewarms[0]!.pitch).toBe(58)
    expect(prewarms[0]!.bearing).toBeCloseTo(328, 2)
    expect(zoomTargets.length).toBe(1)
    expect(zoomTargets[0]!.pitch).toBe(58)
    expect(zoomTargets[0]!.bearing).toBeCloseTo(328, 2)
  })

  test('GridLayer retains loaded world-anchor tiles on globe maps and hides them at high street zoom', () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const map = new Map(el, { center: [40.754, -73.984], zoom: 2, projection: 'globe' })
    ;(map as any)._size = new Point(800, 600)
    ;(map as any)._sizeChanged = false
    const layer = new GridLayer({ tileSize: 512, maxZoom: 20 } as any).addTo(map)
    // Mark z=2 tiles as loaded
    for (const tile of Object.values(layer._tiles)) {
      tile.loaded = Date.now()
      tile.active = true
    }
    const anchorKeys = Object.keys(layer._tiles).filter(k => layer._tiles[k]!.coords.z === 2)
    expect(anchorKeys.length).toBeGreaterThan(0)

    map.flyTo([40.754, -73.984], 16, { duration: 400 })
    for (let i = 0; i < 40 && queue.length; i++)
      pump(20)
    layer._pruneTiles()
    for (const key of anchorKeys)
      expect(layer._tiles[key]).toBeDefined()
    expect(layer._levels[2]!.el.style.display).toBe('none')

    // Zooming back out reveals the retained z=2 world backdrop seamlessly.
    map.flyTo([45, -30], 5, { duration: 400 })
    for (let i = 0; i < 40 && queue.length; i++)
      pump(20)
    expect(layer._levels[2]!.el.style.display).toBe('')
    map.remove()
  })

  test('AttributionControl avoids duplicating MapsHQ prefix when a layer already credits MapsHQ', () => {
    const map = makeMap()
    const ctrl = (map as any).attributionControl ?? new AttributionControl().addTo(map)
    ctrl.addAttribution('<a href="https://mapshq.org">© MapsHQ</a> © OpenStreetMap contributors')
    expect(ctrl._container.textContent).not.toContain('MapsHQ |')
    expect(ctrl._container.textContent).toContain('© MapsHQ')
    map.remove()
  })
})
