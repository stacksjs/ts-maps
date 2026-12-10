import * as Util from '../core/Util'
import { Layer } from './Layer'
import type { Point } from '../geometry/Point'

export interface HeatmapPoint {
  lat: number
  lng: number
  weight?: number
}

export interface HeatmapLayerOptions {
  data?: HeatmapPoint[]
  radius?: number
  blur?: number
  /**
   * The weight one point needs to read as hottest on its own. Left out, the
   * heatmap scales to its data: the densest spot in view is the top of the
   * ramp and everything else is shaded against it, so a thousand points do
   * not all run together into one red blob.
   */
  max?: number
  gradient?: Record<number, string>
  minOpacity?: number
  pane?: string
  attribution?: string
}

const DEFAULT_GRADIENT: Record<number, string> = {
  0.4: 'blue',
  0.6: 'cyan',
  0.7: 'lime',
  0.8: 'yellow',
  1.0: 'red',
}

// Density-field heatmap rendered on a full-viewport canvas inside the
// overlay pane. Each point draws a Gaussian intensity splat; the
// accumulated alpha channel is then mapped through a colour ramp.
export class HeatmapLayer extends Layer {
  declare _canvas?: HTMLCanvasElement
  declare _ctx?: CanvasRenderingContext2D
  declare _bufferCanvas?: HTMLCanvasElement
  declare _bufferCtx?: CanvasRenderingContext2D
  declare _blobCanvas?: HTMLCanvasElement
  declare _blobKey?: string
  declare _data: HeatmapPoint[]
  declare _frame?: number
  declare _gradientTexture?: Uint8ClampedArray
  declare _redrawScheduled: boolean

  initialize(options?: HeatmapLayerOptions): void {
    Util.setOptions(this as any, options)
    this._data = options?.data ? [...options.data] : []
    this._redrawScheduled = false
  }

  setData(points: HeatmapPoint[]): this {
    this._data = [...points]
    return this.redraw()
  }

  addPoint(p: HeatmapPoint): this {
    this._data.push(p)
    return this.redraw()
  }

  clearData(): this {
    this._data = []
    return this.redraw()
  }

  setOptions(opts: Partial<HeatmapLayerOptions>): this {
    Util.setOptions(this as any, opts as any)
    if (opts.gradient) this._gradientTexture = undefined
    if (opts.data) this._data = [...opts.data]
    return this.redraw()
  }

  redraw(): this {
    if (!this._map || this._redrawScheduled) return this
    this._redrawScheduled = true
    if (typeof requestAnimationFrame === 'function') {
      this._frame = requestAnimationFrame(() => {
        this._frame = undefined
        this._draw()
      })
    }
    else {
      // Test environments without rAF — draw immediately.
      this._draw()
    }
    return this
  }

  onAdd(_map: any): void {
    if (!this._canvas) {
      const canvas = this._canvas = document.createElement('canvas')
      canvas.className = 'tsmap-heatmap-canvas tsmap-zoom-animated'
      if (canvas.style) {
        canvas.style.position = 'absolute'
        canvas.style.left = '0'
        canvas.style.top = '0'
        canvas.style.pointerEvents = 'none'
      }
      this._ctx = canvas.getContext('2d') ?? undefined
    }
    this.getPane().appendChild(this._canvas)
    this._resize()
    this._draw()
  }

