// Resolving a signed-distance icon to pixels.
//
// An SDF sprite stores distance from the shape's edge in its alpha channel
// rather than the icon's own colours, encoded so that 0.5 is the edge itself.
// Two things follow from that, and they are the reason the format is worth
// supporting: one grey shape can be drawn in any colour a style asks for, and
// the edge is recovered by thresholding rather than resampled from pixels, so
// it stays sharp however far the icon is scaled up.
//
// The work is kept here, apart from `IconAtlas`, because it is arithmetic over
// a buffer and nothing more. The atlas reads pixels out of a canvas and writes
// them back; that part needs a browser. This part can be tested against
// hand-built fields, which is where the behaviour worth checking actually
// lives.

import { parseColor as parseStyleColor } from '../style-spec/expressions/Color'

export interface SdfRenderOptions {
  /** Fill colour, as any CSS notation `parseColor` understands. */
  color: string
  haloColor?: string
  /** Halo width in icon pixels. Zero, or absent, means no halo. */
  haloWidth?: number
  /** Normalized distance value that represents the glyph/icon edge (0.5 for sprites, 0.75 for Fontnik/Mapbox PBF glyphs). */
  edge?: number
}

/**
 * Colour a single-channel alpha distance field directly into a caller-supplied
 * RGBA destination buffer (avoiding intermediate RGBA widening + copy buffers).
 */
export function renderSdfAlphaInto(
  alphaField: Uint8Array | Uint8ClampedArray,
  out: Uint8ClampedArray,
  width: number,
  height: number,
  options: SdfRenderOptions,
): void {
  const fill = parseColor(options.color)
  const haloWidth = options.haloWidth ?? 0
  const halo = options.haloColor && haloWidth > 0 ? parseColor(options.haloColor) : null
  const haloEdge = halo ? Math.max(0.02, 0.5 - haloWidth / 16) : 0
  const band = 0.06
  const total = width * height

  for (let i = 0; i < total; i++) {
    const distance = alphaField[i]! / 255
    const inside = smoothstep(0.5 - band, 0.5 + band, distance)
    const outline = halo ? smoothstep(haloEdge - band, haloEdge + band, distance) : 0
    const alpha = inside + outline * (1 - inside)
    if (alpha <= 0)
      continue
    const weight = outline * (1 - inside)
    const o = i * 4
    out[o] = halo ? (fill[0] * inside + halo[0] * weight) / alpha : fill[0]
    out[o + 1] = halo ? (fill[1] * inside + halo[1] * weight) / alpha : fill[1]
    out[o + 2] = halo ? (fill[2] * inside + halo[2] * weight) / alpha : fill[2]
    out[o + 3] = Math.round(alpha * 255)
  }
}

/**
 * Colour one distance field.
 *
 * `field` is RGBA, of which only alpha is read. The result is RGBA the same
 * size, ready to hand to `putImageData`.
 */
export function renderSdfPixels(
  field: Uint8ClampedArray,
  width: number,
  height: number,
  options: SdfRenderOptions,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4)
  const fill = parseColor(options.color)
  const haloWidth = options.haloWidth ?? 0
  // A halo needs both a colour and a width. The spec's default halo colour is
  // fully transparent black, so a style that sets only the colour is asking
  // for nothing — drawing it would ring every icon in black.
  const halo = options.haloColor && haloWidth > 0 ? parseColor(options.haloColor) : null

  // Mapbox's generator spreads the field over roughly 8 pixels either side of
  // the edge, which is what turns a halo width in pixels into a threshold. The
  // band is the width of the antialiased edge: narrow enough to look crisp,
  // wide enough not to stair-step.
  const edge = options.edge ?? 0.5
  const haloEdge = halo ? Math.max(0.02, edge - haloWidth / 16) : 0
  const band = 0.06

  for (let i = 0; i < width * height; i++) {
    const distance = field[i * 4 + 3] / 255
    const inside = smoothstep(edge - band, edge + band, distance)
    const outline = halo ? smoothstep(haloEdge - band, haloEdge + band, distance) : 0

    // Fill over halo. Compositing them this way round means the two blend
    // where they meet, rather than the halo cutting a ring out of the shape.
    const alpha = inside + outline * (1 - inside)
    if (alpha <= 0)
      continue

    const weight = outline * (1 - inside)
    out[i * 4] = halo ? (fill[0] * inside + halo[0] * weight) / alpha : fill[0]
    out[i * 4 + 1] = halo ? (fill[1] * inside + halo[1] * weight) / alpha : fill[1]
    out[i * 4 + 2] = halo ? (fill[2] * inside + halo[2] * weight) / alpha : fill[2]
    out[i * 4 + 3] = Math.round(alpha * 255)
  }

  return out
}

/** Hermite interpolation between two edges, as in the GLSL builtin. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0)
    return x < edge0 ? 0 : 1
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * A CSS colour as RGB.
 *
 * Hex and `rgb()`/`rgba()` cover what styles actually write and are parsed
 * directly. Anything else — a named colour, `hsl()` — goes through a canvas,
 * which knows every notation CSS does and saves shipping a colour parser to
 * handle the long tail.
 */
export function parseColor(color: string): [number, number, number] {
  const cached = parseStyleColor(color)
  if (cached)
    return [Math.round(cached[0] * 255), Math.round(cached[1] * 255), Math.round(cached[2] * 255)]
  return probeColor(color.trim())
}

/** Last resort: let the canvas resolve a notation we don't parse ourselves. */
function probeColor(color: string): [number, number, number] {
  if (typeof document === 'undefined')
    return [0, 0, 0]

  const probe = document.createElement('canvas')
  probe.width = 1
  probe.height = 1
  const ctx = probe.getContext('2d')
  if (!ctx)
    return [0, 0, 0]

  ctx.fillStyle = color
  ctx.fillRect(0, 0, 1, 1)
  try {
    const data = ctx.getImageData(0, 0, 1, 1).data
    return [data[0], data[1], data[2]]
  }
  catch {
    return [0, 0, 0]
  }
}
