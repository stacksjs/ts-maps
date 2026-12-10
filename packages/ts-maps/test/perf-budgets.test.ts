import { describe, expect, test } from 'bun:test'
import { runComputeSuite } from '../bench/suites/compute.bench'
import { runExpressionsSuite } from '../bench/suites/expressions.bench'
import { runExtrusionSuite } from '../bench/suites/extrusion.bench'
import { runMvtSuite } from '../bench/suites/mvt.bench'
import { runPbfSuite } from '../bench/suites/pbf.bench'
import { runPipelineSuite } from '../bench/suites/pipeline.bench'
import { runRenderingSuite } from '../bench/suites/rendering.bench'
import { runRuntimeSuite } from '../bench/suites/runtime.bench'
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
  'terrain.hillshade-256': 3_500,
  'router.buildGraph-grid-14x14': 3_500,
  'router.astar-search-14x14': 300,
  'roofs.pitchedBuildings-100': 2_000,
  'symbols.segmentAndOrder-100': 300,
  'symbols.glyphAtlas-buildSDF-48': 220,
  'heatmap.densestCell-2000': 120,
  'nav.snap-and-pointAt-25x500': 300,
  'geo.ringArea-and-perimeter-200': 80,
  'geo.selfIntersects-100': 60,
  'expressions.math-100features': 15,
  'geo.globe-roundtrip-500': 250,
  'earcut.quads-and-tris-500': 70,
  'earcut.flatten-200': 70,
  'mvt.toGeoJSON-200features': 220,
  'mvt.bbox-310features': 220,
  'offline.extractTile-310features': 1_500,
  'offline.mergePlaces-1000': 700,
  'offline.labelGlyphRanges-310': 260,
  'offline.planArea-build-z0-14': 160,
  'style.validateStyle-basemap': 450,
  'expressions.string-concat-format-100': 60,
  'themes.fromSnazzyMaps-20': 450,
  'glyphs.decodeGlyphPbf-256': 160,
  'tiles.composeTileUrl-2000': 1_600,
  'expressions.legacyFilter-200': 80,
  'expressions.assertions-200features': 50,
  'vector.polyline-containsPoint-500': 15,
  'vector.clipSegment-1000': 200,
  'extrusion.patchPrism-300': 150,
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
      ...runComputeSuite(),
      ...runPipelineSuite(),
      ...runRuntimeSuite(),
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