  onRemove(_map: any): void {
    if (this._frame !== undefined && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._frame)
      this._frame = undefined
    }
    this._redrawScheduled = false
    if (this._canvas) {
      this._canvas.width = 0
      this._canvas.height = 0
      this._canvas.remove()
      this._canvas = undefined
      this._ctx = undefined
    }
    if (this._bufferCanvas) {
      this._bufferCanvas.width = 0
      this._bufferCanvas.height = 0
      this._bufferCanvas = undefined
      this._bufferCtx = undefined
    }
    if (this._blobCanvas) {
      this._blobCanvas.width = 0
      this._blobCanvas.height = 0
      this._blobCanvas = undefined
      this._blobKey = undefined
    }
  }

  getEvents(): Record<string, any> {
    return {
      viewreset: this._resize,
      resize: this._resize,
      moveend: this._draw,
      zoomend: this._draw,
      rotate: this.redraw,
      pitch: this.redraw,
    }
  }

  _resize(): void {
    if (!this._canvas || !this._map) return
    const size = this._map.getSize()
    this._canvas.width = size.x
    this._canvas.height = size.y
    if (this._canvas.style) {
      this._canvas.style.width = `${size.x}px`
      this._canvas.style.height = `${size.y}px`
    }
    this._draw()
  }

  _draw(): void {
    this._redrawScheduled = false
    if (!this._map || !this._ctx || !this._canvas) return

    const ctx = this._ctx
    const canvas = this._canvas
    const w = canvas.width
    const h = canvas.height
    ctx.clearRect(0, 0, w, h)

    if (!this._data.length || w <= 0 || h <= 0) return

    const opts = this.options as Required<HeatmapLayerOptions>
    const radius = (opts.radius ?? 25) as number
    const blur = (opts.blur ?? 15) as number
    const minOpacity = (opts.minOpacity ?? 0.05) as number
    const max = opts.max as number | undefined

    // Map container offset: the canvas sits at pane origin, points are in
    // container pixel space, so we shift by the map pane position.
    const paneOffset = this._map._getMapPanePos()

    // 1. Paint intensity blobs into a reused offscreen buffer.
    let buffer = this._bufferCanvas
    if (!buffer) {
      buffer = this._bufferCanvas = document.createElement('canvas')
      this._bufferCtx = buffer.getContext('2d', { willReadFrequently: true }) ?? undefined
    }
    if (buffer.width !== w || buffer.height !== h) {
      buffer.width = w
      buffer.height = h
    }
    const bctx = this._bufferCtx
    if (!bctx) return
    bctx.clearRect(0, 0, w, h)

    const totalRadius = radius + blur
    // Reuse cached gradient blob across frames when radius/blur are unchanged.
    const blob = this._intensityBlob(totalRadius, radius, blur)

    const points: Array<{ x: number, y: number, weight: number }> = []
    for (const pt of this._data) {
      const lp = this._map.latLngToContainerPoint([pt.lat, pt.lng]) as Point
      const weight = Math.max(0, pt.weight ?? 1)
      if (weight > 0)
        points.push({ x: lp.x - paneOffset.x, y: lp.y - paneOffset.y, weight })
    }

    // Without a `max`, the densest spot in view sets it. Overlapping points
    // multiply their transparency: give each 1 − 0.05^(weight / peak), and a
    // spot reads 1 − 0.05^(total weight there / peak): 95% at the densest
    // spot, less wherever there is less. Totals are taken over cells a radius
    // wide, about as far as one point's blob reaches.
    const peak = max === undefined ? densestCell(points, radius, w, h) : 0
    let drawn = 0
    for (let i = 0; i < points.length; i++) {
      const pt = points[i]!
      if (pt.x < -totalRadius || pt.y < -totalRadius || pt.x > w + totalRadius || pt.y > h + totalRadius)
        continue
      const alpha = max === undefined
        ? 1 - 0.05 ** (pt.weight / peak)
        : Math.max(minOpacity, Math.min(pt.weight / max, 1))
      bctx.globalAlpha = alpha
      bctx.drawImage(blob, pt.x - totalRadius, pt.y - totalRadius)
      drawn++
    }
    bctx.globalAlpha = 1
    if (drawn === 0)
      return

    // 2. Colourise using the alpha channel as the intensity lookup.
    const image = bctx.getImageData(0, 0, w, h)
    const pixels = image.data
    const ramp = this._colourRamp()
    if (HEAT_LITTLE_ENDIAN && (pixels.byteOffset & 3) === 0 && (ramp.byteOffset & 3) === 0) {
      const p32 = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.length >>> 2)
      const r32 = new Uint32Array(ramp.buffer, ramp.byteOffset, 256)
      for (let i = 0; i < p32.length; i++) {
        const a = p32[i]! >>> 24
        if (a !== 0)
          p32[i] = (r32[a]! & 0x00FFFFFF) | (a << 24)
      }
    }
    else {
      for (let i = 0; i < pixels.length; i += 4) {
        const a = pixels[i + 3]!
        if (a === 0) continue
        const base = a * 4
        pixels[i] = ramp[base]!
        pixels[i + 1] = ramp[base + 1]!
        pixels[i + 2] = ramp[base + 2]!
        // Leave alpha as the density estimate.
      }
    }
    ctx.putImageData(image, 0, 0)
  }

  _intensityBlob(radius: number, innerRadius: number, blur: number): HTMLCanvasElement {
    const blobKey = `${radius}:${innerRadius}:${blur}`
    if (this._blobCanvas && this._blobKey === blobKey)
      return this._blobCanvas
    if (this._blobCanvas) {
      this._blobCanvas.width = 0
      this._blobCanvas.height = 0
    }
    const size = radius * 2
    const c = document.createElement('canvas')
    c.width = size
    c.height = size
    const ctx = c.getContext('2d')
    if (ctx) {
      const grad = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius)
      const innerStop = innerRadius / radius
      grad.addColorStop(0, 'rgba(0,0,0,1)')
      grad.addColorStop(Math.min(1, innerStop), `rgba(0,0,0,${Math.max(0.2, 1 - blur / (innerRadius + blur))})`)
      grad.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, size, size)
    }
    this._blobCanvas = c
    this._blobKey = blobKey
    return c
  }

  _colourRamp(): Uint8ClampedArray {
    if (this._gradientTexture) return this._gradientTexture
    const gradient = this.options?.gradient ?? DEFAULT_GRADIENT
    const c = document.createElement('canvas')
    c.width = 1
    c.height = 256
    const ctx = c.getContext('2d')
    if (!ctx) {
      c.width = 0
      c.height = 0
      this._gradientTexture = new Uint8ClampedArray(256 * 4)
      return this._gradientTexture
    }
    const g = ctx.createLinearGradient(0, 0, 0, 256)
    for (const [stop, colour] of Object.entries(gradient)) {
      g.addColorStop(Number(stop), colour as string)
    }
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 1, 256)
    this._gradientTexture = ctx.getImageData(0, 0, 1, 256).data
    c.width = 0
    c.height = 0
    return this._gradientTexture
  }
}

