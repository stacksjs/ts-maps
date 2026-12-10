import type { BuildingFootprint } from '../../src/core-map/renderer/webgl/BuildingOverlay'
import type { BenchmarkResult } from '../runner'
import { Bounds } from '../../src/core-map/geometry/Bounds'
import * as LineUtil from '../../src/core-map/geometry/LineUtil'
import { Point } from '../../src/core-map/geometry/Point'
import { composeTileUrl, getSubdomain } from '../../src/core-map/layer/tile/urlTemplate'
import { Polyline } from '../../src/core-map/layer/vector/Polyline'
import { Pbf } from '../../src/core-map/proto/Pbf'
import { buildBuildingMesh, patchPrism } from '../../src/core-map/renderer/webgl/BuildingOverlay'
import { compile, convertLegacyFilter } from '../../src/core-map/style-spec/expressions'
import { decodeGlyphPbf } from '../../src/core-map/symbols/loadGlyphs'
import { runBenchmark } from '../runner'

function buildSyntheticGlyphPbf(glyphCount: number): Uint8Array {
  const pbf = new Pbf()
  pbf.writeMessage(1, (_v, sp) => {
    sp.writeStringField(1, 'Noto Sans Regular')
    sp.writeStringField(2, '0-255')
    const bmp = new Uint8Array(24 * 24)
    for (let i = 0; i < bmp.length; i++)
      bmp[i] = (i * 13) & 255
    for (let id = 0; id < glyphCount; id++) {
      sp.writeMessage(3, (_gv, gp) => {
        gp.writeVarintField(1, id)
        if (id !== 32)
          gp.writeBytesField(2, bmp)
        gp.writeVarintField(3, 18)
        gp.writeVarintField(4, 18)
        gp.writeSVarintField(5, -2)
        gp.writeSVarintField(6, 14)
        gp.writeVarintField(7, 16)
      }, null)
    }
  }, null)
  return pbf.finish()
}

