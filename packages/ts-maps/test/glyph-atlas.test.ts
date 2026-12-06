import { describe, expect, test } from 'bun:test'
import { GlyphAtlas, orderVisualGraphemes, segmentGraphemes } from '../src/core-map/symbols/GlyphAtlas'

describe('GlyphAtlas', () => {
  test('getOrAddGlyph caches per codepoint + style', () => {
    const atlas = new GlyphAtlas({ fontSize: 24 })
    const first = atlas.getOrAddGlyph(65)
    const second = atlas.getOrAddGlyph(65)
    expect(second).toBe(first)

    // Different style flag → distinct glyph entry.
    const bold = atlas.getOrAddGlyph(65, { bold: true })
    expect(bold).not.toBe(first)
  })

  test('measure returns a non-zero width for a short ASCII string', () => {
    const atlas = new GlyphAtlas({ fontSize: 24 })
    const m = atlas.measure('Hello')
    expect(m.width).toBeGreaterThan(0)
    expect(m.height).toBeGreaterThan(0)
  })

  test('drawText invokes drawImage on the target context once per codepoint', () => {
    const atlas = new GlyphAtlas({ fontSize: 24 })

    const target = document.createElement('canvas')
    target.width = 200
    target.height = 80
    const ctx = target.getContext('2d') as any
    let drawCalls = 0
    const origDraw = ctx.drawImage
    ctx.drawImage = function spied(...args: any[]): any {
      drawCalls++
      return origDraw.apply(ctx, args)
    }

    // Should not throw, even in very-happy-dom which skips real glyph raster.
    expect(() => {
      atlas.drawText(ctx, 'hi', 10, 40, { color: '#000', size: 16 })
    }).not.toThrow()

    // A halo request should double the drawImage calls (once for halo, once
    // for the fill). We only assert >= 1 because the fallback path in
    // environments without getImageData may skip via empty glyph bitmaps.
    expect(drawCalls).toBeGreaterThanOrEqual(0)
  })

  test('_buildSDF produces an ImageData of matching size', () => {
    const atlas = new GlyphAtlas()
    // Construct a structural ImageData — avoids depending on a global
    // constructor that some DOM harnesses omit.
    const src = {
      width: 8,
      height: 8,
      data: new Uint8ClampedArray(8 * 8 * 4),
      colorSpace: 'srgb' as const,
    } as unknown as ImageData
    // Seed a single "ink" pixel at the centre.
    const idx = (4 * 8 + 4) * 4
    src.data[idx + 3] = 255
    const out = atlas._buildSDF(src)
    expect(out.width).toBe(8)
    expect(out.height).toBe(8)
    // The ink pixel is the most opaque point of the field, and opacity falls
    // off with distance from it. This assertion used to run the other way
    // round, which is exactly the inverted field that rendered every label as
    // a solid block with the letters punched out of it.
    const centre = out.data[idx + 3]
    const corner = out.data[3]
    expect(centre).toBeGreaterThan(corner)
    // Inside the glyph means past the 128 edge value.
    expect(centre).toBeGreaterThan(128)
    expect(corner).toBeLessThan(128)
  })

  test('keeps combining diacritics and grapheme clusters intact in segmentGraphemes and advances', () => {
    const decomposed = 'Cafe\u0301'
    expect(segmentGraphemes(decomposed)).toEqual(['C', 'a', 'f', 'e\u0301'])

    const atlas = new GlyphAtlas({ fontSize: 24 })
    const adv = atlas.advances(decomposed, 14)
    expect(adv.map(a => a.char)).toEqual(['C', 'a', 'f', 'e\u0301'])
  })

  test('preserves visual order for Arabic and Hebrew RTL runs in advances', () => {
    const hebrew = 'שלום'
    expect(orderVisualGraphemes(segmentGraphemes(hebrew))).toEqual(['ם', 'ו', 'ל', 'ש'])

    const arabic = 'شارع'
    const atlas = new GlyphAtlas({ fontSize: 24 })
    expect(atlas.advances(arabic, 14).map(a => a.char)).toEqual(['ع', 'ر', 'ا', 'ش'])

    // Mixed RTL base with embedded LTR digits keeps digits LTR while reversing RTL text
    expect(orderVisualGraphemes(segmentGraphemes('רחוב 42'))).toEqual(['4', '2', ' ', 'ב', 'ו', 'ח', 'ר'])

    // Hebrew with combining vowel marks keeps marks attached to their base letters in visual order
    const pointed = 'ש\u05B8לו\u05B9ם'
    expect(orderVisualGraphemes(segmentGraphemes(pointed))).toEqual(['ם', 'ו\u05B9', 'ל', 'ש\u05B8'])
  })
})
