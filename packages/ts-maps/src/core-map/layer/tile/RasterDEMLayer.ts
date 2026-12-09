import * as DomEvent from '../../dom/DomEvent'
import { needsFetch, requestInitFor, transformRequestFor } from '../../map/transformRequest'
import { TileLayer } from './TileLayer'
import type { Point } from '../../geometry/Point'
import type { DEMEncoding } from '../../geo/elevation'
import { decodeMapboxRGB, decodeTerrariumRGB } from '../../geo/elevation'

// Re-exports preserve the historical `RasterDEMLayer` surface. New code
// should import these directly from `core-map/geo/elevation`.
export type { DEMEncoding }
export { decodeMapboxRGB, decodeTerrariumRGB }

export interface RasterDEMLayerOptions {
  url: string
  subdomains?: string | string[]
  encoding?: DEMEncoding
  tileSize?: number
  minZoom?: number
  maxZoom?: number
  /**
   * Zoom range the DEM is actually published at, as opposed to the range it
   * stays visible over. Above `maxNativeZoom` the top tiles are scaled up
   * rather than requested — which is what a caller wants from a DEM: relief is
   * low-frequency, and asking a source for a level it does not publish returns
   * errors exactly where the map is most zoomed in.
   */
  minNativeZoom?: number
  maxNativeZoom?: number
  /** Class set on the layer's tile container, for CSS — a blend mode, say. */
  className?: string
  /** Stacking order against the other layers in the tile pane. */
  zIndex?: number
  exaggeration?: number
  azimuth?: number
  altitude?: number
  accentColor?: string
  shadowColor?: string
  opacity?: number
  attribution?: string
  pane?: string
  crossOrigin?: boolean | string
}

function parseCssColor(css: string): [number, number, number] {
  // Lean parser covering the forms we emit as defaults plus common hex.
  if (css.startsWith('#')) {
    const h = css.slice(1)
    if (h.length === 3) {
      return [
        Number.parseInt(h[0]! + h[0]!, 16),
        Number.parseInt(h[1]! + h[1]!, 16),
        Number.parseInt(h[2]! + h[2]!, 16),
      ]
    }
    return [
      Number.parseInt(h.slice(0, 2), 16),
      Number.parseInt(h.slice(2, 4), 16),
      Number.parseInt(h.slice(4, 6), 16),
    ]
  }
  if (css === 'white' || css === '#fff') return [255, 255, 255]
  if (css === 'black' || css === '#000') return [0, 0, 0]
  return [255, 255, 255]
}

/** How a hillshade is shaded: the layer options a style's paint properties set. */
export type HillshadeShading = Pick<RasterDEMLayerOptions, 'exaggeration' | 'azimuth' | 'accentColor' | 'shadowColor'>

/** A style `hillshade` layer's paint, as shading options. */
export function hillshadeShading(paint: Record<string, unknown>): HillshadeShading {
  return {
    exaggeration: paint['hillshade-exaggeration'] as number | undefined,
    // The spec's illumination direction is the compass bearing the light
    // comes from, which is the same convention as the layer's azimuth.
    azimuth: paint['hillshade-illumination-direction'] as number | undefined,
    accentColor: (paint['hillshade-highlight-color'] ?? paint['hillshade-accent-color']) as string | undefined,
    shadowColor: paint['hillshade-shadow-color'] as string | undefined,
  }
}

// Fetches RGB-encoded terrain tiles and shades them with a simple
// Lambertian light model. Decoding and shading both run on the main
// thread for now; the worker path is a future optimisation.
//
// This class backs both the raster-dem source type and the `hillshade`
// style-spec layer type — `HillshadeLayer` below is an alias that
// matches Mapbox GL JS's naming.
export class RasterDEMLayer extends TileLayer {
  declare _encoding: DEMEncoding

  initialize(url: string, options?: RasterDEMLayerOptions): void {
    // `crossOrigin` is on by default here, unlike on a plain `TileLayer`.
    // A DEM tile is read back pixel by pixel to be shaded, and reading back an
    // image fetched without CORS taints the canvas: `getImageData` throws, the
    // shade is never written, and the layer renders as fully transparent —
    // a hillshade that silently does nothing, over a source that was serving
    // the right bytes all along. Anything that needs the pixels has to ask for
    // them cross-origin.
    super.initialize(url, { tileSize: 512, crossOrigin: true, ...options } as any)
    this._encoding = options?.encoding ?? 'mapbox'
  }

  /**
   * Shade the slopes differently — strength, light, colours — and
   * draw the tiles again: what changing a style `hillshade` layer's paint
   * does. An option left undefined goes back to its default.
   */
  setShading(shading: HillshadeShading): this {
    Object.assign(this.options!, shading)
    this.redraw()
    return this
  }

