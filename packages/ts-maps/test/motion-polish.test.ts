import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { Point } from '../src/core-map/geometry/Point'
import { Map } from '../src/core-map/map/Map'
import '../src/core-map/map/handler/DragHandler'

const realRaf = globalThis.requestAnimationFrame
const realGetContext = HTMLCanvasElement.prototype.getContext

function makeMap(options: Record<string, unknown> = {}): Map {
  const el = document.createElement('div')
  el.style.width = '400px'
  el.style.height = '300px'
  document.body.appendChild(el)
  return new Map(el, { center: [0, 0], zoom: 5, ...options })
}

let frames: Array<(t: number) => void> = []

function flushFrames(): void {
  for (let i = 0; i < 4 && frames.length; i++) {
    const due = frames
    frames = []
    for (const cb of due) cb(performance.now())
  }
}

beforeEach(() => {
  frames = []
  globalThis.requestAnimationFrame = ((cb: (t: number) => void) => { frames.push(cb); return frames.length }) as any
})

afterEach(() => {
  globalThis.requestAnimationFrame = realRaf
  HTMLCanvasElement.prototype.getContext = realGetContext
  document.body.replaceChildren()
})

describe('drag inertia', () => {
  function flung(map: Map, restedFor: number): { panned: boolean, ended: boolean } {
    const drag = (map as any).dragging
    const t = performance.now()
    drag._positions = [new Point(0, 0), new Point(300, 0)]
    drag._times = [t - restedFor - 60, t - restedFor]
    drag._lastPos = new Point(300, 0)
    drag._lastTime = t - restedFor
    let panned = false
    let ended = false
    ;(map as any).panBy = () => { panned = true; return map }
    map.on('moveend', () => { ended = true })
    drag._onDragEnd({})
    flushFrames()
    return { panned, ended }
  }

  test('a fast drag released mid-movement glides on', () => {
    expect(flung(makeMap(), 5)).toEqual({ panned: true, ended: false })
  })

  test('a drag held still before release stays where it was put', () => {
    expect(flung(makeMap(), 200)).toEqual({ panned: false, ended: true })
  })
})

describe('style cross-fade', () => {
  function tileIn(map: Map): HTMLCanvasElement {
    const level = document.createElement('div')
    const tile = document.createElement('canvas')
    tile.width = 256
    tile.height = 256
    tile.className = 'tsmap-tile'
    level.appendChild(tile)
    ;(map as any)._mapPane.appendChild(level)
    return tile
  }

  beforeEach(() => {
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: () => () => {} })) as any
  })

  test('lays a copy over each tile and fades it out', async () => {
    const map = makeMap({ styleTransition: 20 })
    const tile = tileIn(map)
    map._crossfadeTiles()
    flushFrames()
    const copy = tile.nextSibling as HTMLCanvasElement
    expect(copy?.classList.contains('tsmap-tile-fade')).toBe(true)
    expect(copy.style.opacity).toBe('0')
    expect(copy.style.pointerEvents).toBe('none')
    await new Promise(r => setTimeout(r, 120))
    expect(copy.parentNode).toBeNull()
  })

  test('switches at once when the transition is off', () => {
    const map = makeMap({ styleTransition: 0 })
    const tile = tileIn(map)
    map._crossfadeTiles()
    expect(tile.nextSibling).toBeNull()
  })
})
