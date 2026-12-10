import type { OfflinePlace } from '../../src/core-map/offline/OfflineStore'
import type { SnazzyStyleRule } from '../../src/core-map/styles/themes'
import type { BenchmarkResult } from '../runner'
import { earcut, flatten } from '../../src/core-map/geometry/earcut'
import { Point } from '../../src/core-map/geometry/Point'
import { VectorTile } from '../../src/core-map/mvt/VectorTile'
import { geometryToGeoJSON } from '../../src/core-map/mvt/VectorTileFeature'
import { extractTile, labelGlyphRanges, mergePlaces } from '../../src/core-map/offline/extract'
import { planArea } from '../../src/core-map/offline/plan'
import { Pbf } from '../../src/core-map/proto/Pbf'
import { compile } from '../../src/core-map/style-spec/expressions'
import { validateStyle } from '../../src/core-map/style-spec/validate'
import { fromSnazzyMaps, theme } from '../../src/core-map/styles/themes'
import { runBenchmark } from '../runner'

function buildRichOmtTile(): Uint8Array {
  const tilePbf = new Pbf()
  const zz = (n: number): number => (n << 1) ^ (n >> 31)

  const writeLayer = (name: string, count: number, type: number, named = true): void => {
    tilePbf.writeMessage(3, (_v, p) => {
      p.writeVarintField(15, 2)
      p.writeStringField(1, name)
      p.writeVarintField(5, 4096)

      const keys = ['class', 'name', 'rank', 'oneway']
      for (const k of keys) p.writeStringField(3, k)
      const vals = ['primary', 'secondary', 'minor', 'cafe', 'park', 'Oxford Street', 'Regent Street', 'Piccadilly', 'Soho Square', 'Hyde Park', '東京駅']
      for (const v of vals) {
        p.writeMessage(4, (_vv, vp) => {
          vp.writeStringField(1, v)
        }, null)
      }
      for (let r = 1; r <= 5; r++) {
        p.writeMessage(4, (_vv, vp) => {
          vp.writeVarintField(4, r)
        }, null)
      }

      for (let f = 0; f < count; f++) {
        p.writeMessage(2, (_fv, fp) => {
          fp.writeVarintField(1, f + 1)
          const tags: number[] = [0, f % 5]
          if (named && (f % 3 !== 0))
            tags.push(1, 5 + (f % 6))
          tags.push(2, 11 + (f % 5))
          fp.writePackedVarint(2, tags)
          fp.writeVarintField(3, type)

          const geom: number[] = []
          const ox = ((f * 89) % 4200) - 64
          const oy = ((f * 151) % 4200) - 64
          if (type === 1) {
            geom.push((1 << 3) | 1, zz(ox), zz(oy))
          }
          else if (type === 2) {
            geom.push((1 << 3) | 1, zz(ox), zz(oy))
            geom.push((5 << 3) | 2)
            for (let k = 0; k < 5; k++)
              geom.push(zz(42), zz((k & 1) ? 14 : -10))
          }
          else {
            geom.push((1 << 3) | 1, zz(ox), zz(oy))
            geom.push((3 << 3) | 2, zz(48), zz(0), zz(0), zz(36), zz(-48), zz(0))
            geom.push((1 << 3) | 7)
          }
          fp.writePackedVarint(4, geom)
        }, null)
      }
    }, null)
  }

  writeLayer('place', 25, 1)
  writeLayer('poi', 80, 1)
  writeLayer('transportation_name', 60, 2)
  writeLayer('transportation', 120, 2, false)
  writeLayer('park', 25, 3)
  return tilePbf.finish()
}