export function runRuntimeSuite(): BenchmarkResult[] {
  const results: BenchmarkResult[] = []

  // 1. PBF glyph range decoding (256 glyphs)
  results.push(runBenchmark(
    'glyphs.decodeGlyphPbf-256',
    () => buildSyntheticGlyphPbf(256),
    (bytes) => {
      return decodeGlyphPbf(bytes).size
    },
    { warmup: 10, iterations: 600, budgetMs: 300 },
  ))

  // 2. Tile URL template composition + subdomain selection (2,000 URLs)
  results.push(runBenchmark(
    'tiles.composeTileUrl-2000',
    () => {
      const coords = Array.from({ length: 2000 }, (_, i) => ({
        x: 16300 + (i % 50),
        y: 10850 + ((i / 50) | 0),
        z: 15,
      }))
      return { template: 'https://{s}.tiles.mapshq.org/v1/{z}/{x}/{y}{r}.pbf', subdomains: 'abcd', coords }
    },
    ({ template, subdomains, coords }) => {
      let totalLen = 0
      for (let i = 0; i < coords.length; i++) {
        const c = coords[i]!
        const url = composeTileUrl(template, {
          x: c.x,
          y: c.y,
          z: c.z,
          s: getSubdomain(c, subdomains),
          r: '@2x',
        })
        totalLen += url.length
      }
      return totalLen
    },
    { warmup: 5, iterations: 300, budgetMs: 300 },
  ))

  // 3. Legacy filter upgrade (200 nested legacy + modern filters)
  results.push(runBenchmark(
    'expressions.legacyFilter-200',
    () => Array.from({ length: 200 }, (_, i) => {
      if (i % 2 === 0) {
        return ['all', ['==', '$type', 'LineString'], ['in', 'class', 'primary', 'secondary', 'tertiary'], ['!has', 'brunnel']]
      }
      return ['all', ['==', ['geometry-type'], 'Polygon'], ['>=', ['get', 'render_height'], 10]]
    }),
    (filters) => {
      let count = 0
      for (let i = 0; i < filters.length; i++)
        count += convertLegacyFilter(filters[i]!).length
      return count
    },
    { warmup: 10, iterations: 1000, budgetMs: 300 },
  ))

  // 4. Type assertion & color coercion expressions across 200 features
  results.push(runBenchmark(
    'expressions.assertions-200features',
    () => ({
      numExpr: compile(['number', ['get', 'height'], 12], 'number'),
      boolExpr: compile(['boolean', ['feature-state', 'hover'], false], 'boolean'),
      colorExpr: compile(['to-color', ['get', 'color'], '#334155'], 'color'),
      ctxs: Array.from({ length: 200 }, (_, i) => ({
        zoom: 15,
        feature: {
          type: 3 as const,
          properties: {
            height: i % 3 === 0 ? undefined : 15 + (i % 30),
            color: i % 4 === 0 ? [59, 130, 246] : '#1d4ed8',
          },
        },
        featureState: i % 5 === 0 ? { hover: true } : {},
      })),
    }),
    ({ numExpr, boolExpr, colorExpr, ctxs }) => {
      let acc = 0
      for (let i = 0; i < ctxs.length; i++) {
        const ctx = ctxs[i]!
        acc += numExpr.evaluate(ctx) as number
        if (boolExpr.evaluate(ctx)) acc += 1
        acc += (colorExpr.evaluate(ctx) as string).length
      }
      return acc
    },
    { warmup: 10, iterations: 800, budgetMs: 300 },
  ))

  // 5. Polyline._containsPoint hit-testing on a 500-vertex polyline
  results.push(runBenchmark(
    'vector.polyline-containsPoint-500',
    () => {
      const poly = new Polyline([])
      const pts: Point[] = []
      for (let i = 0; i < 500; i++)
        pts.push(new Point(i * 2, 100 + Math.sin(i * 0.1) * 40))
      poly._parts = [pts]
      poly._pxBounds = new Bounds([0, 50], [1000, 150])
      poly._renderer = { options: { tolerance: 2 } } as any
      poly.options!.weight = 4
      const probe = new Point(501, 145)
      return { poly, probe }
    },
    ({ poly, probe }) => {
      return poly._containsPoint(probe)
    },
    { warmup: 20, iterations: 4000, budgetMs: 300 },
  ))

  // 6. LineUtil.clipSegment across 1,000 segments
  results.push(runBenchmark(
    'vector.clipSegment-1000',
    () => {
      const bounds = new Bounds([0, 0], [512, 512])
      const pts: Point[] = []
      for (let i = 0; i <= 1000; i++)
        pts.push(new Point(-120 + ((i * 73) % 760), -120 + ((i * 137) % 760)))
      return { bounds, pts }
    },
    ({ bounds, pts }) => {
      let kept = 0
      for (let i = 0; i < pts.length - 1; i++) {
        if (LineUtil.clipSegment(pts[i]!, pts[i + 1]!, bounds, i > 0, true))
          kept++
      }
      return kept
    },
    { warmup: 10, iterations: 1000, budgetMs: 300 },
  ))

  // 7. BuildingOverlay.patchPrism across 300 3D prisms
  results.push(runBenchmark(
    'extrusion.patchPrism-300',
    () => {
      const buildings: BuildingFootprint[] = []
      for (let i = 0; i < 300; i++) {
        const x = (i % 20) * 12
        const y = ((i / 20) | 0) * 12
        buildings.push({
          rings: [[{ x, y }, { x: x + 8, y }, { x: x + 8, y: y + 8 }, { x, y: y + 8 }, { x, y }]],
          height: 20,
          base: 0,
          color: [0.8, 0.8, 0.8, 1],
        })
      }
      const mesh = buildBuildingMesh(buildings, 256, 1)
      return { mesh, count: buildings.length }
    },
    ({ mesh, count }) => {
      const ranges = mesh.ranges!
      for (let i = 0; i < count; i++) {
        const first = ranges[i * 2]!
        const len = ranges[i * 2 + 1]!
        patchPrism(mesh, first, len, 32, 0, [0.23, 0.51, 0.96, 1])
      }
      return mesh.count
    },
    { warmup: 10, iterations: 600, budgetMs: 300 },
  ))

  return results
}
