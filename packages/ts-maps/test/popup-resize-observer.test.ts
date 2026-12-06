import { afterEach, describe, expect, test } from 'bun:test'
import { Map } from '../src/core-map/map/Map'
import { Popup } from '../src/core-map/layer/Popup'

describe('Popup ResizeObserver lifecycle', () => {
  const containers: HTMLElement[] = []
  let origRO: unknown

  afterEach(() => {
    for (const c of containers.splice(0))
      c.remove()
    if (origRO !== undefined) {
      ;(globalThis as any).ResizeObserver = origRO
      origRO = undefined
    }
  })

  test('disconnects and clears ResizeObserver on remove and re-attaches on reopen', () => {
    origRO = (globalThis as any).ResizeObserver
    let created = 0
    let observed = 0
    let disconnected = 0

    ;(globalThis as any).ResizeObserver = class MockResizeObserver {
      constructor(_cb: ResizeObserverCallback) {
        created++
      }
      observe(): void {
        observed++
      }
      unobserve(): void {}
      disconnect(): void {
        disconnected++
      }
    }

    const el = document.createElement('div')
    el.style.width = '400px'
    el.style.height = '300px'
    document.body.appendChild(el)
    containers.push(el)

    const map = new Map(el, { center: [0, 0], zoom: 4, fadeAnimation: false, trackResize: false })
    const popup = new Popup({ trackResize: true })
      .setLatLng([0, 0])
      .setContent('Hello')

    popup.openOn(map)
    expect(created).toBe(1)
    expect(observed).toBe(1)
    expect(disconnected).toBe(0)
    expect(popup._resizeObserver).toBeDefined()

    popup.close()
    expect(disconnected).toBe(1)
    expect(popup._resizeObserver).toBeUndefined()

    // Re-opening re-attaches a fresh ResizeObserver and cleans it up again on close.
    popup.openOn(map)
    expect(created).toBe(2)
    expect(observed).toBe(2)
    expect(popup._resizeObserver).toBeDefined()

    popup.close()
    expect(disconnected).toBe(2)
    expect(popup._resizeObserver).toBeUndefined()

    map.remove()
  })
})