const SAMPLE_SNAZZY_RULES: SnazzyStyleRule[] = [
  { featureType: 'all', elementType: 'labels.text.fill', stylers: [{ color: '#334155' }] },
  { featureType: 'all', elementType: 'labels.text.stroke', stylers: [{ color: '#ffffff' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#a5d8ff' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#1e40af' }] },
  { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: '#f8fafc' }] },
  { featureType: 'landscape.man_made', elementType: 'geometry', stylers: [{ color: '#e2e8f0' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#bbf7d0' }] },
  { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: '#fde68a' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#f59e0b' }] },
  { featureType: 'road.arterial', elementType: 'geometry.fill', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road.local', elementType: 'geometry.fill', stylers: [{ color: '#f1f5f9' }] },
  { featureType: 'transit.line', elementType: 'geometry', stylers: [{ color: '#94a3b8' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#cbd5e1' }] },
]

export function runPipelineSuite(): BenchmarkResult[] {
  const results: BenchmarkResult[] = []

  // 1. Earcut on 500 3-vertex & 4-vertex building/roof polygons
  results.push(runBenchmark(
    'earcut.quads-and-tris-500',
    () => Array.from({ length: 500 }, (_, i) => {
      const x = (i % 25) * 10
      const y = ((i / 25) | 0) * 10
      if (i % 3 === 0)
        return [x, y, x + 8, y + 1, x + 3, y + 7]
      return [x, y, x + 9, y, x + 9, y + 6, x, y + 6]
    }),
    (polys) => {
      let total = 0
      for (let i = 0; i < polys.length; i++)
        total += earcut(polys[i]!, undefined, 2).length
      return total
    },
    { warmup: 10, iterations: 1000, budgetMs: 300 },
  ))

  // 2. Earcut flatten() on 200 multi-ring footprints
  results.push(runBenchmark(
    'earcut.flatten-200',
    () => Array.from({ length: 200 }, (_, i) => [
      [{ x: i, y: 0 }, { x: i + 10, y: 0 }, { x: i + 10, y: 10 }, { x: i, y: 10 }],
      [{ x: i + 3, y: 3 }, { x: i + 7, y: 3 }, { x: i + 7, y: 7 }, { x: i + 3, y: 7 }],
    ]),
    (footprints) => {
      let total = 0
      for (let i = 0; i < footprints.length; i++)
        total += flatten(footprints[i]!).vertices.length
      return total
    },
    { warmup: 10, iterations: 1000, budgetMs: 300 },
  ))

  // 3. MVT geometryToGeoJSON across 200 mixed point/line/polygon features
  results.push(runBenchmark(
    'mvt.toGeoJSON-200features',
    () => Array.from({ length: 200 }, (_, i) => {
      const ox = (i * 53) % 3800
      const oy = (i * 97) % 3800
      if (i % 3 === 0)
        return { type: 1, rings: [[new Point(ox, oy)]], props: { id: i } }
      if (i % 3 === 1) {
        const line = [new Point(ox, oy), new Point(ox + 30, oy + 10), new Point(ox + 60, oy - 5), new Point(ox + 95, oy + 15)]
        return { type: 2, rings: [line], props: { id: i } }
      }
      const poly = [new Point(ox, oy), new Point(ox + 40, oy), new Point(ox + 40, oy + 30), new Point(ox, oy + 30), new Point(ox, oy)]
      return { type: 3, rings: [poly], props: { id: i } }
    }),
    (items) => {
      let count = 0
      for (let i = 0; i < items.length; i++) {
        const it = items[i]!
        const gj = geometryToGeoJSON(it.type, it.rings, 4096, 16380, 10895, 15, it.props, i)
        if (gj.geometry) count++
      }
      return count
    },
    { warmup: 10, iterations: 600, budgetMs: 300 },
  ))

  // 4. MVT feature.bbox() across all features in a tile
  const richTile = buildRichOmtTile()
  results.push(runBenchmark(
    'mvt.bbox-310features',
    () => new VectorTile(new Pbf(richTile)),
    (tile) => {
      let sum = 0
      for (const name of Object.keys(tile.layers)) {
        const layer = tile.layers[name]!
        for (let i = 0; i < layer.length; i++)
          sum += layer.feature(i).bbox()[2]
      }
      return sum
    },
    { warmup: 10, iterations: 500, budgetMs: 300 },
  ))

  // 5. Offline extractTile on a rich OpenMapTiles vector tile
  results.push(runBenchmark(
    'offline.extractTile-310features',
    () => richTile,
    (bytes) => {
      const idx = extractTile(bytes, 16380, 10895, 15)
      return idx.places.length + idx.roads.length
    },
    { warmup: 5, iterations: 200, budgetMs: 300 },
  ))

  // 6. Offline mergePlaces deduplicating 1,000 places across tiles
  results.push(runBenchmark(
    'offline.mergePlaces-1000',
    () => {
      const names = ['Oxford Street', 'Regent Street', 'Baker Street', 'Piccadilly', 'Bond Street', 'High Street', 'Park Lane', 'Strand', 'Fleet Street', 'Soho Cafe']
      const list: OfflinePlace[] = []
      for (let i = 0; i < 1000; i++) {
        list.push({
          name: names[i % names.length]! + (i >= 500 ? ` ${(i / 50) | 0}` : ''),
          lat: 51.50 + ((i % 20) * 0.004),
          lng: -0.14 + (((i / 20) | 0) % 20) * 0.005,
          kind: i % 4 === 0 ? 'cafe' : 'street',
          rank: (i % 13) + 1,
        })
      }
      return list
    },
    (list) => {
      return mergePlaces(list).length
    },
    { warmup: 10, iterations: 600, budgetMs: 300 },
  ))

  // 7. Offline labelGlyphRanges scanning a vector tile
  results.push(runBenchmark(
    'offline.labelGlyphRanges-310',
    () => richTile,
    (bytes) => {
      return labelGlyphRanges(bytes, ['name', 'name:en']).size
    },
    { warmup: 10, iterations: 600, budgetMs: 300 },
  ))

  // 8. Offline planArea + build URLs across zooms 0..14
  results.push(runBenchmark(
    'offline.planArea-build-z0-14',
    () => ({
      bounds: [-0.25, 51.45, 0.02, 51.58] as [number, number, number, number],
      minZoom: 0,
      maxZoom: 14,
      sources: [{ url: 'https://tiles.mapshq.org/v1/{z}/{x}/{y}.pbf', type: 'vector' as const }],
    }),
    (area) => {
      return planArea(area).build().urls.length
    },
    { warmup: 10, iterations: 1000, budgetMs: 300 },
  ))

  // 9. Style validation on a full built-in basemap style
  results.push(runBenchmark(
    'style.validateStyle-basemap',
    () => theme('light', { tiles: ['https://tiles.mapshq.org/v1/{z}/{x}/{y}.pbf'] }),
    (spec) => {
      return validateStyle(spec).length
    },
    { warmup: 5, iterations: 300, budgetMs: 300 },
  ))

  // 10. String concat & format expressions across 100 label features
  results.push(runBenchmark(
    'expressions.string-concat-format-100',
    () => ({
      concatExpr: compile(['concat', ['get', 'name'], ' · ', ['get', 'ref']], 'string'),
      formatExpr: compile(['format', ['get', 'name'], { 'font-scale': 1.1 }, '\n', {}, ['get', 'sub'], { 'font-scale': 0.85, 'text-color': '#64748b' }], 'formatted'),
      ctxs: Array.from({ length: 100 }, (_, i) => ({
        zoom: 14,
        feature: { type: 1 as const, properties: { name: `Station ${i}`, ref: `M${i % 9}`, sub: 'Underground' } },
      })),
    }),
    ({ concatExpr, formatExpr, ctxs }) => {
      let total = 0
      for (let i = 0; i < ctxs.length; i++) {
        const ctx = ctxs[i]!
        total += (concatExpr.evaluate(ctx) as string).length
        const f = formatExpr.evaluate(ctx) as { sections: unknown[] }
        total += f.sections.length
      }
      return total
    },
    { warmup: 10, iterations: 1500, budgetMs: 300 },
  ))

  // 11. Snazzy Maps theme import (20 themes)
  results.push(runBenchmark(
    'themes.fromSnazzyMaps-20',
    () => SAMPLE_SNAZZY_RULES,
    (rules) => {
      let count = 0
      for (let i = 0; i < 20; i++) {
        const def = fromSnazzyMaps(rules, { id: `snazzy-${i}`, name: `Snazzy ${i}` })
        if (def.palette.water) count++
      }
      return count
    },
    { warmup: 10, iterations: 400, budgetMs: 300 },
  ))

  return results
}