  createTile(coords: Point & { z: number }, done: (err: any, tile: HTMLElement) => void): HTMLElement {
    const canvas = document.createElement('canvas')
    const size = this.options!.tileSize as number
    canvas.width = size
    canvas.height = size
    if (canvas.style) {
      canvas.style.width = `${size}px`
      canvas.style.height = `${size}px`
    }

    const img = new Image()
    this._images ??= new Map()
    this._images.set(canvas, img)
    if (this.options!.crossOrigin || this.options!.crossOrigin === '')
      img.crossOrigin = this.options!.crossOrigin === true ? '' : this.options!.crossOrigin

    DomEvent.on(img, 'load', () => {
      this._images?.delete(canvas)
      try {
        this._shadeInto(img, canvas, coords)
        done(null, canvas)
      }
      catch (err) {
        done(err, canvas)
      }
    })
    DomEvent.on(img, 'error', (e: any) => {
      this._images?.delete(canvas)
      done(e, canvas)
    })

    const url = this.getTileUrl(coords)
    const request = transformRequestFor(this._map?._transformRequest, url, 'Tile')
    if (needsFetch(request)) {
      // An <img> cannot send headers: fetch, then decode from a blob.
      const abort = new AbortController()
      this._aborts ??= new Map()
      this._aborts.set(canvas, abort)
      const init = { ...requestInitFor(request), signal: abort.signal }
      fetch(request!.url, init).then(async (res) => {
        if (!res.ok)
          throw new Error(`HTTP ${res.status} fetching ${request!.url}`)
        if (abort.signal.aborted || !this._isLiveTile(canvas))
          return
        const blobUrl = URL.createObjectURL(await res.blob())
        if (abort.signal.aborted || !this._isLiveTile(canvas)) {
          URL.revokeObjectURL(blobUrl)
          return
        }
        DomEvent.on(img, 'load error', () => URL.revokeObjectURL(blobUrl))
        img.src = blobUrl
      }).catch((err: unknown) => {
        if (!abort.signal.aborted)
          done(err, canvas)
      }).finally(() => {
        this._aborts?.delete(canvas)
      })
    }
    else {
      img.src = request?.url ?? url
    }
    return canvas
  }

  declare _scratchCanvas?: HTMLCanvasElement
  declare _scratchElev?: Float32Array
  declare _scratchOut?: ImageData
  declare _aborts?: Map<HTMLCanvasElement, AbortController>
  declare _images?: Map<HTMLCanvasElement, HTMLImageElement>

  _abortLoading(): void {
    for (const key of Object.keys(this._tiles ?? {})) {
      const entry = this._tiles[key]
      if (!entry || entry.loaded || entry.current)
        continue
      if (entry.coords.z !== this._tileZoom) {
        const coords = entry.coords
        const el = entry.el
        this._removeTile(key)
        this.fire('tileabort', { tile: el, coords })
      }
    }
  }

  onRemove(map: any): void {
    if (this._aborts) {
      for (const abort of this._aborts.values())
        abort.abort()
      this._aborts.clear()
    }
    if (this._images) {
      for (const img of this._images.values()) {
        img.onload = null
        img.onerror = null
        img.src = ''
      }
      this._images.clear()
    }
    if (this._scratchCanvas) {
      this._scratchCanvas.width = 0
      this._scratchCanvas.height = 0
      this._scratchCanvas = undefined
    }
    this._scratchElev = undefined
    this._scratchOut = undefined
    super.onRemove(map)
  }

  _removeTile(key: string): void {
    const tile = this._tiles?.[key]
    if (tile?.el) {
      const canvas = tile.el as HTMLCanvasElement
      const abort = this._aborts?.get(canvas)
      if (abort) {
        abort.abort()
        this._aborts!.delete(canvas)
      }
      const img = this._images?.get(canvas)
      if (img) {
        img.onload = null
        img.onerror = null
        img.src = ''
        this._images!.delete(canvas)
      }
      canvas.width = 0
      canvas.height = 0
    }
    super._removeTile(key)
  }

