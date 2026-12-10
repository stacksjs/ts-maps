import type { MultiPolygon } from '../../src/core-map/geo/polygonClip'
import type { ClusterPoint } from '../../src/core-map/layer/GeoJSONClusterSource'
import type { Entry } from '../../src/core-map/pmtiles/directory'
import type { BenchmarkResult } from '../runner'
import { decodeElevationGrid } from '../../src/core-map/geo/elevation'
import { intersection, union } from '../../src/core-map/geo/polygonClip'
import { buildTerrainMesh } from '../../src/core-map/geo/terrainMesh'
import { GeoJSONClusterSource } from '../../src/core-map/layer/GeoJSONClusterSource'
import { GeoJSONTileSource } from '../../src/core-map/layer/GeoJSONTileSource'
import { decodeCompactDirectory, encodeDirectory } from '../../src/core-map/pmtiles/directory'
import { tileIdToZxy, zxyToTileId } from '../../src/core-map/pmtiles/tileid'
import { compile } from '../../src/core-map/style-spec/expressions'
import { placeGlyphsAlongLine } from '../../src/core-map/symbols/placement'
import { renderSdfAlphaInto, renderSdfPixels } from '../../src/core-map/symbols/sdf'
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

function makeCirclePolygon(cx: number, cy: number, r: number, sides: number): MultiPolygon {
  const ring: number[][] = []
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2
    ring.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
  }
  ring.push([ring[0]![0]!, ring[0]![1]!])
  return [[ring]]
}

