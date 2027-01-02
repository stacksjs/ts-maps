import type { TileProxy, TileProxyOptions } from '../src/server'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { createTileProxy } from '../src/server'

const text = new TextEncoder()
let dir: string
let host: ReturnType<typeof Bun.serve>
let asked: string[]
let keys: Array<string | null>
let down: boolean
let buildName: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ts-maps-proxy-'))
  asked = []
  keys = []
  down = false
  buildName = '20261223'
  host = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      const { origin, pathname } = new URL(request.url)
      asked.push(pathname)
      keys.push(request.headers.get('X-Key'))
      if (down)
        return new Response('down', { status: 503 })
      if (pathname === '/tiles.json')
        return Response.json({ tilejson: '3.0.0', name: 'Planet', attribution: '© OSM', minzoom: 0, maxzoom: 14, tiles: [`${origin}/planet/${buildName}/{z}/{x}/{y}.pbf?key=secret`], vector_layers: [{ id: 'water' }] })
      if (pathname === '/relative.json')
        return Response.json({ tiles: ['/r/{z}/{x}/{y}.png'] })
      if (pathname === '/archive.json')
        return Response.json({ tiles: ['pmtiles://https://x.test/planet.pmtiles'] })
      if (pathname.endsWith('/3/1/1.pbf'))
        return new Response(null, { status: 204 })
      if (pathname.endsWith('/3/2/2.pbf'))
        return new Response('none', { status: 404 })
      await Bun.sleep(5)
      return new Response(gzipSync(text.encode(`tile ${pathname}`)), { headers: { 'Content-Encoding': 'gzip' } })
    },
  })
})
afterEach(async () => {
  await host.stop(true)
  rmSync(dir, { recursive: true, force: true })
})

function proxy(options: Partial<TileProxyOptions> = {}): TileProxy {
  return createTileProxy({ upstream: `${host.url.origin}/tiles.json`, cacheDir: dir, basePath: '/tiles', onError: () => {}, ...options })
}
const get = (tiles: TileProxy, path: string, headers: Record<string, string> = { 'Accept-Encoding': 'gzip' }, method = 'GET'): Promise<Response> =>
  tiles.fetch(new Request(`http://maps.test${path}`, { headers, method }))
// A `Response` made here is not inflated the way one from the network is.
const read = async (response: Response): Promise<string> => {
  const bytes = new Uint8Array(await response.arrayBuffer())
  return new TextDecoder().decode(response.headers.get('Content-Encoding') === 'gzip' ? gunzipSync(bytes) : bytes)
}
const tilesAsked = (): string[] => asked.filter(path => !path.endsWith('.json'))