  _shadeInto(img: HTMLImageElement, out: HTMLCanvasElement, coords?: Point & { z: number }): void {
    const size = out.width
    const ctx = out.getContext('2d')
    if (!ctx) return
    let src = this._scratchCanvas
    if (!src) {
      src = document.createElement('canvas')
      this._scratchCanvas = src
    }
    if (src.width !== size || src.height !== size) {
      src.width = size
      src.height = size
    }
    const sctx = src.getContext('2d')
    if (!sctx) return
    sctx.drawImage(img, 0, 0, size, size)
    const srcImg = sctx.getImageData(0, 0, size, size)

    const count = size * size
    let elev = this._scratchElev
    if (!elev || elev.length !== count) {
      elev = new Float32Array(count)
      this._scratchElev = elev
    }
    const px = srcImg.data
    const decode = this._encoding === 'terrarium' ? decodeTerrariumRGB : decodeMapboxRGB
    for (let i = 0, p = 0; i < count; i++, p += 4) {
      elev[i] = decode(px[p]!, px[p + 1]!, px[p + 2]!)
    }

    // Physical ground metres per DEM pixel so slopes are scale-accurate across
    // zoom levels and latitudes instead of blowing out into harsh noise.
    let mpp = 12
    if (coords) {
      const z = this._getZoomForUrl ? this._getZoomForUrl(coords.z) : coords.z
      const n = 2 ** Math.max(0, z)
      const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (coords.y + 0.5)) / n)))
      mpp = Math.max(0.5, (40075016.686 * Math.cos(latRad)) / (size * n))
    }

    const azimuthDeg = (this.options!.azimuth ?? 315) as number
    const altitudeDeg = (this.options!.altitude ?? 42) as number
    const exaggeration = (this.options!.exaggeration ?? 0.5) as number
    const az = azimuthDeg * Math.PI / 180
    const al = altitudeDeg * Math.PI / 180
    const lx = Math.sin(az) * Math.cos(al)
    const ly = -Math.cos(az) * Math.cos(al)
    const lz = Math.sin(al)

    const [ar, ag, ab] = parseCssColor(this.options!.accentColor ?? '#fff9ee')
    const [sr, sg, sb] = parseCssColor(this.options!.shadowColor ?? '#283652')
    const opacity = (this.options!.opacity ?? 1) as number
    // Horn's 3x3 weighted Sobel kernel uses weight sum 8 across two pixels.
    const hornScale = (exaggeration * 2.2) / (8 * mpp)
    const alphaScale = 255 * opacity

    let out2 = this._scratchOut
    if (!out2 || out2.width !== size || out2.height !== size) {
      out2 = ctx.createImageData(size, size)
      this._scratchOut = out2
    }
    const dpx = out2.data
    // Horn's 3x3 weighted gradient suppresses DEM quantization speckles while
    // preserving crisp alpine ridgelines.
    for (let y = 0; y < size; y++) {
      const ym = (y > 0 ? y - 1 : 0) * size
      const yp = (y < size - 1 ? y + 1 : size - 1) * size
      const row = y * size
      for (let x = 0; x < size; x++) {
        const xm = x > 0 ? x - 1 : 0
        const xp = x < size - 1 ? x + 1 : size - 1
        const dzdx = (
          (elev[ym + xp]! + 2 * elev[row + xp]! + elev[yp + xp]!)
          - (elev[ym + xm]! + 2 * elev[row + xm]! + elev[yp + xm]!)
        ) * hornScale
        const dzdy = (
          (elev[yp + xm]! + 2 * elev[yp + x]! + elev[yp + xp]!)
          - (elev[ym + xm]! + 2 * elev[ym + x]! + elev[ym + xp]!)
        ) * hornScale
        const invN = 1 / Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1)
        const dot = Math.max(0, (-dzdx * lx - dzdy * ly + lz) * invN)
        const delta = dot - lz
        const i = (row + x) * 4
        if (delta < 0) {
          const alpha = -delta * 1.15
          dpx[i] = sr
          dpx[i + 1] = sg
          dpx[i + 2] = sb
          dpx[i + 3] = Math.round(alphaScale * (alpha < 0.48 ? alpha : 0.48))
        }
        else {
          const alpha = delta * 0.9
          dpx[i] = ar
          dpx[i + 1] = ag
          dpx[i + 2] = ab
          dpx[i + 3] = Math.round(alphaScale * (alpha < 0.36 ? alpha : 0.36))
        }
      }
    }
    ctx.putImageData(out2, 0, 0)
  }
}

/**
 * How a pixel is shaded, from how squarely it faces the light (`dot`) against
 * how flat ground does (`flat`, the sine of the sun's altitude). Flat ground is
 * left clear, so the map shows through; a slope turned from the light takes the
 * shadow colour, and one turned towards it the highlight, each more strongly the
 * steeper it is, as Mapbox's hillshade does. Before, every pixel was an opaque
 * blend of the two, and a valley floor painted the map out in grey.
 */
export function hillshadeAt(dot: number, flat: number): [lit: boolean, alpha: number] {
  const delta = dot - flat
  if (delta < 0)
    return [false, Math.min(0.6, -delta * 1.4)]
  return [true, Math.min(0.4, delta * 1.4)]
}

/**
 * Mapbox-style alias: the `hillshade` style-spec layer type resolves to
 * this class. Exposed so callers who speak the style spec can write
 * `new HillshadeLayer(url, { encoding, exaggeration, shadowColor, accentColor })`
 * without having to know it's the same runtime as `raster-dem`.
 */
export const HillshadeLayer: typeof RasterDEMLayer = RasterDEMLayer
export type HillshadeLayerOptions = RasterDEMLayerOptions
