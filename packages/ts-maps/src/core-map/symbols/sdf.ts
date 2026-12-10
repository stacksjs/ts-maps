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

import { parseColorReadonly as parseStyleColor } from '../style-spec/expressions/Color'

export interface SdfRenderOptions {
  /** Fill colour, as any CSS notation `parseColor` understands. */
  color: string
  haloColor?: string
  /** Halo width in icon pixels. Zero, or absent, means no halo. */
  haloWidth?: number
  /** Normalized distance value that represents the glyph/icon edge (0.5 for sprites, 0.75 for Fontnik/Mapbox PBF glyphs). */
  edge?: number
}

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1

// Reusable 256-entry packed RGBA lookup table: every SDF alpha input byte is
// 0..255, so computing smoothstep + halo blending 256 times instead of once
// per pixel turns a 4,096-pixel glyph/icon render into a flat LUT copy.
const SDF_LUT_U32 = new Uint32Array(256)
const SDF_LUT_U8 = new Uint8Array(SDF_LUT_U32.buffer)

function fillSdfLut(options: SdfRenderOptions, defaultEdge: number): number {
  const fill = parseColor(options.color)
  const haloWidth = options.haloWidth ?? 0
  const halo = options.haloColor && haloWidth > 0 ? parseColor(options.haloColor) : null
  const edge = options.edge ?? defaultEdge
  const haloEdge = halo ? Math.max(0.02, edge - haloWidth / 16) : 0
  const band = 0.06
  const invBand2 = 1 / (2 * band)
  const f0 = edge - band
  const h0 = haloEdge - band
  const fr = fill[0]
  const fg = fill[1]
  const fb = fill[2]
  const hr = halo ? halo[0] : 0
  const hg = halo ? halo[1] : 0
  const hb = halo ? halo[2] : 0

  // Smallest alpha byte that produces a non-zero output pixel (lets callers skip transparent background pixels cheaply).
  let minNonZero = 256
  for (let d = 0; d < 256; d++) {
    const distance = d / 255
    let ti = (distance - f0) * invBand2
    if (ti <= 0) ti = 0
    else if (ti >= 1) ti = 1
    else ti = ti * ti * (3 - 2 * ti)

    let to = 0
    if (halo) {
      to = (distance - h0) * invBand2
      if (to <= 0) to = 0
      else if (to >= 1) to = 1
      else to = to * to * (3 - 2 * to)
    }

    const alpha = ti + to * (1 - ti)
    if (alpha <= 0) {
      SDF_LUT_U32[d] = 0
      continue
    }
    if (d < minNonZero) minNonZero = d
    const aByte = Math.round(alpha * 255)
    let r: number
    let g: number
    let b: number
    if (halo) {
      const weight = to * (1 - ti)
      const invA = 1 / alpha
      r = Math.round((fr * ti + hr * weight) * invA)
      g = Math.round((fg * ti + hg * weight) * invA)
      b = Math.round((fb * ti + hb * weight) * invA)
    }
    else {
      r = fr
      g = fg
      b = fb
    }
    const o = d * 4
    SDF_LUT_U8[o] = r
    SDF_LUT_U8[o + 1] = g
    SDF_LUT_U8[o + 2] = b
    SDF_LUT_U8[o + 3] = aByte
  }
  return minNonZero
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
  const minNonZero = fillSdfLut(options, 0.5)
  const total = width * height
  if (minNonZero >= 256)
    return

  if (IS_LITTLE_ENDIAN && (out.byteOffset & 3) === 0) {
    const out32 = new Uint32Array(out.buffer, out.byteOffset, total)
    for (let i = 0; i < total; i++) {
      const d = alphaField[i]!
      if (d < minNonZero)
        continue
      out32[i] = SDF_LUT_U32[d]!
    }
    return
  }

  for (let i = 0; i < total; i++) {
    const d = alphaField[i]!
    if (d < minNonZero)
      continue
    const src = d * 4
    const dst = i * 4
    out[dst] = SDF_LUT_U8[src]!
    out[dst + 1] = SDF_LUT_U8[src + 1]!
    out[dst + 2] = SDF_LUT_U8[src + 2]!
    out[dst + 3] = SDF_LUT_U8[src + 3]!
  }
}

/**
 * Colour one RGBA distance field directly into a caller-supplied RGBA buffer
 * (avoiding intermediate buffer allocation + copy when writing to ImageData).
 */
export function renderSdfPixelsInto(
  field: Uint8ClampedArray,
  out: Uint8ClampedArray,
  width: number,
  height: number,
  options: SdfRenderOptions,
): void {
  const total = width * height
  const minNonZero = fillSdfLut(options, 0.5)
  if (minNonZero >= 256)
    return

  if (IS_LITTLE_ENDIAN && (out.byteOffset & 3) === 0) {
    const out32 = new Uint32Array(out.buffer, out.byteOffset, total)
    for (let i = 0, aIdx = 3; i < total; i++, aIdx += 4) {
      const d = field[aIdx]!
      if (d < minNonZero)
        continue
      out32[i] = SDF_LUT_U32[d]!
    }
    return
  }

  for (let i = 0, o = 0; i < total; i++, o += 4) {
    const d = field[o + 3]!
    if (d < minNonZero)
      continue
    const src = d * 4
    out[o] = SDF_LUT_U8[src]!
    out[o + 1] = SDF_LUT_U8[src + 1]!
    out[o + 2] = SDF_LUT_U8[src + 2]!
    out[o + 3] = SDF_LUT_U8[src + 3]!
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
  renderSdfPixelsInto(field, out, width, height, options)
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
