import type { BenchmarkResult } from '../runner'
import { VectorTile } from '../../src/core-map/mvt/VectorTile'
import { Pbf } from '../../src/core-map/proto/Pbf'
import { decodeMvtFlat } from '../../src/core-map/workers/decodeMvtFlat'
import { runBenchmark } from '../runner'

function buildSyntheticMvtTile(featureCount: number): Uint8Array {
  const tilePbf = new Pbf()

  const writeLayer = (name: string, count: number, type: number): void => {
    tilePbf.writeMessage(3, (_v, p) => {
      p.writeVarintField(15, 2)
      p.writeStringField(1, name)
      p.writeVarintField(5, 4096)

      // Shared key/value tables
      const keys = ['class', 'subclass', 'name', 'render_height', 'oneway']
      for (const k of keys) p.writeStringField(3, k)
      const vals = ['primary', 'secondary', 'residential', 'building', 'park', 'Main Street', 'Broadway', 'Oak Avenue']
      for (const v of vals) {
        p.writeMessage(4, (_vv, vp) => {
          vp.writeStringField(1, v)
        }, null)
      }
      for (let h = 10; h <= 60; h += 10) {
        p.writeMessage(4, (_vv, vp) => {
          vp.writeVarintField(4, h)
        }, null)
      }

      for (let f = 0; f < count; f++) {
        p.writeMessage(2, (_fv, fp) => {
          fp.writeVarintField(1, f + 1)
          fp.writePackedVarint(2, [0, f % 5, 2, 5 + (f % 3), 3, 8 + (f % 6)])
          fp.writeVarintField(3, type)

          const geom: number[] = []
          const ox = (f * 73) % 3800
          const oy = (f * 137) % 3800
          const zz = (n: number): number => (n << 1) ^ (n >> 31)
          if (type === 3) {
            // 5-vertex rectangle polygon
            geom.push((1 << 3) | 1, zz(ox), zz(oy))
            geom.push((3 << 3) | 2, zz(40), zz(0), zz(0), zz(32), zz(-40), zz(0))
            geom.push((1 << 3) | 7)
          }
          else {
            // 12-vertex road linestring
            geom.push((1 << 3) | 1, zz(ox), zz(oy))
            geom.push((11 << 3) | 2)
            for (let k = 0; k < 11; k++)
              geom.push(zz(18), zz((k & 1) ? 7 : -5))
          }
          fp.writePackedVarint(4, geom)
        }, null)
      }
    }, null)
  }

  writeLayer('building', Math.floor(featureCount * 0.65), 3)
  writeLayer('transportation', Math.floor(featureCount * 0.35), 2)
  return tilePbf.finish()
}

export function runMvtSuite(): BenchmarkResult[] {
  const results: BenchmarkResult[] = []

  results.push(runBenchmark(
    'mvt.decodeMvtFlat-500features',
    () => buildSyntheticMvtTile(500),
    (bytes) => {
      decodeMvtFlat(bytes)
    },
    { warmup: 5, iterations: 400, budgetMs: 300 },
  ))

  results.push(runBenchmark(
    'mvt.vectorTile-500features-loadGeom',
    () => buildSyntheticMvtTile(500),
    (bytes) => {
      const tile = new VectorTile(new Pbf(bytes))
      for (const name of Object.keys(tile.layers)) {
        const layer = tile.layers[name]!
        for (let i = 0; i < layer.length; i++)
          layer.feature(i).loadGeometry()
      }
    },
    { warmup: 5, iterations: 300, budgetMs: 300 },
  ))

  return results
}
