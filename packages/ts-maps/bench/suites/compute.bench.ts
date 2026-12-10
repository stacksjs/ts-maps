import type { OfflineRoad } from '../../src/core-map/offline/OfflineStore'
import type { BuildingFootprint } from '../../src/core-map/renderer/webgl/BuildingOverlay'
import type { Route } from '../../src/core-map/services/types'
import type { BenchmarkResult } from '../runner'
import { ringArea, ringPerimeter } from '../../src/core-map/geo/area'
import { Globe } from '../../src/core-map/geo/projection/Projection.Globe'
import { selfIntersects } from '../../src/core-map/geo/validate'
import { densestCell } from '../../src/core-map/layer/HeatmapLayer'
import { RasterDEMLayer } from '../../src/core-map/layer/tile/RasterDEMLayer'
import { RoadGraph } from '../../src/core-map/offline/router'
import { buildBuildingMesh } from '../../src/core-map/renderer/webgl/BuildingOverlay'
import { Navigator } from '../../src/core-map/services/navigator'
import { compile } from '../../src/core-map/style-spec/expressions'
import { GlyphAtlas, orderVisualGraphemes, segmentGraphemes } from '../../src/core-map/symbols/GlyphAtlas'
import { runBenchmark } from '../runner'

function buildDemRgba(size: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const meters = 400 + Math.sin(x * 0.08) * 350 + Math.cos(y * 0.07) * 280 + ((x * y) % 50)
      const encoded = Math.max(0, Math.round((meters + 10000) * 10))
      const i = (y * size + x) * 4
      rgba[i] = (encoded >>> 16) & 0xFF
      rgba[i + 1] = (encoded >>> 8) & 0xFF
      rgba[i + 2] = encoded & 0xFF
      rgba[i + 3] = 255
    }
  }
  return rgba
}

function buildCityRoadGrid(gridSize: number): OfflineRoad[] {
  const roads: OfflineRoad[] = []
  const baseLat = 51.50
  const baseLng = -0.14
  const step = 0.0018
  for (let r = 0; r < gridSize; r++) {
    const lat = baseLat + r * step
    const coords: number[] = []
    for (let c = 0; c < gridSize; c++)
      coords.push(lat, baseLng + c * step)
    roads.push({
      coords,
      kind: r % 4 === 0 ? 'primary' : r % 2 === 0 ? 'secondary' : 'minor',
      oneway: 0,
      name: `East-West Ave ${r}`,
    })
  }
  for (let c = 0; c < gridSize; c++) {
    const lng = baseLng + c * step
    const coords: number[] = []
    for (let r = 0; r < gridSize; r++)
      coords.push(baseLat + r * step, lng)
    roads.push({
      coords,
      kind: c % 4 === 0 ? 'primary' : c % 2 === 0 ? 'tertiary' : 'minor',
      oneway: 0,
      name: `North-South St ${c}`,
    })
  }
  roads.push({
    coords: [baseLat, baseLng, baseLat + (gridSize - 1) * step, baseLng + (gridSize - 1) * step],
    kind: 'primary',
    oneway: 0,
    name: 'Diagonal Pkwy A',
  })
  roads.push({
    coords: [baseLat + (gridSize - 1) * step, baseLng, baseLat, baseLng + (gridSize - 1) * step],
    kind: 'secondary',
    oneway: 0,
    name: 'Diagonal Pkwy B',
  })
  return roads
}

function buildPitchedBuildings(count: number): BuildingFootprint[] {
  const shapes = ['gabled', 'hipped', 'pyramidal', 'skillion'] as const
  const out: BuildingFootprint[] = []
  for (let i = 0; i < count; i++) {
    const col = i % 10
    const row = (i / 10) | 0
    const cx = 18 + col * 24
    const cy = 18 + row * 24
    const w = 7 + (i % 5)
    const h = 5 + (i % 4)
    const ang = (i % 6) * 0.22
    const cos = Math.cos(ang)
    const sin = Math.sin(ang)
    const corners = [
      [-w, -h],
      [w, -h],
      [w, h],
      [-w, h],
    ].map(([dx, dy]) => ({
      x: cx + dx! * cos - dy! * sin,
      y: cy + dx! * sin + dy! * cos,
    }))
    corners.push(corners[0]!)
    out.push({
      rings: [corners],
      height: 14 + (i % 12),
      base: 0,
      color: [0.85, 0.82, 0.78, 1],
      roof: {
        shape: shapes[i % shapes.length]!,
        height: 4 + (i % 3),
        direction: i % 4 === 3 ? (i * 37) % 360 : undefined,
      },
    })
  }
  return out
}

