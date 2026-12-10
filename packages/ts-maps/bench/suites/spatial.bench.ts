import type { BBox } from '../../src/core-map/geometry/RTree'
import type { LatLngLike } from '../../src/core-map/services/types'
import type { BenchmarkResult } from '../runner'
import { Bounds } from '../../src/core-map/geometry/Bounds'
import { simplify } from '../../src/core-map/geometry/LineUtil'
import { Point } from '../../src/core-map/geometry/Point'
import { clipPolygon } from '../../src/core-map/geometry/PolyUtil'
import { RTree } from '../../src/core-map/geometry/RTree'
import { KDBush } from '../../src/core-map/layer/GeoJSONClusterSource'
import { decodePolyline, encodePolyline } from '../../src/core-map/services/polyline'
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

export function runSpatialSuite(): BenchmarkResult[] {
  const results: BenchmarkResult[] = []

  // LineUtil.simplify on a 1,000-vertex noisy route
  results.push(runBenchmark(
    'spatial.line-simplify-1000',
    () => {
      const rand = mulberry32(17)
      const pts: Point[] = []
      for (let i = 0; i < 1000; i++)
        pts.push(new Point(i * 1.5, Math.sin(i * 0.08) * 35 + (rand() - 0.5) * 4))
      return pts
    },
    (pts) => {
      simplify(pts, 2.5)
    },
    { warmup: 10, iterations: 10_000, budgetMs: 350 },
  ))

  // PolyUtil.clipPolygon on mix of fully inside, crossing, and fully outside polygons
  results.push(runBenchmark(
    'spatial.clipPolygon-60',
    () => {
      const bounds = new Bounds(new Point(0, 0), new Point(256, 256))
      const polys: Point[][] = []
      for (let i = 0; i < 60; i++) {
        const mode = i % 3
        const ox = mode === 0 ? 40 + (i % 10) * 12 : mode === 1 ? -20 : 320
        const oy = mode === 0 ? 40 + (i % 10) * 12 : mode === 1 ? 100 : 320
        polys.push([
          new Point(ox, oy),
          new Point(ox + 60, oy),
          new Point(ox + 60, oy + 45),
          new Point(ox + 30, oy + 55),
          new Point(ox, oy + 45),
        ])
      }
      return { bounds, polys }
    },
    ({ bounds, polys }) => {
      for (let i = 0; i < polys.length; i++)
        clipPolygon(polys[i]!, bounds)
    },
    { warmup: 10, iterations: 10_000, budgetMs: 350 },
  ))

  // KDBush range + within queries over 5,000 clustered points
  results.push(runBenchmark(
    'spatial.kdbush-5000-queries',
    () => {
      const rand = mulberry32(88)
      const tree = new KDBush(5000, 64)
      for (let i = 0; i < 5000; i++)
        tree.add(rand(), rand())
      tree.finish()
      const queries = Array.from({ length: 25 }, () => ({
        x: 0.1 + rand() * 0.8,
        y: 0.1 + rand() * 0.8,
      }))
      return { tree, queries }
    },
    ({ tree, queries }) => {
      for (let i = 0; i < queries.length; i++) {
        const q = queries[i]!
        tree.range(q.x - 0.04, q.y - 0.04, q.x + 0.04, q.y + 0.04)
        tree.within(q.x, q.y, 0.03)
      }
    },
    { warmup: 10, iterations: 3_000, budgetMs: 350 },
  ))

  // RTree bbox search over 2,000 features
  results.push(runBenchmark(
    'spatial.rtree-2000-search',
    () => {
      const rand = mulberry32(99)
      const tree = new RTree<number>()
      const entries: Array<{ bbox: BBox, data: number }> = []
      for (let i = 0; i < 2000; i++) {
        const x = rand() * 1000
        const y = rand() * 1000
        entries.push({ bbox: [x, y, x + 5 + rand() * 15, y + 5 + rand() * 15], data: i })
      }
      tree.load(entries)
      const queries: BBox[] = Array.from({ length: 20 }, () => {
        const x = rand() * 900
        const y = rand() * 900
        return [x, y, x + 80, y + 80]
      })
      return { tree, queries }
    },
    ({ tree, queries }) => {
      for (let i = 0; i < queries.length; i++)
        tree.search(queries[i]!)
    },
    { warmup: 10, iterations: 5_000, budgetMs: 350 },
  ))

  // Polyline encode + decode (500-point route)
  results.push(runBenchmark(
    'spatial.polyline-500-roundtrip',
    () => {
      const pts: LatLngLike[] = []
      for (let i = 0; i < 500; i++) {
        pts.push({
          lat: 37.7749 + i * 0.00045 + Math.sin(i * 0.15) * 0.0002,
          lng: -122.4194 + i * 0.00038 + Math.cos(i * 0.12) * 0.0002,
        })
      }
      const encoded = encodePolyline(pts, 6)
      return { pts, encoded }
    },
    ({ pts, encoded }) => {
      encodePolyline(pts, 6)
      decodePolyline(encoded, 6)
    },
    { warmup: 10, iterations: 5_000, budgetMs: 350 },
  ))

  return results
}
