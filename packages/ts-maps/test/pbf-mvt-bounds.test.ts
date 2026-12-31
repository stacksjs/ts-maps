import { describe, expect, test } from 'bun:test'
import { VectorTileFeature } from '../src/core-map/mvt/VectorTileFeature'
import { decodeCompactDirectory } from '../src/core-map/pmtiles/directory'
import { PBF_BYTES, Pbf } from '../src/core-map/proto/Pbf'

describe('Pbf & MVT bounds hardening', () => {
  test('rejects truncated varint at EOF', () => {
    const pbf = new Pbf(new Uint8Array([0x80]))
    expect(() => pbf.readVarint()).toThrow(RangeError)
  })

  test('rejects truncated string without NUL over-read', () => {
    const pbf = new Pbf(new Uint8Array([10, 0x61, 0x62]))
    expect(() => pbf.readString()).toThrow(RangeError)
  })

  test('rejects huge packed varint length without looping past EOF', () => {
    const w = new Pbf()
    w.writeVarint(0x7FFFFFFF)
    const buf = w.finish()
    const pbf = new Pbf(buf)
    pbf.type = PBF_BYTES
    expect(() => pbf.readPackedVarint()).toThrow(RangeError)
  })

  test('rejects MVT CMD_CLOSE_PATH with repeat count > 1', () => {
    // Build a feature message with tag 4 (geometry) containing ClosePath (7) with count=268435455
    const geom = new Pbf()
    geom.writeVarint((268_435_455 << 3) | 7)
    const geomBytes = geom.finish()

    const feat = new Pbf()
    feat.writeBytesField(4, geomBytes)
    const featBytes = feat.finish()

    const pbf = new Pbf(featBytes)
    const f = new VectorTileFeature(pbf, featBytes.length, 4096, [], [])
    expect(() => f.loadGeometry()).toThrow(/Invalid ClosePath count/)
    expect(() => f.bbox()).toThrow(/Invalid ClosePath count/)
  })

  test('rejects truncated MVT tagsEnd length', () => {
    const feat = new Pbf()
    feat.writeTag(2, PBF_BYTES)
    feat.writeVarint(999999)
    const bytes = feat.finish()
    const pbf = new Pbf(bytes)
    expect(() => new VectorTileFeature(pbf, bytes.length, 4096, [], [])).toThrow(RangeError)
  })

  test('rejects PMTiles compact directory with first entry relative offset 0', () => {
    const w = new Pbf()
    w.writeVarint(1) // count = 1
    w.writeVarint(0) // tileId delta
    w.writeVarint(1) // runLength
    w.writeVarint(100) // length
    w.writeVarint(0) // invalid offset 0 on i === 0
    expect(() => decodeCompactDirectory(w.finish())).toThrow(/Corrupt PMTiles directory/)
  })
})
