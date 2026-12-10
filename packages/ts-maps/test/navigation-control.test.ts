import { describe, expect, test } from 'bun:test'
import { control, Map } from '../src/core-map'

function makeMap(options: Record<string, unknown> = {}): Map {
  const container = document.createElement('div')
  container.style.width = '800px'
  container.style.height = '600px'
  document.body.appendChild(container)
  const map = new Map(container, { zoomAnimation: false, ...options })
  map.setView([0, 0], 5)
  return map
}

describe('NavigationControl', () => {
  test('renders zoom buttons and a compass by default', () => {
    const nav: any = control.navigation().addTo(makeMap())
    expect(nav._zoomInButton).toBeDefined()
    expect(nav._zoomOutButton).toBeDefined()
    expect(nav._compassButton).toBeDefined()
    expect(nav._needle).toBeDefined()
  })

  test('either half can be turned off', () => {
    const map = makeMap()
    const zoomOnly: any = control.navigation({ showCompass: false }).addTo(map)
    expect(zoomOnly._compassButton).toBeUndefined()

    const compassOnly: any = control.navigation({ showZoom: false }).addTo(map)
    expect(compassOnly._zoomInButton).toBeUndefined()
    expect(compassOnly._compassButton).toBeDefined()
  })

  test('the needle counter-rotates so it keeps pointing north', () => {
    const map = makeMap()
    const nav: any = control.navigation().addTo(map)

    map.setBearing(90)
    expect(nav._needle.style.transform).toBe('rotate(-90deg)')

    map.setBearing(200)
    expect(nav._needle.style.transform).toBe('rotate(-200deg)')
  })

  test('clicking the compass returns the map to north', () => {
    const map = makeMap()
    // resetDuration 0 so the swing is synchronous; the animated path is
    // easeTo's, which has its own tests.
    const nav: any = control.navigation({ resetDuration: 0 }).addTo(map)

    map.setBearing(120)
    nav._resetNorth()

    expect(map.getBearing()).toBe(0)
    expect(nav._needle.style.transform).toBe('rotate(0deg)')
  })

  test('visualizePitch tilts the needle and resets pitch with the bearing', () => {
    const map = makeMap()
    const nav: any = control.navigation({ visualizePitch: true, resetDuration: 0 }).addTo(map)

    map.setPitch(40)
    expect(nav._needle.style.transform).toBe('rotateX(40deg) rotate(0deg)')

    nav._resetNorth()
    expect(map.getPitch()).toBe(0)
  })

  test('zoom buttons drive the map and disable at the limits', () => {
    const map = makeMap({ minZoom: 4, maxZoom: 6 })
    const nav: any = control.navigation().addTo(map)

    nav._zoomIn({})
    expect(map.getZoom()).toBe(6)
    expect(nav._zoomInButton.classList.contains('tsmap-disabled')).toBe(true)
    expect(nav._zoomInButton.getAttribute('aria-disabled')).toBe('true')

    // Already at max: the click must not push the map past it.
    nav._zoomIn({})
    expect(map.getZoom()).toBe(6)

    nav._zoomOut({})
    nav._zoomOut({})
    expect(map.getZoom()).toBe(4)
    expect(nav._zoomOutButton.classList.contains('tsmap-disabled')).toBe(true)
    expect(nav._zoomInButton.classList.contains('tsmap-disabled')).toBe(false)
  })

  test('removing the control stops it tracking the camera', () => {
    const map = makeMap()
    const nav: any = control.navigation().addTo(map)
    map.setBearing(90)
    const before = nav._needle.style.transform

    nav.remove()
    map.setBearing(180)

    expect(nav._needle.style.transform).toBe(before)
  })

  test('resetNorth eases bearing and pitch together when visualizePitch is enabled', () => {
    const map = makeMap()
    let easeOpts: any = null
    map.easeTo = ((opts: any) => {
      easeOpts = opts
      return map
    }) as any

    const nav: any = control.navigation({ visualizePitch: true, resetDuration: 250 }).addTo(map)
    map.setBearing(45)
    map.setPitch(30)
    expect(nav._compassButton.classList.contains('tsmap-compass-rotated')).toBe(true)

    nav._resetNorth()
    expect(easeOpts).toEqual({ bearing: 0, pitch: 0, duration: 250 })
  })

  test('KeyboardHandler ignores editable inputs and compounds rapid zoom keys', () => {
    const map = makeMap({ zoom: 5, zoomAnimation: true })
    const kb = (map as any).keyboard
    expect(kb).toBeDefined()

    // Keystrokes inside an <input> must not zoom the map.
    const input = document.createElement('input')
    map.getContainer().appendChild(input)
    kb._onKeyDown({ code: 'Equal', target: input, preventDefault() {}, stopPropagation() {} } as any)
    expect(map._zoomAnimTarget ?? map.getZoom()).toBe(5)

    // Two quick '=' presses compound from z=5 to z=7 via zoomIn().
    kb._onKeyDown({ code: 'Equal', target: map.getContainer(), preventDefault() {}, stopPropagation() {} } as any)
    kb._onKeyDown({ code: 'Equal', target: map.getContainer(), preventDefault() {}, stopPropagation() {} } as any)
    expect(map._zoomAnimTarget ?? map.getZoom()).toBe(7)
    map._stop()
  })

  test('KeyboardHandler Alt+Arrow rotates bearing and tilts pitch', () => {
    const map = makeMap({ zoom: 5 })
    const calls: any[] = []
    map.easeTo = ((opts: any) => {
      calls.push(opts)
      if (opts.bearing !== undefined)
        map.setBearing(opts.bearing)
      if (opts.pitch !== undefined)
        map.setPitch(opts.pitch)
      return map
    }) as any

    const kb = (map as any).keyboard
    kb._onKeyDown({ code: 'ArrowRight', altKey: true, target: map.getContainer(), preventDefault() {}, stopPropagation() {} } as any)
    kb._onKeyDown({ code: 'ArrowUp', altKey: true, target: map.getContainer(), preventDefault() {}, stopPropagation() {} } as any)
    expect(calls).toEqual([
      { bearing: 15, duration: 180 },
      { pitch: 10, duration: 180 },
    ])
    expect(map.getBearing()).toBe(15)
    expect(map.getPitch()).toBe(10)
  })

  test('Shift-clicking the compass at north toggles 3D tilt pitch', () => {
    const map = makeMap()
    const nav: any = control.navigation({ resetDuration: 0 }).addTo(map)
    expect(map.getPitch()).toBe(0)

    nav._resetNorth({ shiftKey: true })
    expect(map.getPitch()).toBe(55)

    nav._resetNorth({ shiftKey: true })
    expect(map.getPitch()).toBe(0)
  })
})
