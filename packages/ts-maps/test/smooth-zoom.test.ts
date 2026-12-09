import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { Point } from '../src/core-map/geometry/Point'
import { VectorTileMapLayer } from '../src/core-map/layer/tile/VectorTileMapLayer'
import { Map } from '../src/core-map/map/Map'
import '../src/core-map/map/handler/ScrollWheelZoomHandler'

// A slow trackpad zoom is dozens of frames a fraction of a pixel apart. Any
// rounding in the camera or in how labels are projected shows up as text
// shaking on the spot, so these check the maths is exact, not just close.

let queue: Array<(t: number) => void> = []
let clock = 0
const realRaf = globalThis.requestAnimationFrame
const realCancel = globalThis.cancelAnimationFrame

beforeEach(() => {
  queue = []
  clock = 0
  // The test DOM lays out block flow, so maps other files left in <body>
  // would push this one down the page and off the cursor's client point.
  document.body.replaceChildren()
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

function makeMap(options: Record<string, unknown> = {}): Map {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const map = new Map(el, { center: [39.74, -104.99], zoom: 10, ...options })
  map._size = new Point(800, 600)
  map._sizeChanged = false
  map._pixelOrigin = map._getNewPixelOrigin(map._lastCenter, map._zoom)
  return map
}

// The DOM under test has no `onwheel`, so the map listens for `mousewheel`.
const WHEEL = 'onwheel' in window ? 'wheel' : 'mousewheel'

function wheel(map: Map, at: Point, deltaY: number): WheelEvent {
  const e = new WheelEvent(WHEEL, { deltaY, deltaMode: 0, clientX: at.x, clientY: at.y, bubbles: true, cancelable: true })
  map.getContainer().dispatchEvent(e)
  return e
}

describe('pixel origin', () => {
  test('is whole at an integer zoom, where raster tiles are drawn one to one', () => {
    const map = makeMap()
    const origin = map._getNewPixelOrigin(map.getCenter(), 10)
    expect(Number.isInteger(origin.x)).toBe(true)
    expect(Number.isInteger(origin.y)).toBe(true)
  })

  test('is exact at a fractional zoom, so the camera does not step', () => {
    const map = makeMap()
    const center = map.getCenter()
    const origin = map._getNewPixelOrigin(center, 10.37)
    const exact = map.project(center, 10.37).subtract(map.getSize().divideBy(2))
    expect(origin.x).toBeCloseTo(exact.x, 9)
    expect(origin.y).toBeCloseTo(exact.y, 9)
  })
})

describe('slow scroll-wheel zoom', () => {
  test('holds the point under the cursor still to a hundredth of a pixel, every frame', () => {
    const map = makeMap()
    const anchor = new Point(317, 211)
    const target = map.containerPointToLatLng(anchor)
    let worst = 0
    map.on('zoom', () => {
      // `latLngToContainerPoint` rounds; compare on the exact projection.
      const exact = map.project(target).subtract(map.getPixelOrigin())
      worst = Math.max(worst, exact.distanceTo(anchor))
    })

    // A trackpad's worth of small deltas, a frame apart.
    for (let i = 0; i < 60; i++) {
      wheel(map, anchor, -2)
      pump()
    }
    for (let i = 0; i < 60 && queue.length; i++)
      pump()

    expect(map.getZoom()).toBeGreaterThan(10.1)
    expect(worst).toBeLessThan(0.01)
  })

  test('re-anchors smoothly when the cursor moves to a new spot mid-zoom', () => {
    const map = makeMap()
    const first = new Point(200, 150)
    const second = new Point(620, 440)

    wheel(map, first, -60)
    pump()
    pump()

    // Move pointer far away and continue zooming: the new point must now stay pinned.
    const secondLatLng = map.containerPointToLatLng(second)
    wheel(map, second, -60)
    // How far a wheel notch zooms depends on the platform (`getWheelPxFactor`),
    // so on some the gesture ends on a whole zoom, where the pixel origin is
    // rounded so raster tiles draw one to one. That last frame may move by
    // up to half a pixel each way; every frame on the way must hold exactly.
    let worstSecond = 0
    let worstOnWhole = 0
    map.on('zoom', () => {
      const exact = map.project(secondLatLng).subtract(map.getPixelOrigin())
      const off = exact.distanceTo(second)
      if (Number.isInteger(map.getZoom()))
        worstOnWhole = Math.max(worstOnWhole, off)
      else
        worstSecond = Math.max(worstSecond, off)
    })
    for (let i = 0; i < 60 && queue.length; i++)
      pump()

    expect(worstSecond).toBeLessThan(0.05)
    expect(worstOnWhole).toBeLessThanOrEqual(Math.SQRT1_2)
  })

  test('scrollWheelZoom: "center" keeps map center fixed while zooming', () => {
    const map = makeMap({ scrollWheelZoom: 'center' })
    const startCenter = map.getCenter()

    wheel(map, new Point(120, 90), -60)
    for (let i = 0; i < 60 && queue.length; i++)
      pump()

    expect(map.getZoom()).toBeGreaterThan(10.2)
    expect(map.getCenter().distanceTo(startCenter)).toBeLessThan(1)
  })

  test('cancels cleanly when map._stop() interrupts an in-flight wheel zoom', () => {
    const map = makeMap()
    const events: string[] = []
    map.on('zoomstart', () => events.push('zoomstart'))
    map.on('zoomend', () => events.push('zoomend'))

    wheel(map, new Point(400, 300), -120)
    pump()
    const midZoom = map.getZoom()
    map._stop()
    // Further rAF ticks must not keep pushing the zoom.
    pump()
    pump()
    expect(map.getZoom()).toBeCloseTo(midZoom, 6)
    expect(events).toEqual(['zoomstart', 'zoomend'])
  })

  test('skips no-op wheel events when already at maxZoom or minZoom', () => {
    const map = makeMap({ maxZoom: 10 })
    let zoomStarts = 0
    map.on('zoomstart', () => { zoomStarts++ })

    wheel(map, new Point(400, 300), -60)
    pump()
    expect(zoomStarts).toBe(0)
    expect(map.getZoom()).toBe(10)
  })

  test('reverses direction immediately without momentum lag when wheel reverses mid-glide', () => {
    const map = makeMap()
    const pt = new Point(400, 300)

    // Scroll strongly inward to build queued target ahead of current zoom.
    wheel(map, pt, -180)
    pump()
    const peakZoom = map.getZoom()
    expect(peakZoom).toBeGreaterThan(10)

    // Immediately flick wheel outward: the very next frame must zoom OUT, not keep gliding IN.
    wheel(map, pt, 60)
    pump()
    expect(map.getZoom()).toBeLessThan(peakZoom)
  })
})

describe('label projection', () => {
  function layerOn(map: Map): VectorTileMapLayer {
    const layer = new VectorTileMapLayer({ url: 'https://tiles/{z}/{x}/{y}.pbf', tileSize: 512 })
    ;(layer as any)._map = map
    return layer
  }

  test('matches the exact projection at a fractional zoom, with no rounding', () => {
    const map = makeMap()
    map._move(map.getCenter(), 10.4321, { round: false })
    const layer = layerOn(map)
    const coords = { x: 213, y: 388, z: 10 }
    const project = layer._tileProjector(coords)!

    for (const [x, y] of [[0, 0], [511, 3], [257.25, 400.5]]) {
      const latlng = map.unproject([coords.x * 512 + x, coords.y * 512 + y], coords.z)
      const exact = map.project(latlng).subtract(map.getPixelOrigin())
      const at = project(x, y)!
      expect(at.x).toBeCloseTo(exact.x, 6)
      expect(at.y).toBeCloseTo(exact.y, 6)
    }
  })

  test('moves a label steadily outward through a zoom, never back and forth', () => {
    const map = makeMap()
    const layer = layerOn(map)
    const anchor = new Point(400, 300)
    const target = map.containerPointToLatLng(anchor)
    // A label 30px right of the cursor, in whichever tile holds it: close
    // enough that each frame moves it by less than a pixel, which is where
    // rounding used to show.
    const world = map.project(target, 10).add([30, 0])
    const coords = { x: Math.floor(world.x / 512), y: Math.floor(world.y / 512), z: 10 }
    const local = { x: world.x - coords.x * 512, y: world.y - coords.y * 512 }

    let last: number | null = null
    for (let i = 1; i <= 80; i++) {
      const zoom = 10 + i * 0.004
      const offset = map.project(target, zoom).subtract(anchor.subtract(map.getSize().divideBy(2)))
      map._move(map.unproject(offset, zoom), zoom, { round: false })
      const at = layer._tileProjector(coords)!(local.x, local.y)!
      const distance = at.x - anchor.x
      if (last !== null)
        // Zooming in pushes everything away from the anchor: the distance
        // grows every frame, by about the same amount.
        expect(Math.abs(distance)).toBeGreaterThan(Math.abs(last))
      last = distance
    }
  })
})
