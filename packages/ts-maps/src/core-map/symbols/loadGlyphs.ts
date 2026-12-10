import { Pbf } from '../proto/Pbf'

/**
 * Load a style's glyph ranges.
 *
 * A style points at glyphs with a template — `"glyphs":
 * "https://example.com/fonts/{fontstack}/{range}.pbf"` — serving signed
 * distance fields in 256-codepoint blocks. ts-maps rasterises text from system
 * fonts, which is sharper on a 2D canvas and needs no network at all, so this
 * is not how labels are drawn. What it is for is the case that cannot be
 * served locally: a style whose typeface the viewer does not have installed.
 *
 * Ranges are fetched on demand and cached, because a stack is 65,536 code
 * points and a map shows a handful of blocks.
 *
 * Wire format (Mapbox `glyphs.proto`):
 *   1 fontstack { 1 name, 2 range, 3 glyph { 1 id, 2 bitmap, 3 width,
 *                 4 height, 5 left, 6 top, 7 advance } }
 */

export interface Glyph {
  id: number
  /**
   * Alpha-only SDF, `(width + 6) * (height + 6)` bytes — the 3px border
   * Mapbox bakes around every glyph. Empty for a space.
   */
  bitmap?: Uint8Array
  width: number
  height: number
  left: number
  top: number
  advance: number
}

export type GlyphRange = Map<number, Glyph>

export interface LoadGlyphsOptions {
  signal?: AbortSignal
  /** Swapped out in tests. Defaults to the global `fetch`. */
  fetch?: typeof globalThis.fetch
}

/** The border Mapbox bakes around each glyph's distance field. */
export const GLYPH_BORDER = 3

/** Fill `{fontstack}` and `{range}` in a glyphs template. */
export function glyphUrl(template: string, fontstack: string, rangeStart: number): string {
  const range = `${rangeStart}-${rangeStart + 255}`
  return template
    .replace('{fontstack}', encodeURIComponent(fontstack))
    .replace('{range}', range)
}

/** The 256-codepoint block a character falls in. */
export function rangeStartFor(codePoint: number): number {
  return Math.floor(codePoint / 256) * 256
}

let glyphSlowPos = 0

function readGlyphVarintSlow(bytes: Uint8Array, startPos: number): number {
  const pbf = new Pbf(bytes)
  pbf.pos = startPos
  const val = pbf.readVarint()
  glyphSlowPos = pbf.pos
  return val
}

function skipGlyphFieldSlow(bytes: Uint8Array, startPos: number, tagVal: number): number {
  const pbf = new Pbf(bytes)
  pbf.pos = startPos
  pbf.type = tagVal & 0x7
  pbf.skip(tagVal)
  return pbf.pos
}

/** Decode one `glyphs.proto` message. */
export function decodeGlyphPbf(bytes: Uint8Array): GlyphRange {
  const glyphs: GlyphRange = new Map()
  const len = bytes.length
  let pos = 0

  // Keep `pos` uncaptured by closures so the JIT holds it in a CPU register.
  while (pos < len) {
    let b = bytes[pos++]!
    let value = b & 0x7F
    if (b >= 0x80) {
      b = bytes[pos++]!
      value |= (b & 0x7F) << 7
      if (b >= 0x80) {
        value = readGlyphVarintSlow(bytes, pos - 2)
        pos = glyphSlowPos
      }
    }
    const tag = value >> 3
    if (tag !== 1) {
      pos = skipGlyphFieldSlow(bytes, pos, value)
      continue
    }

    // fontstack — length-delimited.
    b = bytes[pos++]!
    let stackLen = b & 0x7F
    if (b >= 0x80) {
      b = bytes[pos++]!
      stackLen |= (b & 0x7F) << 7
      if (b >= 0x80) {
        stackLen = readGlyphVarintSlow(bytes, pos - 2)
        pos = glyphSlowPos
      }
    }
    const stackEnd = pos + stackLen
    while (pos < stackEnd) {
      b = bytes[pos++]!
      let sv = b & 0x7F
      if (b >= 0x80) {
        b = bytes[pos++]!
        sv |= (b & 0x7F) << 7
        if (b >= 0x80) {
          sv = readGlyphVarintSlow(bytes, pos - 2)
          pos = glyphSlowPos
        }
      }
      const stackTag = sv >> 3

      if (stackTag !== 3) {
        const wire = sv & 0x7
        if (wire === 2) {
          b = bytes[pos++]!
          let skipLen = b & 0x7F
          if (b >= 0x80) {
            b = bytes[pos++]!
            skipLen |= (b & 0x7F) << 7
            if (b >= 0x80) {
              skipLen = readGlyphVarintSlow(bytes, pos - 2)
              pos = glyphSlowPos
            }
          }
          pos += skipLen
        }
        else {
          pos = skipGlyphFieldSlow(bytes, pos, sv)
        }
        continue
      }

      b = bytes[pos++]!
      let glyphLen = b & 0x7F
      if (b >= 0x80) {
        b = bytes[pos++]!
        glyphLen |= (b & 0x7F) << 7
        if (b >= 0x80) {
          glyphLen = readGlyphVarintSlow(bytes, pos - 2)
          pos = glyphSlowPos
        }
      }
      const glyphEnd = pos + glyphLen
      let id = 0
      let bitmap: Uint8Array | undefined
      let width = 0
      let height = 0
      let left = 0
      let top = 0
      let advance = 0

      while (pos < glyphEnd) {
        b = bytes[pos++]!
        let gv = b & 0x7F
        if (b >= 0x80) {
          b = bytes[pos++]!
          gv |= (b & 0x7F) << 7
          if (b >= 0x80) {
            gv = readGlyphVarintSlow(bytes, pos - 2)
            pos = glyphSlowPos
          }
        }
        const gTag = gv >> 3

        if (gTag === 2) {
          b = bytes[pos++]!
          let bLen = b & 0x7F
          if (b >= 0x80) {
            b = bytes[pos++]!
            bLen |= (b & 0x7F) << 7
            if (b >= 0x80) {
              bLen = readGlyphVarintSlow(bytes, pos - 2)
              pos = glyphSlowPos
            }
          }
          bitmap = bytes.subarray(pos, pos + bLen)
          pos += bLen
        }
        else if (gTag >= 1 && gTag <= 7) {
          b = bytes[pos++]!
          let v = b & 0x7F
          if (b >= 0x80) {
            b = bytes[pos++]!
            v |= (b & 0x7F) << 7
            if (b >= 0x80) {
              v = readGlyphVarintSlow(bytes, pos - 2)
              pos = glyphSlowPos
            }
          }
          if (gTag === 1)
            id = v
          else if (gTag === 3)
            width = v
          else if (gTag === 4)
            height = v
          else if (gTag === 5)
            left = (v >>> 1) ^ (-(v & 1))
          else if (gTag === 6)
            top = (v >>> 1) ^ (-(v & 1))
          else
            advance = v
        }
        else {
          pos = skipGlyphFieldSlow(bytes, pos, gv)
        }
      }

      pos = glyphEnd
      const glyph: Glyph = bitmap !== undefined
        ? { id, bitmap, width, height, left, top, advance }
        : { id, width, height, left, top, advance }
      glyphs.set(id, glyph)
    }

    pos = stackEnd
  }

  return glyphs
}

