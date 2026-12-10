import type { Occluder } from '../../src/core-map/symbols/BuildingOcclusion'
import type { CollisionBox } from '../../src/core-map/symbols/CollisionIndex'
import type { BenchmarkResult } from '../runner'
import { OccluderIndex } from '../../src/core-map/symbols/BuildingOcclusion'
import { CollisionIndex } from '../../src/core-map/symbols/CollisionIndex'
import { poleOfInaccessibility } from '../../src/core-map/symbols/polylabel'
import { runBenchmark } from '../runner'

function mulberry32(seed: number): () => number {
  let s = seed | 0
  return () => {
    s = (s + 0x6D2B79F5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function runSymbolsSuite(): BenchmarkResult[] {
  const results: BenchmarkResult[] = []

  // CollisionIndex: insert + hit test + owner eviction
  results.push(runBenchmark(
    'symbols.collision-400-cycle',
    () => {
      const rand = mulberry32(101)
      const boxes: CollisionBox[] = []
      for (let i = 0; i < 400; i++) {
        const x = rand() * 1024
        const y = rand() * 1024
        boxes.push({
          minX: x,
          minY: y,
          maxX: x + 48 + rand() * 64,
          maxY: y + 16 + rand() * 8,
          priority: i % 10,
          owner: `14/${i & 3}/${(i >> 2) & 3}`,
        })
      }
      return { index: new CollisionIndex({ cellSize: 64 }), boxes }
    },
    ({ index, boxes }) => {
      index.clear()
      for (let i = 0; i < boxes.length; i++)
        index.tryInsert(boxes[i]!)
      index.removeOwner('14/0/0')
      index.removeOwner('14/1/1')
    },
    { warmup: 5, iterations: 800, budgetMs: 250 },
  ))

  // Polylabel on concave L-shaped + courtyard polygons
  results.push(runBenchmark(
    'symbols.polylabel-concave-10',
    () => {
      const polys: Array<Array<Array<{ x: number, y: number }>>> = []
      for (let i = 0; i < 10; i++) {
        const s = 80 + i * 20
        // L-shaped polygon with a courtyard hole
        polys.push([
          [
            { x: 0, y: 0 },
            { x: s, y: 0 },
            { x: s, y: s * 0.35 },
            { x: s * 0.45, y: s * 0.35 },
            { x: s * 0.45, y: s },
            { x: 0, y: s },
          ],
          [
            { x: s * 0.12, y: s * 0.12 },
            { x: s * 0.12, y: s * 0.25 },
            { x: s * 0.3, y: s * 0.25 },
            { x: s * 0.3, y: s * 0.12 },
          ],
        ])
      }
      return polys
    },
    (polys) => {
      for (let i = 0; i < polys.length; i++)
        poleOfInaccessibility(polys[i]!, 1)
    },
    { warmup: 5, iterations: 600, budgetMs: 250 },
  ))

  // BuildingOcclusion: 100 label sight-lines + 20 3D picks against 600 buildings
  results.push(runBenchmark(
    'symbols.occlusion-blocks-100',
    () => {
      const rand = mulberry32(202)
      const buildings: Occluder[] = []
      for (let i = 0; i < 600; i++) {
        const x = rand() * 480
        const y = rand() * 480
        const w = 10 + rand() * 24
        const h = 10 + rand() * 24
        buildings.push({
          ring: new Float32Array([x, y, x + w, y, x + w, y + h, x, y + h]),
          minX: x,
          minY: y,
          maxX: x + w,
          maxY: y + h,
          top: 15 + rand() * 120,
          base: 0,
        })
      }
      const index = new OccluderIndex(buildings, 512)
      const queries = Array.from({ length: 100 }, () => ({
        ax: rand() * 512,
        ay: rand() * 512,
      }))
      return { index, queries }
    },
    ({ index, queries }) => {
      for (let i = 0; i < queries.length; i++) {
        const q = queries[i]!
        index.blocks(q.ax, q.ay, 256, 900, 520, 1.4)
      }
    },
    { warmup: 5, iterations: 600, budgetMs: 250 },
  ))

  results.push(runBenchmark(
    'symbols.occlusion-pick-50',
    () => {
      const rand = mulberry32(303)
      const buildings: Occluder[] = []
      for (let i = 0; i < 600; i++) {
        const x = rand() * 480
        const y = rand() * 480
        const w = 10 + rand() * 24
        const h = 10 + rand() * 24
        buildings.push({
          ring: new Float32Array([x, y, x + w, y, x + w, y + h, x, y + h]),
          minX: x,
          minY: y,
          maxX: x + w,
          maxY: y + h,
          top: 15 + rand() * 120,
          base: 0,
        })
      }
      const index = new OccluderIndex(buildings, 512)
      const queries = Array.from({ length: 50 }, () => ({
        ax: rand() * 512,
        ay: rand() * 512,
      }))
      return { index, queries }
    },
    ({ index, queries }) => {
      for (let i = 0; i < queries.length; i++) {
        const q = queries[i]!
        index.pick(q.ax, q.ay, 256, 900, 520, 1.4)
      }
    },
    { warmup: 5, iterations: 600, budgetMs: 250 },
  ))

  return results
}