describe('createTileProxy', () => {
  test('hands out its own tile URLs and keeps the key to itself', async () => {
    const tiles = proxy({ upstream: { url: `${host.url.origin}/tiles.json`, headers: { 'X-Key': 'secret' } }, publicUrl: 'https://maps.example.com/tiles' })
    const response = await get(tiles, '/tiles/tiles.json')
    const body = await response.text()
    expect(JSON.parse(body)).toMatchObject({ name: 'Planet', attribution: '© OSM', maxzoom: 14, vector_layers: [{ id: 'water' }] })
    expect(JSON.parse(body).tiles[0]).toMatch(/^https:\/\/maps\.example\.com\/tiles\/\{z\}\/\{x\}\/\{y\}\.pbf\?v=[0-9a-f]{16}$/)
    expect((await get(tiles, '/tiles/5/1/1.pbf')).status).toBe(200)
    expect(keys).toEqual(['secret', 'secret'])
    expect(body).not.toContain('secret')
    expect(readFileSync(join(dir, 'build.json'), 'utf8')).not.toContain('secret')
  })

  test('never sends one host the headers of another', async () => {
    const tiles = proxy({ upstream: [{ url: `${host.url.origin}/archive.json`, headers: { 'X-Key': 'secret' } }, `${host.url.origin}/tiles.json`] })
    expect((await get(tiles, '/tiles/5/1/1.pbf')).status).toBe(200)
    expect(asked).toEqual(['/archive.json', '/tiles.json', '/planet/20261223/5/1/1.pbf'])
    expect(keys).toEqual(['secret', null, null])
  })

  test('takes the headers of a single URL beside it, and refuses to guess whose they are among several', async () => {
    const url = `${host.url.origin}/tiles.json`
    expect((await get(proxy({ upstream: url, upstreamHeaders: { 'X-Key': 'secret' } }), '/tiles/5/1/1.pbf')).status).toBe(200)
    expect(keys).toEqual(['secret', 'secret'])
    expect(() => proxy({ upstream: [url, url], upstreamHeaders: { 'X-Key': 'secret' } })).toThrow('its own `headers`')
  })

  test('asks the host once for a tile, across requests and restarts', async () => {
    const first = proxy()
    const answers = await Promise.all([1, 2, 3].map(() => get(first, '/tiles/5/1/2.pbf')))
    for (const answer of answers)
      expect(await read(answer)).toBe('tile /planet/20261223/5/1/2.pbf')
    expect(await read(await get(proxy(), '/tiles/5/1/2.pbf'))).toBe('tile /planet/20261223/5/1/2.pbf')
    expect(tilesAsked()).toEqual(['/planet/20261223/5/1/2.pbf'])
  })

  test('serves gzip to those who take it, revalidates, and caches forever only under the version', async () => {
    const tiles = proxy()
    const { tiles: [template] } = await tiles.tileJSON()
    const current = template!.replace('{z}/{x}/{y}', '5/1/2')
    const zipped = await get(tiles, current)
    expect(Object.fromEntries(zipped.headers)).toMatchObject({ 'content-encoding': 'gzip', 'content-type': 'application/vnd.mapbox-vector-tile', 'vary': 'Accept-Encoding', 'cache-control': 'public, max-age=31536000, immutable', 'access-control-allow-origin': '*' })
    const plain = await get(tiles, '/tiles/5/1/2.mvt', {})
    expect(plain.headers.get('Content-Encoding')).toBeNull()
    expect(plain.headers.get('Cache-Control')).toBe('public, max-age=3600, stale-while-revalidate=86400')
    expect(await plain.text()).toBe('tile /planet/20261223/5/1/2.pbf')
    expect((await get(tiles, current, { 'Accept-Encoding': 'gzip', 'If-None-Match': zipped.headers.get('ETag')! })).status).toBe(304)
    const head = await get(tiles, current, { 'Accept-Encoding': 'gzip' }, 'HEAD')
    expect([head.status, head.headers.get('Content-Length'), await head.text()]).toEqual([200, zipped.headers.get('Content-Length'), ''])
  })

  test('keeps an empty tile, and passes on a missing one', async () => {
    const tiles = proxy()
    expect((await get(tiles, '/tiles/3/1/1.pbf')).status).toBe(204)
    expect((await get(tiles, '/tiles/3/1/1.pbf')).status).toBe(204)
    expect(tilesAsked()).toHaveLength(1)
    expect((await get(tiles, '/tiles/3/2/2.pbf')).status).toBe(404)
  })

  test('answers what it can tell by itself without asking the host', async () => {
    const tiles = proxy()
    expect((await get(tiles, '/tiles/15/1/1.pbf')).status).toBe(404)
    expect((await get(tiles, '/tiles/3/8/0.pbf')).status).toBe(400)
    expect((await get(tiles, '/tiles/3/1/0.png')).status).toBe(404)
    expect((await get(tiles, '/tiles/3/1/0.pbf', {}, 'POST')).status).toBe(405)
    expect((await get(tiles, '/tiles/3/1/0.pbf', {}, 'OPTIONS')).status).toBe(204)
    expect((await get(tiles, '/elsewhere')).status).toBe(404)
    expect(await tiles.handle(new Request('http://maps.test/tilesets/1'))).toBeUndefined()
    expect(tilesAsked()).toEqual([])
  })

  test('keeps working from disk when the host is down, even after a restart', async () => {
    await get(proxy(), '/tiles/5/1/2.pbf')
    down = true
    const tiles = proxy()
    expect((await get(tiles, '/tiles/tiles.json')).status).toBe(200)
    expect((await get(tiles, '/tiles/5/1/2.pbf')).status).toBe(200)
    const missing = await get(tiles, '/tiles/5/9/9.pbf')
    expect([missing.status, missing.headers.get('Cache-Control')]).toEqual([503, 'no-store'])
  })

  test('falls back to the older build of a tile, without letting it be cached as the new one', async () => {
    await get(proxy(), '/tiles/5/1/2.pbf')
    buildName = '20261230'
    const tiles = proxy()
    const current = (await tiles.tileJSON()).tiles[0]!.replace('{z}/{x}/{y}', '5/1/2')
    down = true
    const stale = await get(tiles, current)
    expect(await read(stale)).toBe('tile /planet/20261223/5/1/2.pbf')
    expect(stale.headers.get('Cache-Control')).toBe('public, max-age=3600, stale-while-revalidate=86400')
    down = false
    const fresh = await get(tiles, current)
    expect(await read(fresh)).toBe('tile /planet/20261230/5/1/2.pbf')
    expect(fresh.headers.get('ETag')).not.toBe(stale.headers.get('ETag'))
  })

  test('leaves a failing host alone after three failures', async () => {
    const tiles = proxy()
    await tiles.tileJSON()
    down = true
    for (let x = 0; x < 6; x++)
      expect((await get(tiles, `/tiles/5/${x}/0.pbf`)).status).toBe(503)
    expect(tilesAsked()).toHaveLength(3)
  })

  test('tries each host in turn, and says what an archive needs instead', async () => {
    const errors: unknown[] = []
    const tiles = proxy({ upstream: [`${host.url.origin}/archive.json`, `${host.url.origin}/relative.json`] })
    expect((await tiles.tileJSON()).tiles[0]).toStartWith('/tiles/{z}/{x}/{y}.png?v=')
    const png = await get(tiles, '/tiles/5/1/2.png')
    expect([png.status, png.headers.get('Content-Type'), png.headers.get('Content-Encoding')]).toEqual([200, 'image/png', null])
    rmSync(dir, { recursive: true })
    await expect(proxy({ upstream: `${host.url.origin}/archive.json`, onError: error => errors.push(error) }).tileJSON()).rejects.toThrow()
    expect(String(errors[0])).toContain('createTileServer')
  })

  test('holds the disk to its size', async () => {
    const tiles = proxy({ maxTiles: 10 })
    for (let x = 0; x < 14; x++)
      await get(tiles, `/tiles/5/${x}/0.pbf`)
    await Bun.sleep(50)
    const kept = readdirSync(dir, { recursive: true }).filter(name => String(name).endsWith('.pbf'))
    expect(kept.length).toBeGreaterThan(0)
    expect(kept.length).toBeLessThanOrEqual(10)
    expect(kept.some(name => String(name).endsWith('/13/0.pbf'))).toBe(true)
  })
})
