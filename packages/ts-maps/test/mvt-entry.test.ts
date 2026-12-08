import process from 'node:process'
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { decodeVectorTile, VectorTile } from '../src/core-map/mvt/index'

const fixture = join(import.meta.dir, 'fixtures', 'sf-14-2620-6332.roads.pbf.gz')

describe('ts-maps/mvt', () => {
  test('decodes a real tile to features with GeoJSON in degrees', () => {
    const tile = decodeVectorTile(gunzipSync(readFileSync(fixture)))
    expect(tile).toBeInstanceOf(VectorTile)
    const names = Object.keys(tile.layers)
    expect(names.length).toBeGreaterThan(0)
    const layer = tile.layers[names[0]!]!
    expect(layer.length).toBeGreaterThan(0)
    const feature = layer.feature(0).toGeoJSON(2620, 6332, 14)
    expect(feature.type).toBe('Feature')
    // Tile 14/2620/6332 is in San Francisco.
    const [lng, lat] = JSON.stringify(feature.geometry.coordinates).match(/-?\d+\.\d+/g)!.map(Number)
    expect(lng).toBeGreaterThan(-122.5)
    expect(lng).toBeLessThan(-122.3)
    expect(lat).toBeGreaterThan(37.7)
    expect(lat).toBeLessThan(37.8)
  })

  test('loads with no DOM, as on a server or in a Worker', async () => {
    // A fresh Bun outside the package, so the test preload (happy-dom) is not loaded.
    const entry = join(import.meta.dir, '..', 'src', 'core-map', 'mvt', 'index.ts')
    const script = `const m = await import(${JSON.stringify(entry)}); const fs = await import('node:fs'); const zlib = await import('node:zlib');
if (typeof document !== 'undefined' || typeof window !== 'undefined') throw new Error('a DOM is present');
const tile = m.decodeVectorTile(zlib.gunzipSync(fs.readFileSync(${JSON.stringify(fixture)})));
console.log(Object.keys(tile.layers).length)`
    const proc = Bun.spawn([process.execPath, '-e', script], { cwd: '/', stdout: 'pipe', stderr: 'pipe' })
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
    expect(err).toBe('')
    expect(code).toBe(0)
    expect(Number(out.trim())).toBeGreaterThan(0)
  })
})
