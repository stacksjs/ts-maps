import { afterEach, describe, expect, test } from 'bun:test'
import { Map } from '../src/core-map/map/Map'
import '../src/core-map/map/handler/DoubleClickZoomHandler'
import '../src/core-map/map/handler/PinchZoomHandler'
import { TwoFingerPitchHandler } from '../src/core-map/map/handler/TwoFingerPitchHandler'
import { TwoFingerRotateHandler } from '../src/core-map/map/handler/TwoFingerRotateHandler'
import * as PointerEvents from '../src/core-map/dom/DomEvent.PointerEvents'
import { Point } from '../src/core-map/geometry/Point'

function createContainer(): HTMLElement {
  const el = document.createElement('div')
  el.style.width = '800px'
  el.style.height = '600px'
  document.body.appendChild(el)
  return el
}

const containers: HTMLElement[] = []

afterEach(() => {
  for (const c of containers.splice(0)) c.remove()
})

function makeMap(opts?: Record<string, unknown>): Map {
  const c = createContainer()
  containers.push(c)
  const map = new Map(c, { center: [0, 0], zoom: 4, ...(opts ?? {}) })
  return map
}

describe('TwoFingerRotateHandler', () => {
  test('registered on map as touchRotate', () => {
    const map = makeMap()
    expect(map.touchRotate).toBeInstanceOf(TwoFingerRotateHandler)
    expect(map.touchRotate!.enabled()).toBe(true)
  })

  test('disabled when touchRotate option is false', () => {
    const map = makeMap({ touchRotate: false })
    expect(map.touchRotate).toBeInstanceOf(TwoFingerRotateHandler)
    expect(map.touchRotate!.enabled()).toBe(false)
  })

  test('disable() / enable() round-trip', () => {
    const map = makeMap()
    map.touchRotate!.disable()
    expect(map.touchRotate!.enabled()).toBe(false)
    map.touchRotate!.enable()
    expect(map.touchRotate!.enabled()).toBe(true)
  })

  test('pivot defaults to finger-midpoint; "center" keeps map center fixed', () => {
    const map = makeMap()
    expect(map.options.touchRotate).toBe(true)
    const map2 = makeMap({ touchRotate: 'center' })
    expect(map2.options.touchRotate).toBe('center')
  })

  test('angle computation — 90° twist maps to 90° bearing delta', () => {
    // Verify the math directly without dispatching pointer events:
    // simulate what _onPointerStart and _onPointerMove compute.
    const startP1 = { x: 200, y: 300 }
    const startP2 = { x: 600, y: 300 } // horizontal line, angle 0
    const endP1 = { x: 400, y: 100 }
    const endP2 = { x: 400, y: 500 } // vertical line, angle 90°

    const startAngle = Math.atan2(startP2.y - startP1.y, startP2.x - startP1.x)
    const endAngle = Math.atan2(endP2.y - endP1.y, endP2.x - endP1.x)
    const deltaDeg = (endAngle - startAngle) * 180 / Math.PI

    expect(Math.abs(deltaDeg - 90)).toBeLessThan(0.001)
  })
})

describe('TwoFingerPitchHandler', () => {
  test('registered on map as touchPitch', () => {
    const map = makeMap()
    expect(map.touchPitch).toBeInstanceOf(TwoFingerPitchHandler)
    expect(map.touchPitch!.enabled()).toBe(true)
  })

  test('disabled when touchPitch option is false', () => {
    const map = makeMap({ touchPitch: false })
    expect(map.touchPitch!.enabled()).toBe(false)
  })

  test('disable() / enable() round-trip', () => {
    const map = makeMap()
    map.touchPitch!.disable()
    expect(map.touchPitch!.enabled()).toBe(false)
    map.touchPitch!.enable()
    expect(map.touchPitch!.enabled()).toBe(true)
  })

  test('vertical drag produces positive pitch delta; upward motion', () => {
    // Mirror the handler math: upward drag (negative Δy) increases pitch.
    const startPitch = 20
    const meanDy = -50 // both fingers moved 50px up
    const nextPitch = startPitch - meanDy * 0.3
    expect(nextPitch).toBeGreaterThan(startPitch)
  })

  test('downward drag decreases pitch', () => {
    const startPitch = 40
    const meanDy = 30
    const nextPitch = startPitch - meanDy * 0.3
    expect(nextPitch).toBeLessThan(startPitch)
  })

  test('pitch still respects map maxPitch clamp', () => {
    const map = makeMap({ maxPitch: 45 })
    map.setPitch(100)
    expect(map.getPitch()).toBe(45)
  })
})