/**
 * Fetches glyph ranges and remembers them.
 *
 * One instance per map. A range in flight is shared rather than fetched twice,
 * which matters when several tiles decode at once and all want the same block.
 */
const MAX_CACHED_GLYPH_RANGES = 256

export class GlyphSource {
  private _template: string
  private _fetch: typeof globalThis.fetch
  private _ranges: Map<string, GlyphRange>
  private _pending: Map<string, Promise<GlyphRange>>
  private _maxRanges: number

  constructor(template: string, options: LoadGlyphsOptions & { maxRanges?: number } = {}) {
    this._template = template
    this._fetch = options.fetch ?? globalThis.fetch
    this._ranges = new Map()
    this._pending = new Map()
    this._maxRanges = options.maxRanges ?? MAX_CACHED_GLYPH_RANGES
  }

  /** A glyph, if its range has already been loaded. Never fetches. */
  get(fontstack: string, codePoint: number): Glyph | undefined {
    const key = `${fontstack}/${codePoint & ~255}`
    const range = this._ranges.get(key)
    if (range) {
      // Only refresh LRU order when the cache is near capacity.
      if (this._ranges.size >= this._maxRanges) {
        this._ranges.delete(key)
        this._ranges.set(key, range)
      }
      return range.get(codePoint)
    }
    return undefined
  }

  /** True once the block containing `codePoint` is in memory. */
  has(fontstack: string, codePoint: number): boolean {
    return this._ranges.has(`${fontstack}/${rangeStartFor(codePoint)}`)
  }

  /** Load the block containing `codePoint`, or hand back the one in flight. */
  async load(fontstack: string, codePoint: number, signal?: AbortSignal): Promise<GlyphRange> {
    const start = rangeStartFor(codePoint)
    const key = `${fontstack}/${start}`

    const cached = this._ranges.get(key)
    if (cached) {
      this._ranges.delete(key)
      this._ranges.set(key, cached)
      return cached
    }

    const inFlight = this._pending.get(key)
    if (inFlight)
      return inFlight

    const request = (async (): Promise<GlyphRange> => {
      const url = glyphUrl(this._template, fontstack, start)
      const response = await this._fetch(url, { signal })
      if (!response.ok)
        throw new Error(`HTTP ${response.status} fetching glyphs ${url}`)

      const range = decodeGlyphPbf(new Uint8Array(await response.arrayBuffer()))
      this._ranges.set(key, range)
      while (this._ranges.size > this._maxRanges)
        this._ranges.delete(this._ranges.keys().next().value!)
      this._pending.delete(key)
      return range
    })()

    this._pending.set(key, request)

    // A failed range must not poison the cache — a later attempt should be
    // able to retry rather than inherit the rejection.
    request.catch(() => this._pending.delete(key))
    return request
  }

  /** Load every range a run of text needs. */
  async loadForText(fontstack: string, text: string, signal?: AbortSignal): Promise<void> {
    const starts = new Set<number>()
    for (const ch of text)
      starts.add(rangeStartFor(ch.codePointAt(0) ?? 0))

    await Promise.all([...starts].map(start => this.load(fontstack, start, signal)))
  }

  /** Drop all cached glyph ranges (e.g. on map removal or style reset). */
  clear(): void {
    this._ranges.clear()
    this._pending.clear()
  }

  /** Ranges currently held, for diagnostics. */
  get size(): number {
    return this._ranges.size
  }
}