const HEAT_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1
let heatCellScratch = new Float64Array(0)

/** The most weight in any `cell`-wide square of the canvas: at least that of the heaviest single point. */
export function densestCell(points: ReadonlyArray<{ x: number, y: number, weight: number }>, cell: number, width: number, height: number): number {
  const size = cell > 1 ? cell : 1
  const invSize = 1 / size
  const minX = -size
  const minY = -size
  const maxX = width + size
  const maxY = height + size
  const colMin = Math.floor(minX * invSize)
  const colMax = Math.floor(maxX * invSize)
  const rowMin = Math.floor(minY * invSize)
  const rowMax = Math.floor(maxY * invSize)
  const cols = colMax - colMin + 1
  const rows = rowMax - rowMin + 1
  const totalCells = cols * rows
  let peak = 0

  // Dense flat typed-array accumulator for normal viewports (eliminates Map hashing).
  if (cols > 0 && rows > 0 && totalCells <= 32_768) {
    if (heatCellScratch.length < totalCells)
      heatCellScratch = new Float64Array(totalCells)
    else
      heatCellScratch.fill(0, 0, totalCells)
    const grid = heatCellScratch
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!
      const w = p.weight
      if (w > peak) peak = w
      if (p.x < minX || p.y < minY || p.x > maxX || p.y > maxY)
        continue
      const idx = (Math.floor(p.y * invSize) - rowMin) * cols + (Math.floor(p.x * invSize) - colMin)
      const total = grid[idx]! + w
      grid[idx] = total
      if (total > peak) peak = total
    }
    return peak || 1
  }

  const totals = new Map<number, number>()
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!
    const w = p.weight
    if (w > peak) peak = w
    if (p.x < minX || p.y < minY || p.x > maxX || p.y > maxY)
      continue
    const key = Math.floor(p.y * invSize) * 100003 + Math.floor(p.x * invSize)
    const total = (totals.get(key) ?? 0) + w
    totals.set(key, total)
    if (total > peak) peak = total
  }
  return peak || 1
}

HeatmapLayer.setDefaultOptions({
  radius: 25,
  blur: 15,
  minOpacity: 0.05,
  pane: 'overlayPane',
})