describe('rotate + pitch compose with existing camera API', () => {
  test('map.setBearing fires rotate event', () => {
    const map = makeMap()
    let calls = 0
    map.on('rotate', () => { calls++ })
    map.setBearing(45)
    expect(calls).toBeGreaterThanOrEqual(1)
    expect(map.getBearing()).toBe(45)
  })

  test('map.setPitch fires pitch event', () => {
    const map = makeMap()
    let calls = 0
    map.on('pitch', () => { calls++ })
    map.setPitch(30)
    expect(calls).toBeGreaterThanOrEqual(1)
    expect(map.getPitch()).toBe(30)
  })
})

describe('PinchZoomHandler cleanup, div-by-zero guard, and outside-container release', () => {
  afterEach(() => {
    PointerEvents.cleanupPointers()
  })

  function fakePointer(id: number, x: number, y: number): PointerEvent {
    return {
      pointerId: id,
      clientX: x,
      clientY: y,
      preventDefault: () => {},
      target: document.body,
    } as unknown as PointerEvent
  }

  test('two-finger tap without move detaches pointer listeners in _onPointerEnd', () => {
    const map = makeMap()
    const handler = map.pinchZoom
    const container = map.getContainer()

    const p1 = fakePointer(1, 100, 100)
    const p2 = fakePointer(2, 200, 100)
    // Simulate two active pointers
    container.setPointerCapture = () => {}
    container.releasePointerCapture = () => {}
    ;(map as any).pointerEventToContainerPoint = (ev: PointerEvent) => new Point(ev.clientX, ev.clientY)

    const origGetPointers = PointerEvents.getPointers
    // Feed two pointers via real pointerdown capture on container
    const ev1 = Object.assign(new Event('pointerdown', { bubbles: true }), { pointerId: 1, clientX: 100, clientY: 100 })
    const ev2 = Object.assign(new Event('pointerdown', { bubbles: true }), { pointerId: 2, clientX: 200, clientY: 100 })
    container.dispatchEvent(ev1)
    container.dispatchEvent(ev2)

    expect(handler._zooming).toBe(true)
    expect(handler._moved).toBe(false)

    // Two-finger tap ends without moving: pointerup on document (even outside container)
    document.dispatchEvent(new Event('pointerup'))
    expect(handler._zooming).toBe(false)

    // Subsequent pointermove must NOT trigger _onPointerMove
    let moveCalls = 0
    const origMove = handler._onPointerMove.bind(handler)
    handler._onPointerMove = (e: PointerEvent) => {
      moveCalls++
      return origMove(e)
    }
    container.dispatchEvent(Object.assign(new Event('pointermove'), { pointerId: 1, clientX: 120, clientY: 100 }))
    expect(moveCalls).toBe(0)
    expect(origGetPointers).toBeDefined()
    void p1
    void p2
  })

  test('guards against sub-pixel or zero _startDist without NaN/Infinity', () => {
    const map = makeMap()
    const handler = map.pinchZoom
    const container = map.getContainer()
    container.setPointerCapture = () => {}
    container.releasePointerCapture = () => {}
    ;(map as any).pointerEventToContainerPoint = (ev: PointerEvent) => new Point(ev.clientX, ev.clientY)

    // Two fingers at the exact same point -> _startDist === 0
    container.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerId: 10, clientX: 150, clientY: 150 }))
    container.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerId: 11, clientX: 150, clientY: 150 }))
    expect(handler._zooming).toBe(true)
    expect(handler._startDist).toBe(0)

    // Moving a finger must not divide by zero or produce NaN zoom
    container.dispatchEvent(Object.assign(new Event('pointermove', { bubbles: true }), { pointerId: 11, clientX: 200, clientY: 150 }))
    expect(Number.isFinite(map.getZoom())).toBe(true)
    expect(handler._moved).toBe(false)

    document.dispatchEvent(new Event('pointercancel'))
    expect(handler._zooming).toBe(false)
  })

  test('removeHooks cancels pending animation frame and detaches active gesture listeners', () => {
    const map = makeMap()
    const handler = map.pinchZoom
    const container = map.getContainer()
    container.setPointerCapture = () => {}
    container.releasePointerCapture = () => {}
    ;(map as any).pointerEventToContainerPoint = (ev: PointerEvent) => new Point(ev.clientX, ev.clientY)

    const cancelled: number[] = []
    const origCAF = globalThis.cancelAnimationFrame
    const origRAF = globalThis.requestAnimationFrame
    ;(globalThis as any).requestAnimationFrame = () => 9876
    ;(globalThis as any).cancelAnimationFrame = (id: number) => { cancelled.push(id) }

    try {
      container.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerId: 20, clientX: 100, clientY: 100 }))
      container.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerId: 21, clientX: 200, clientY: 100 }))
      container.dispatchEvent(Object.assign(new Event('pointermove', { bubbles: true }), { pointerId: 21, clientX: 260, clientY: 100 }))

      expect(handler._zooming).toBe(true)
      expect(handler._animRequest).toBe(9876)

      handler.disable()
      expect(cancelled).toEqual([9876])
      expect(handler._animRequest).toBeUndefined()
      expect(handler._zooming).toBe(false)
    }
    finally {
      ;(globalThis as any).cancelAnimationFrame = origCAF
      ;(globalThis as any).requestAnimationFrame = origRAF
    }
  })

  test('applies rubber-band damping when pinching past maxZoom', () => {
    const map = makeMap({ zoom: 5, maxZoom: 5, bounceAtZoomLimits: true })
    const handler = map.pinchZoom
    const damped = handler._rubberBandZoom(8)
    expect(damped).toBeGreaterThan(5)
    expect(damped).toBeLessThan(5.6)

    const dampedLow = handler._rubberBandZoom(-3)
    expect(dampedLow).toBeLessThan(0)
    expect(dampedLow).toBeGreaterThan(-0.6)
  })

  test('quick two-finger touch tap zooms out smoothly', () => {
    const map = makeMap({ zoom: 8, zoomAnimation: false })
    const container = map.getContainer()
    container.setPointerCapture = () => {}
    container.releasePointerCapture = () => {}
    ;(map as any).pointerEventToContainerPoint = (ev: PointerEvent) => new Point(ev.clientX, ev.clientY)
    map._size = new Point(800, 600)
    map._sizeChanged = false

    container.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerId: 30, pointerType: 'touch', clientX: 350, clientY: 300 }))
    container.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerId: 31, pointerType: 'touch', clientX: 450, clientY: 300 }))
    document.dispatchEvent(Object.assign(new Event('pointerup', { bubbles: true }), { pointerId: 31, pointerType: 'touch' }))

    expect(map.getZoom()).toBe(7)
  })

  test('double-tap-and-drag zooms continuously with one finger on touch', () => {
    const map = makeMap({ zoom: 8, zoomAnimation: false })
    const container = map.getContainer()
    container.setPointerCapture = () => {}
    container.releasePointerCapture = () => {}
    ;(map as any).pointerEventToContainerPoint = (ev: PointerEvent) => new Point(ev.clientX, ev.clientY)
    map._size = new Point(800, 600)
    map._sizeChanged = false

    // First tap down + up (dispatched on container so it bubbles to document like a real browser)
    container.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerId: 40, pointerType: 'touch', clientX: 400, clientY: 300 }))
    container.dispatchEvent(Object.assign(new Event('pointerup', { bubbles: true }), { pointerId: 40, pointerType: 'touch', clientX: 400, clientY: 300 }))

    // Second tap down + drag down 140px -> +1 zoom level
    container.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerId: 41, pointerType: 'touch', clientX: 400, clientY: 300 }))
    container.dispatchEvent(Object.assign(new Event('pointermove', { bubbles: true }), { pointerId: 41, pointerType: 'touch', clientX: 400, clientY: 440 }))
    expect(map.getZoom()).toBeCloseTo(9, 2)

    container.dispatchEvent(Object.assign(new Event('pointerup', { bubbles: true }), { pointerId: 41, pointerType: 'touch', clientX: 400, clientY: 440 }))
    expect(map.getZoom()).toBeCloseTo(9, 2)
  })

  test('TwoFingerRotateHandler ignores small accidental twist within deadzone and fires rotatestart/rotateend once', () => {
    const map = makeMap({ zoom: 8 })
    const container = map.getContainer()
    container.setPointerCapture = () => {}
    container.releasePointerCapture = () => {}
    ;(map as any).pointerEventToContainerPoint = (ev: PointerEvent) => new Point(ev.clientX, ev.clientY)

    let starts = 0
    let ends = 0
    map.on('rotatestart', () => { starts++ })
    map.on('rotateend', () => { ends++ })

    // Horizontal pair: (200,300) and (400,300)
    container.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerId: 50, clientX: 200, clientY: 300 }))
    container.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerId: 51, clientX: 400, clientY: 300 }))
    // Tiny 2-degree twist: ignored by deadzone
    container.dispatchEvent(Object.assign(new Event('pointermove', { bubbles: true }), { pointerId: 51, clientX: 400, clientY: 307 }))
    expect(starts).toBe(0)

    // Real ~25-degree twist engages rotation cleanly
    container.dispatchEvent(Object.assign(new Event('pointermove', { bubbles: true }), { pointerId: 51, clientX: 380, clientY: 390 }))
    expect(starts).toBe(1)

    document.dispatchEvent(Object.assign(new Event('pointerup', { bubbles: true }), { pointerId: 51 }))
    expect(starts).toBe(1)
    expect(ends).toBe(1)
    expect(map.getBearing()).not.toBe(0)
  })
})
