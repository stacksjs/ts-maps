import { describe, expect, test } from 'bun:test'
import { runExpressionsSuite } from '../bench/suites/expressions.bench'
import { runExtrusionSuite } from '../bench/suites/extrusion.bench'
import { runMvtSuite } from '../bench/suites/mvt.bench'
import { runPbfSuite } from '../bench/suites/pbf.bench'
import { runRenderingSuite } from '../bench/suites/rendering.bench'
import { runSearchSuite } from '../bench/suites/search.bench'
import { runSpatialSuite } from '../bench/suites/spatial.bench'
import { runSymbolsSuite } from '../bench/suites/symbols.bench'

/**
 * Hot-path latency budgets (p50 µs on a developer machine; scaled 3× on shared
 * 2-vCPU CI runners so tests stay flake-free while catching real regressions).
 */
const P50_BUDGETS_US: Record<string, number> = {
  'pbf.packed-varint-1kb-roundtrip': 20,
  'pbf.mvt-decode-100features-50coords': 220,
  'pbf.nested-message-500b-roundtrip': 8,
  'extrusion.mesh-3136': 20_000,
  'extrusion.feature-state-3136': 20,
  'extrusion.pick-3136': 40,
  'expressions.parseColor-10': 5,
  'expressions.formatColor-10': 5,
  'expressions.interpolate-exp-number': 6,
  'expressions.interpolate-color-ramp': 6,
  'expressions.match-and-step': 5,
  'symbols.collision-400-cycle': 350,
  'symbols.polylabel-concave-10': 1_400,
  'symbols.occlusion-blocks-100': 180,
  'symbols.occlusion-pick-50': 650,
  'spatial.line-simplify-1000': 300,
  'spatial.clipPolygon-60': 30,
  'spatial.kdbush-5000-queries': 150,
  'spatial.rtree-2000-search': 100,
  'spatial.polyline-500-roundtrip': 150,
  'mvt.decodeMvtFlat-500features': 900,
  'mvt.vectorTile-500features-loadGeom': 1_100,
  'search.normalizePlaceText-ascii-clean': 4,
  'search.normalizePlaceText-ascii-mixed': 8,
  'search.normalizePlaceText-unicode': 25,
  'search.offline-matchScore-200': 350,
  'render.sdf-alpha-64x64': 60,
  'render.sdf-pixels-64x64': 65,
  'terrain.decodeElevation-256': 500,
  'terrain.buildTerrainMesh-32': 180,
  'pmtiles.decodeDirectory-2000': 150,
  'pmtiles.tileId-roundtrip-500': 400,
  'geo.polygonClip-union-24gon': 280,
  'geo.polygonClip-disjoint': 25,
  'geojson.tileSource-300polys': 100,
  'cluster.load-2000-points': 10_000,
  'symbols.placeGlyphsAlongLine-50': 150,
  'expressions.filters-100features': 20,
}

describe('ts-maps hot-path performance budgets', () => {
  test('every core subsystem stays within its p50 latency budget', async () => {
    const scale = Bun.env.CI ? 3 : 1.5
    const results = [
      ...runPbfSuite(),
      ...await runExtrusionSuite(),
      ...runExpressionsSuite(),
      ...runSymbolsSuite(),
      ...runSpatialSuite(),
      ...runMvtSuite(),
      ...runSearchSuite(),
      ...runRenderingSuite(),
    ]

    const byName = new Map(results.map(r => [r.name, r]))
    const failures: string[] = []

    for (const [name, budgetUs] of Object.entries(P50_BUDGETS_US)) {
      const res = byName.get(name)
      expect(res, `missing benchmark ${name}`).toBeDefined()
      const limit = budgetUs * scale
      if (res!.p50Us > limit)
        failures.push(`${name}: p50 ${res!.p50Us.toFixed(2)} µs > budget ${limit.toFixed(1)} µs`)
    }

    expect(failures).toEqual([])
  }, 30_000)
})