function buildRoute(numPoints: number): Route {
  const geometry: Array<{ lat: number, lng: number }> = []
  for (let i = 0; i < numPoints; i++) {
    const t = i / numPoints
    geometry.push({
      lat: 51.48 + t * 0.08 + Math.sin(t * 25) * 0.002,
      lng: -0.18 + t * 0.12 + Math.cos(t * 19) * 0.002,
    })
  }
  const steps = []
  const stepSize = 50
  for (let i = 0; i < numPoints - 1; i += stepSize) {
    const slice = geometry.slice(i, Math.min(numPoints, i + stepSize + 1))
    steps.push({
      distance: 900,
      duration: 60,
      instruction: `Continue on Route ${i}`,
      geometry: slice,
      maneuver: i === 0 ? 'depart' : 'turn-right',
    })
  }
  return {
    distance: steps.length * 900,
    duration: steps.length * 60,
    geometry,
    steps,
  }
}

export function runComputeSuite(): BenchmarkResult[] {
  const results: BenchmarkResult[] = []

  // 1. Hillshade 256x256 tile shading (DEM decode + Horn 3x3 Sobel + Lambertian output)
  results.push(runBenchmark(
    'terrain.hillshade-256',
    () => {
      const demSize = 256
      const demRgba = buildDemRgba(demSize)
      const demLayer = new RasterDEMLayer('https://example.invalid/{z}/{x}/{y}.png', {
        encoding: 'mapbox',
        tileSize: demSize,
        exaggeration: 0.6,
      })
      const outBuf = new Uint8ClampedArray(demSize * demSize * 4)
      const fakeOutImg = { data: outBuf, width: demSize, height: demSize } as unknown as ImageData
      const fakeSrcImg = { data: demRgba, width: demSize, height: demSize } as unknown as ImageData
      const fakeScratchCtx = {
        drawImage() {},
        getImageData() { return fakeSrcImg },
      }
      const fakeOutCtx = {
        createImageData() { return fakeOutImg },
        putImageData() {},
      }
      demLayer._scratchCanvas = { width: demSize, height: demSize, getContext() { return fakeScratchCtx } } as unknown as HTMLCanvasElement
      const fakeOutCanvas = { width: demSize, height: demSize, getContext() { return fakeOutCtx } } as unknown as HTMLCanvasElement
      const fakeImg = {} as HTMLImageElement
      const tileCoords = { x: 16384, y: 10896, z: 15 } as any
      return { demLayer, fakeImg, fakeOutCanvas, tileCoords }
    },
    ({ demLayer, fakeImg, fakeOutCanvas, tileCoords }) => {
      demLayer._shadeInto(fakeImg, fakeOutCanvas, tileCoords)
    },
    { warmup: 5, iterations: 180, budgetMs: 300 },
  ))

  // 2. Offline road graph construction
  const cityRoads = buildCityRoadGrid(14)
  results.push(runBenchmark(
    'router.buildGraph-grid-14x14',
    () => cityRoads,
    (roads) => {
      return new RoadGraph(roads, { profile: 'driving' }).size
    },
    { warmup: 3, iterations: 100, budgetMs: 300 },
  ))

  // 3. Offline A* search across city grid
  results.push(runBenchmark(
    'router.astar-search-14x14',
    () => ({
      graph: new RoadGraph(cityRoads, { profile: 'driving' }),
      from: { lat: 51.5001, lng: -0.1399 },
      to: { lat: 51.5233, lng: -0.1167 },
    }),
    ({ graph, from, to }) => {
      return graph.search(from, to)
    },
    { warmup: 5, iterations: 300, budgetMs: 300 },
  ))

  // 4. 3D pitched buildings (gabled / hipped / pyramidal / skillion)
  results.push(runBenchmark(
    'roofs.pitchedBuildings-100',
    () => buildPitchedBuildings(100),
    (buildings) => {
      return buildBuildingMesh(buildings, 256, 0.6)
    },
    { warmup: 5, iterations: 200, budgetMs: 300 },
  ))

  // 5. Grapheme segmentation & bidi visual ordering
  results.push(runBenchmark(
    'symbols.segmentAndOrder-100',
    () => Array.from({ length: 100 }, (_, i) => {
      if (i % 20 === 0) return 'شارع الملك فهد 12'
      if (i % 10 === 0) return 'Champs-Élysées Avenue'
      return `Westminster Bridge Rd ${i}`
    }),
    (labels) => {
      let total = 0
      for (let i = 0; i < labels.length; i++) {
        const g = orderVisualGraphemes(segmentGraphemes(labels[i]!))
        total += g.length
      }
      return total
    },
    { warmup: 10, iterations: 500, budgetMs: 300 },
  ))

  // 6. GlyphAtlas Chamfer 3-4 SDF generation (48x48 glyph)
  results.push(runBenchmark(
    'symbols.glyphAtlas-buildSDF-48',
    () => {
      const atlas = new GlyphAtlas({ fontSize: 32, padding: 6 })
      const glyphW = 48
      const glyphH = 48
      const glyphData = new Uint8ClampedArray(glyphW * glyphH * 4)
      for (let y = 8; y < 40; y++) {
        for (let x = 12; x < 36; x++) {
          const ring = Math.hypot(x - 24, y - 24)
          if (ring >= 6 && ring <= 13)
            glyphData[(y * glyphW + x) * 4 + 3] = 255
        }
      }
      const glyphImg = { data: glyphData, width: glyphW, height: glyphH } as unknown as ImageData
      return { atlas, glyphImg }
    },
    ({ atlas, glyphImg }) => {
      return atlas._buildSDF(glyphImg)
    },
    { warmup: 10, iterations: 1000, budgetMs: 300 },
  ))

  // 7. Heatmap densestCell over 2,000 points
  results.push(runBenchmark(
    'heatmap.densestCell-2000',
    () => Array.from({ length: 2000 }, (_, i) => ({
      x: (i * 197) % 1280,
      y: (i * 313) % 800,
      weight: 0.5 + (i % 5) * 0.25,
    })),
    (heatPts) => {
      return densestCell(heatPts, 25, 1280, 800)
    },
    { warmup: 10, iterations: 1000, budgetMs: 300 },
  ))

  // 8. GPS route snapping + pointAt on a 500-point route
  results.push(runBenchmark(
    'nav.snap-and-pointAt-25x500',
    () => {
      const navRoute = buildRoute(500)
      const nav = new Navigator(navRoute)
      const fixes = Array.from({ length: 25 }, (_, i) => {
        const pt = navRoute.geometry[Math.min(499, i * 20)]!
        return { lat: pt.lat + 0.00004, lng: pt.lng - 0.00003 }
      })
      return { nav, fixes }
    },
    ({ nav, fixes }) => {
      let dist = 0
      for (let i = 0; i < fixes.length; i++) {
        const s = nav.snap(fixes[i]!)
        dist += nav.pointAt(s.distance).heading
      }
      return dist
    },
    { warmup: 10, iterations: 500, budgetMs: 300 },
  ))

  // 9. Geodesic ringArea + ringPerimeter on a 200-vertex loop
  results.push(runBenchmark(
    'geo.ringArea-and-perimeter-200',
    () => {
      const geoRing: number[][] = []
      for (let i = 0; i < 200; i++) {
        const a = (i / 200) * Math.PI * 2
        const r = 0.015 + Math.sin(a * 5) * 0.003
        geoRing.push([-0.12 + Math.cos(a) * r, 51.50 + Math.sin(a) * r])
      }
      geoRing.push(geoRing[0]!)
      return geoRing
    },
    (geoRing) => {
      return ringArea(geoRing) + ringPerimeter(geoRing)
    },
    { warmup: 10, iterations: 2000, budgetMs: 300 },
  ))

  // 10. Self-intersection validation on a 100-vertex simple ring
  results.push(runBenchmark(
    'geo.selfIntersects-100',
    () => {
      const simpleRing: number[][] = []
      for (let i = 0; i < 100; i++) {
        const a = (i / 100) * Math.PI * 2
        simpleRing.push([-0.12 + Math.cos(a) * 0.01, 51.50 + Math.sin(a) * 0.01])
      }
      simpleRing.push(simpleRing[0]!)
      return simpleRing
    },
    (simpleRing) => {
      return selfIntersects(simpleRing)
    },
    { warmup: 10, iterations: 1000, budgetMs: 300 },
  ))

  // 11. Math expression evaluation across 100 features
  results.push(runBenchmark(
    'expressions.math-100features',
    () => ({
      expr: compile(['max', 3, ['*', ['+', ['get', 'levels'], 1], 3.2]], 'number'),
      ctxs: Array.from({ length: 100 }, (_, i) => ({
        zoom: 15,
        feature: { type: 3 as const, properties: { levels: i % 20 } },
      })),
    }),
    ({ expr, ctxs }) => {
      let sum = 0
      for (let i = 0; i < ctxs.length; i++)
        sum += expr.evaluate(ctxs[i]!) as number
      return sum
    },
    { warmup: 20, iterations: 4000, budgetMs: 300 },
  ))

  // 12. Globe unit-sphere round-trip (500 coordinates)
  results.push(runBenchmark(
    'geo.globe-roundtrip-500',
    () => Array.from({ length: 500 }, (_, i) => ({
      lat: -75 + (i % 150),
      lng: -180 + ((i * 73) % 360),
    })),
    (globePts) => {
      let sum = 0
      for (let i = 0; i < globePts.length; i++) {
        const s = Globe.toSphere(globePts[i]!)
        const ll = Globe.fromSphere(s)
        sum += ll.lat
      }
      return sum
    },
    { warmup: 10, iterations: 1000, budgetMs: 300 },
  ))

  return results
}