export function runRenderingSuite(): BenchmarkResult[] {
  const results: BenchmarkResult[] = []

  // 1. SDF glyph/icon alpha rendering (64x64 with halo)
  results.push(runBenchmark(
    'render.sdf-alpha-64x64',
    () => {
      const size = 64
      const alpha = new Uint8Array(size * size)
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const d = Math.hypot(x - 32, y - 32)
          alpha[y * size + x] = Math.max(0, Math.min(255, Math.round((0.75 - d / 40) * 255)))
        }
      }
      const out = new Uint8ClampedArray(size * size * 4)
      return { alpha, out, size }
    },
    ({ alpha, out, size }) => {
      renderSdfAlphaInto(alpha, out, size, size, { color: '#1e293b', haloColor: '#ffffff', haloWidth: 2 })
    },
    { warmup: 10, iterations: 2_000, budgetMs: 300 },
  ))

  results.push(runBenchmark(
    'render.sdf-pixels-64x64',
    () => {
      const size = 64
      const field = new Uint8ClampedArray(size * size * 4)
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const d = Math.hypot(x - 32, y - 32)
          field[(y * size + x) * 4 + 3] = Math.max(0, Math.min(255, Math.round((0.75 - d / 40) * 255)))
        }
      }
      return { field, size }
    },
    ({ field, size }) => {
      renderSdfPixels(field, size, size, { color: '#2563eb', haloColor: '#ffffff', haloWidth: 2 })
    },
    { warmup: 10, iterations: 1_500, budgetMs: 300 },
  ))

  // 2. DEM elevation decoding + 3D terrain mesh generation
  results.push(runBenchmark(
    'terrain.decodeElevation-256',
    () => {
      const pixels = new Uint8Array(256 * 256 * 4)
      for (let i = 0; i < 256 * 256; i++) {
        pixels[i * 4] = 1
        pixels[i * 4 + 1] = 134 + (i & 63)
        pixels[i * 4 + 2] = (i * 7) & 255
        pixels[i * 4 + 3] = 255
      }
      return pixels
    },
    (pixels) => {
      decodeElevationGrid(pixels, 'mapbox')
    },
    { warmup: 5, iterations: 400, budgetMs: 300 },
  ))

  results.push(runBenchmark(
    'terrain.buildTerrainMesh-32',
    () => {
      const demSize = 256
      const elev = new Float32Array(demSize * demSize)
      for (let y = 0; y < demSize; y++) {
        for (let x = 0; x < demSize; x++)
          elev[y * demSize + x] = 500 + Math.sin(x * 0.05) * 200 + Math.cos(y * 0.04) * 150
      }
      return { elevation: elev, demSize }
    },
    ({ elevation, demSize }) => {
      buildTerrainMesh({ elevation, demSize, tileSize: 256, resolution: 32, exaggeration: 1.5, unitsPerMeter: 0.02 })
    },
    { warmup: 10, iterations: 2_000, budgetMs: 300 },
  ))

  // 3. PMTiles directory decode & Hilbert tileId conversion
  results.push(runBenchmark(
    'pmtiles.decodeDirectory-2000',
    () => {
      const entries: Entry[] = []
      let id = 1000
      let offset = 0
      for (let i = 0; i < 2000; i++) {
        id += 1 + (i % 4)
        const length = 2000 + (i % 500) * 17
        entries.push({ tileId: id, offset, length, runLength: i % 10 === 0 ? 3 : 1 })
        offset += length + (i % 15 === 0 ? 512 : 0)
      }
      return encodeDirectory(entries)
    },
    (bytes) => {
      decodeCompactDirectory(bytes)
    },
    { warmup: 10, iterations: 1_500, budgetMs: 300 },
  ))

  results.push(runBenchmark(
    'pmtiles.tileId-roundtrip-500',
    () => {
      const coords = Array.from({ length: 500 }, (_, i) => [14, 8100 + (i % 40), 5400 + Math.floor(i / 40)] as const)
      return coords
    },
    (coords) => {
      for (let i = 0; i < coords.length; i++) {
        const c = coords[i]!
        tileIdToZxy(zxyToTileId(c[0], c[1], c[2]))
      }
    },
    { warmup: 10, iterations: 1_000, budgetMs: 300 },
  ))

  // 4. Boolean polygon clipping (overlapping + disjoint)
  results.push(runBenchmark(
    'geo.polygonClip-union-24gon',
    () => ({
      a: makeCirclePolygon(0, 0, 10, 24),
      b: makeCirclePolygon(7, 3, 10, 24),
    }),
    ({ a, b }) => {
      union(a, b)
    },
    { warmup: 5, iterations: 500, budgetMs: 300 },
  ))

  results.push(runBenchmark(
    'geo.polygonClip-disjoint',
    () => ({
      a: makeCirclePolygon(0, 0, 10, 24),
      b: makeCirclePolygon(100, 100, 10, 24),
    }),
    ({ a, b }) => {
      intersection(a, b)
      union(a, b)
    },
    { warmup: 10, iterations: 3_000, budgetMs: 300 },
  ))

  // 5. GeoJSONTileSource clipping 300 polygons into a tile
  results.push(runBenchmark(
    'geojson.tileSource-300polys',
    () => {
      const features = Array.from({ length: 300 }, (_, i) => {
        const lng = -0.18 + (i % 20) * 0.008
        const lat = 51.48 + Math.floor(i / 20) * 0.004
        return {
          type: 'Feature',
          id: i + 1,
          properties: { height: 15 + (i % 50) },
          geometry: {
            type: 'Polygon',
            coordinates: [[
              [lng, lat],
              [lng + 0.005, lat],
              [lng + 0.005, lat + 0.003],
              [lng, lat + 0.003],
              [lng, lat],
            ]],
          },
        }
      })
      const source = new GeoJSONTileSource({ type: 'FeatureCollection', features })
      return source
    },
    (source) => {
      source.getTile(12, 2046, 1362)
    },
    { warmup: 5, iterations: 800, budgetMs: 300 },
  ))

  // 6. GeoJSONClusterSource full zoom-pyramid load (2,000 points)
  results.push(runBenchmark(
    'cluster.load-2000-points',
    () => {
      const rand = mulberry32(4242)
      const pts: ClusterPoint[] = Array.from({ length: 2000 }, (_, i) => ({
        type: 'Feature',
        id: i,
        geometry: { type: 'Point', coordinates: [-122.5 + rand() * 0.4, 37.6 + rand() * 0.3] },
        properties: { weight: 1 + (i % 10) },
      }))
      return pts
    },
    (pts) => {
      const src = new GeoJSONClusterSource({ radius: 40, maxZoom: 14 })
      src.load(pts)
    },
    { warmup: 3, iterations: 40, budgetMs: 400 },
  ))

  // 7. Street label glyph placement along curved lines
  results.push(runBenchmark(
    'symbols.placeGlyphsAlongLine-50',
    () => {
      const line = Array.from({ length: 20 }, (_, i) => ({ x: i * 18, y: Math.sin(i * 0.2) * 8 }))
      const advances = [7, 6, 7, 7, 5, 7, 6, 7, 5, 6, 7, 4, 6, 7, 6] // 15-char street name
      return { line, advances }
    },
    ({ line, advances }) => {
      for (let i = 0; i < 50; i++)
        placeGlyphsAlongLine(line, { advances, start: 20 + (i % 5) * 12, maxAngle: 45 })
    },
    { warmup: 10, iterations: 2_000, budgetMs: 300 },
  ))

  // 8. Style filter & constant-match expressions (100 features)
  results.push(runBenchmark(
    'expressions.filters-100features',
    () => {
      const filter = compile([
        'all',
        ['==', ['get', 'class'], 'primary'],
        ['>=', ['get', 'render_height'], 12],
        ['has', 'name'],
      ], 'boolean')
      const colorMatch = compile([
        'match',
        ['get', 'class'],
        'motorway',
        '#f59e0b',
        'trunk',
        '#fbbf24',
        'primary',
        '#ffffff',
        'secondary',
        '#f1f5f9',
        '#e2e8f0',
      ], 'color')
      const classes = ['motorway', 'trunk', 'primary', 'secondary', 'residential']
      const ctxs = Array.from({ length: 100 }, (_, i) => ({
        zoom: 14,
        feature: {
          type: 2 as const,
          properties: {
            class: classes[i % 5]!,
            render_height: 8 + (i % 20),
            ...(i % 3 !== 0 ? { name: `Road ${i}` } : {}),
          },
        },
      }))
      return { filter, colorMatch, ctxs }
    },
    ({ filter, colorMatch, ctxs }) => {
      for (let i = 0; i < ctxs.length; i++) {
        const ctx = ctxs[i]!
        filter.evaluate(ctx)
        colorMatch.evaluate(ctx)
      }
    },
    { warmup: 10, iterations: 5_000, budgetMs: 300 },
  ))

  return results
}
