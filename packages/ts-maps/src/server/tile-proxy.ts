// Your own tile address in front of somebody else's tile host, for Bun.
//
// `createTileServer` serves an archive you hold. This serves a host you do
// not: it reads the host's TileJSON, hands out tile URLs on your own origin,
// and keeps every tile it fetches on disk. Visitors never talk to the host, a
// key it needs stays on the server, and a tile seen once keeps working while
// the host is down.
//
//   GET {basePath}/tiles.json         the host's TileJSON, with your tile URLs
//   GET {basePath}/{z}/{x}/{y}.pbf    a tile, from disk or from the host
//
// The version in a tile URL is a hash of the host's tile URL template. Hosts
// that publish a build under a new path (`/planet/20261223/…`, as
// `ts-maps/worker` does) or a new `?v=` therefore get new URLs here, and both
// builds can sit on disk at once: the old one answers if the host fails.

import type { TileJSON } from './tile-server'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { acceptsEncoding, matchesEtag } from '../core-map/pmtiles/http'

/** A tile host: where its TileJSON is, and what to send it. */
export interface TileHost {
  /** TileJSON URL, e.g. `https://tiles.mapshq.org/tiles.json`. */
  url: string
  /** Headers for this host's TileJSON and tiles, such as its key. Never sent to visitors or to another host. */
  headers?: Record<string, string>
}

export interface TileProxyOptions {
  /** The host, or several to try in order: a TileJSON URL, or one with the headers it needs. */
  upstream: string | TileHost | Array<string | TileHost>
  /** Headers for `upstream` when it is a single URL. Several hosts each name their own. */
  upstreamHeaders?: Record<string, string>
  /** Directory the tiles are kept in. Give each proxy its own. */
  cacheDir: string
  /** Tiles kept on disk. Over it, the oldest tenth goes. Default 10,000. */
  maxTiles?: number
  /** Path prefix the routes live under, e.g. `/tiles`. Default: none. */
  basePath?: string
  /** Public URL of `basePath`, for the tile URLs in TileJSON. Default: the request's origin + `basePath`. */
  publicUrl?: string
  /** TileJSON `attribution`. Default: the host's. */
  attribution?: string
  /** Milliseconds to wait for the host. Default 10,000. */
  timeout?: number
  /** Milliseconds the host's TileJSON is trusted before it is read again. Default 300,000. */
  refresh?: number
  /** `Cache-Control` for tiles requested under the current version. */
  cacheControl?: string
  /** `Cache-Control` for tiles requested without it, or answered from an older build. */
  unversionedCacheControl?: string
  /** `Cache-Control` for the TileJSON document. */
  tileJSONCacheControl?: string
  /** `Access-Control-Allow-Origin`. Default `*`; `false` sends no CORS headers. */
  cors?: string | false
  /** Extra headers on every response. */
  headers?: Record<string, string>
  /** Called with failures of the host or the disk. Default: `console.error`. */
  // eslint-disable-next-line no-unused-vars
  onError?: (error: unknown) => void
}

export interface ProxiedTile {
  /** The tile, gzipped for vector tiles. Empty when the host says there is nothing here. */
  data: Uint8Array
  gzipped: boolean
  /** `disk` and `host` are the current build; `stale` is an older one, kept for when the host fails. */
  from: 'disk' | 'host' | 'stale'
  /** The build the tile belongs to. */
  version: string
}

export interface TileProxy {
  /** Answer a request, or `undefined` for paths the proxy does not own. */
  // eslint-disable-next-line no-unused-vars
  handle: (request: Request) => Promise<Response | undefined>
  /** `handle` for `Bun.serve`: paths it does not own get a `404`. */
  // eslint-disable-next-line no-unused-vars
  fetch: (request: Request) => Promise<Response>
  /** One tile, fetched and kept if need be; `null` where the host has none. Throws when neither host nor disk can answer. */
  // eslint-disable-next-line no-unused-vars
  tile: (z: number, x: number, y: number) => Promise<ProxiedTile | null>
  /** The TileJSON document, with tile URLs under `publicUrl` (or `baseUrl`). */
  // eslint-disable-next-line no-unused-vars
  tileJSON: (baseUrl?: string) => Promise<TileJSON>
}

/** What the host's TileJSON says, and the template to ask it with. */
interface Build {
  version: string
  ext: string
  document: Record<string, unknown>
  /** Absent for a build remembered from disk while the host is down. */
  template?: string
  headers?: Record<string, string>
}

const TILE_PATH = /^\/(\d{1,2})\/(\d{1,8})\/(\d{1,8})\.([a-z]{3,4})$/
const MAX_TILE_BYTES = 16 * 1024 * 1024
const MAX_ZOOM = 30
/** After this many failures in a row the host is left alone for a while. */
const FAILURE_LIMIT = 3
const COOLDOWN = 60_000
const BUILD_FILE = 'build.json'
const CONTENT_TYPES: Record<string, string> = {
  pbf: 'application/vnd.mapbox-vector-tile',
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
}
const ALIASES: Record<string, string> = { mvt: 'pbf', jpeg: 'jpg' }
const canonical = (ext: string): string => ALIASES[ext] ?? ext

/**
 * Serve another host's tiles from your own origin, keeping them on disk.
 *
 * ```ts
 * const tiles = createTileProxy({
 *   upstream: { url: 'https://tiles.mapshq.org/tiles.json', headers: { 'X-MapsHQ-Key': process.env.MAPSHQ_KEY! } },
 *   cacheDir: 'storage/tiles',
 *   basePath: '/tiles',
 * })
 * Bun.serve({ port: 8080, fetch: tiles.fetch })
 * ```
 */
export function createTileProxy(options: TileProxyOptions): TileProxy {
  const upstreams: TileHost[] = typeof options.upstream === 'string'
    ? [{ url: options.upstream, headers: options.upstreamHeaders }]
    : [options.upstream].flat().map(host => typeof host === 'string' ? { url: host } : host)
  if (options.upstreamHeaders && typeof options.upstream !== 'string')
    throw new Error('createTileProxy: `upstreamHeaders` is for a single `upstream` URL; give each host its own `headers`')
  if (!upstreams.length)
    throw new Error('createTileProxy: `upstream` needs at least one TileJSON URL')
  const base = (options.basePath ?? '').replace(/\/+$/, '')
  const root = options.cacheDir
  const maxTiles = options.maxTiles ?? 10_000
  const refresh = options.refresh ?? 300_000
  const timeout = options.timeout ?? 10_000
  const cors = options.cors === undefined ? '*' : options.cors
  const report = options.onError ?? ((error: unknown) => {
    // eslint-disable-next-line no-console
    console.error('[ts-maps/server]', error)
  })

  let build: Build | undefined
  let buildReadAt = 0
  let readingBuild: Promise<Build> | undefined
  let failures = 0
  let restUntil = 0
  const reading = new Map<string, Promise<ProxiedTile | null>>()

  const ask = (url: string, headers?: Record<string, string>): Promise<Response> =>
    fetch(url, { headers, signal: AbortSignal.timeout(timeout) })

  async function writeAtomically(file: string, data: Uint8Array | string): Promise<void> {
    const temporary = `${file}.${randomUUID()}.tmp`
    await mkdir(dirname(file), { recursive: true })
    try {
      await writeFile(temporary, data)
      await rename(temporary, file)
    }
    finally {
      await rm(temporary, { force: true })
    }
  }

  async function askForBuild({ url, headers }: TileHost): Promise<Build> {
    const response = await ask(url, headers)
    if (!response.ok)
      throw new Error(`${new URL(url).host} answered its TileJSON with HTTP ${response.status}`)
    const { tiles, ...document } = await response.json() as { tiles?: unknown } & Record<string, unknown>
    const first = Array.isArray(tiles) ? tiles[0] : undefined
    if (typeof first !== 'string')
      throw new Error(`${new URL(url).host} names no tiles in its TileJSON`)
    if (first.startsWith('pmtiles://'))
      throw new Error(`${new URL(url).host} publishes an archive, not tile URLs: open it with createTileServer`)
    // `new URL` would escape the braces, so resolve a relative template by hand.
    const template = /^https?:\/\//.test(first) ? first : new URL(first, url).href.replaceAll('%7B', '{').replaceAll('%7D', '}')
    const ext = canonical(/\{y\}\.([a-z]{3,4})/.exec(template)?.[1] ?? (typeof document.format === 'string' ? document.format : 'pbf'))
    const version = createHash('sha256').update(template).digest('hex').slice(0, 16)
    return { version, ext, document, template, headers }
  }

  async function readBuild(): Promise<Build> {
    const errors: unknown[] = []
    for (const host of upstreams) {
      try {
        const found = await askForBuild(host)
        const { version, ext, document } = found
        // The template and the headers can carry a key, so only what is needed offline is kept.
        await writeAtomically(join(root, BUILD_FILE), JSON.stringify({ version, ext, document })).catch(report)
        return found
      }
      catch (error) {
        errors.push(error)
      }
    }
    for (const error of errors)
      report(error)
    if (build)
      return build
    const remembered = await readFile(join(root, BUILD_FILE), 'utf8').then(text => JSON.parse(text) as Build).catch(() => undefined)
    if (remembered)
      return remembered
    throw new Error('No tile host answered, and none has before', { cause: errors[0] })
  }

  function currentBuild(): Promise<Build> {
    // A build without a template is a memory: ask again as soon as the rest is over.
    const wait = build && !build.template ? Math.min(refresh, COOLDOWN) : refresh
    if (build && Date.now() - buildReadAt < wait)
      return Promise.resolve(build)
    readingBuild ??= readBuild()
      .then((found) => {
        build = found
        buildReadAt = Date.now()
        return found
      })
      .finally(() => { readingBuild = undefined })
    return readingBuild
  }

  const fromDisk = (version: string, path: string): Promise<Uint8Array | undefined> =>
    readFile(join(root, version, path)).then(data => new Uint8Array(data), () => undefined)

  async function fromOlderBuild(current: string, path: string): Promise<ProxiedTile | undefined> {
    const builds = await readdir(root, { withFileTypes: true }).catch(() => [])
    for (const entry of builds) {
      if (!entry.isDirectory() || entry.name === current)
        continue
      const data = await fromDisk(entry.name, path)
      if (data)
        return { data, gzipped: path.endsWith('.pbf'), from: 'stale', version: entry.name }
    }
    return undefined
  }

  // How many tiles are on disk: counted once, then kept up to date.
  let counted: Promise<number> | undefined
  async function tilesOnDisk(): Promise<string[]> {
    const names = await readdir(root, { recursive: true }).catch(() => [])
    return names.filter(name => /[\\/]\d+\.[a-z]{3,4}$/.test(name)).map(name => join(root, name))
  }
  async function trim(): Promise<number> {
    const files = await Promise.all((await tilesOnDisk()).map(async file => ({ file, at: (await stat(file).catch(() => undefined))?.mtimeMs ?? 0 })))
    if (files.length <= maxTiles)
      return files.length
    const extra = files.sort((a, b) => a.at - b.at).slice(0, files.length - Math.floor(maxTiles * 0.9))
    await Promise.all(extra.map(({ file }) => rm(file, { force: true })))
    return files.length - extra.length
  }
  function countTile(): void {
    counted = (counted ? counted.then(count => count + 1) : tilesOnDisk().then(files => files.length))
      .then(count => count > maxTiles ? trim() : count)
      .catch((error) => {
        report(error)
        return 0
      })
  }

  async function fromHost(from: Build, z: number, x: number, y: number, path: string): Promise<ProxiedTile | null> {
    if (!from.template || restUntil > Date.now())
      throw new Error('The tile host is not answering')
    try {
      const response = await ask(from.template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)), from.headers)
      if (response.status === 404) {
        failures = 0
        return null
      }
      if (!response.ok)
        throw new Error(`${new URL(from.template).host} answered tile ${z}/${x}/${y} with HTTP ${response.status}`)
      if (Number(response.headers.get('Content-Length')) > MAX_TILE_BYTES)
        throw new Error(`Tile ${z}/${x}/${y} is larger than ${MAX_TILE_BYTES} bytes`)
      // `fetch` has inflated it. Vector tiles are kept the way they are served.
      const body = new Uint8Array(await response.arrayBuffer())
      const gzipped = from.ext === 'pbf'
      const data = gzipped && body.length && !(body[0] === 0x1F && body[1] === 0x8B) ? new Uint8Array(gzipSync(body)) : body
      failures = 0
      await writeAtomically(join(root, from.version, path), data).then(countTile, report)
      return { data, gzipped, from: 'host', version: from.version }
    }
    catch (error) {
      if (++failures >= FAILURE_LIMIT) {
        failures = 0
        restUntil = Date.now() + COOLDOWN
      }
      report(error)
      throw error
    }
  }

  async function tile(z: number, x: number, y: number): Promise<ProxiedTile | null> {
    const from = await currentBuild()
    const path = `${z}/${x}/${y}.${from.ext}`
    const kept = await fromDisk(from.version, path)
    if (kept)
      return { data: kept, gzipped: from.ext === 'pbf', from: 'disk', version: from.version }

    const key = `${from.version}/${path}`
    let pending = reading.get(key)
    if (!pending) {
      pending = fromHost(from, z, x, y, path)
        .catch(async (error) => {
          const older = await fromOlderBuild(from.version, path)
          if (older)
            return older
          throw error
        })
        .finally(() => reading.delete(key))
      reading.set(key, pending)
    }
    return pending
  }

  async function tileJSON(baseUrl?: string): Promise<TileJSON> {
    const { document, ext, version } = await currentBuild()
    const url = (options.publicUrl ?? baseUrl ?? base).replace(/\/$/, '')
    return {
      ...document,
      ...(options.attribution === undefined ? {} : { attribution: options.attribution }),
      tiles: [`${url}/{z}/{x}/{y}.${ext}?v=${version}`],
    } as unknown as TileJSON
  }

  function respond(request: Request, status: number, body: Uint8Array | string | null, extra: Record<string, string> = {}): Response {
    const headers = new Headers(options.headers)
    if (cors) {
      headers.set('Access-Control-Allow-Origin', cors)
      headers.set('Access-Control-Expose-Headers', 'ETag, Content-Encoding, Content-Length')
    }
    for (const [name, value] of Object.entries(extra))
      headers.set(name, value)
    if (body !== null)
      headers.set('Content-Length', String(typeof body === 'string' ? new TextEncoder().encode(body).length : body.length))
    return new Response(request.method === 'HEAD' ? null : body as BodyInit | null, { status, headers })
  }

  async function serveTile(request: Request, url: URL, z: number, x: number, y: number, ext: string): Promise<Response> {
    const plain = { 'Content-Type': 'text/plain; charset=utf-8' }
    if (z > MAX_ZOOM || x >= 2 ** z || y >= 2 ** z)
      return respond(request, 400, `Tile ${z}/${x}/${y} does not exist`, plain)
    const { document, ext: served, version } = await currentBuild()
    if (canonical(ext) !== served)
      return respond(request, 404, `This host serves .${served} tiles`, plain)

    const forCurrent = url.searchParams.get('v') === version
    const caching = (current: boolean): Record<string, string> => ({
      'Cache-Control': current && forCurrent
        ? options.cacheControl ?? 'public, max-age=31536000, immutable'
        : options.unversionedCacheControl ?? 'public, max-age=3600, stale-while-revalidate=86400',
    })
    // Past the host's zooms the client overzooms, so do not bother the host.
    if (z < Number(document.minzoom ?? 0) || z > Number(document.maxzoom ?? MAX_ZOOM))
      return respond(request, 404, 'Tile outside the host\'s zooms', { ...plain, ...caching(true) })

    const found = await tile(z, x, y)
    if (!found)
      return respond(request, 404, 'The host has no such tile', { ...plain, ...caching(false) })
    const cache = caching(found.from !== 'stale')
    if (!found.data.length)
      return respond(request, 204, null, cache)

    const asStored = !found.gzipped || acceptsEncoding(request.headers.get('Accept-Encoding'), 'gzip')
    const etag = `"${found.version}-${z}-${x}-${y}${found.gzipped && asStored ? '-gzip' : ''}"`
    const headers: Record<string, string> = { 'Content-Type': CONTENT_TYPES[served] ?? 'application/octet-stream', 'ETag': etag, ...cache }
    if (found.gzipped)
      headers.Vary = 'Accept-Encoding'
    if (matchesEtag(request.headers.get('If-None-Match'), etag))
      return respond(request, 304, null, headers)
    if (found.gzipped && asStored)
      headers['Content-Encoding'] = 'gzip'
    return respond(request, 200, asStored ? found.data : new Uint8Array(gunzipSync(found.data, { maxOutputLength: MAX_TILE_BYTES })), headers)
  }

  async function handle(request: Request): Promise<Response | undefined> {
    const url = new URL(request.url)
    if (base && url.pathname !== base && !url.pathname.startsWith(`${base}/`))
      return undefined
    const rest = url.pathname.slice(base.length)
    const isTileJSON = rest === '' || rest === '/' || rest === '/tiles.json'
    const match = isTileJSON ? null : TILE_PATH.exec(rest)
    if (!isTileJSON && !match)
      return undefined

    if (request.method === 'OPTIONS') {
      return respond(request, 204, null, cors
        ? { 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Allow-Headers': '*', 'Access-Control-Max-Age': '86400' }
        : { Allow: 'GET, HEAD, OPTIONS' })
    }
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return respond(request, 405, 'Method not allowed', { 'Allow': 'GET, HEAD, OPTIONS', 'Content-Type': 'text/plain; charset=utf-8' })

    try {
      if (!isTileJSON) {
        const [, z, x, y, ext] = match!
        return await serveTile(request, url, Number(z), Number(x), Number(y), ext!)
      }
      return respond(request, 200, JSON.stringify(await tileJSON(`${url.origin}${base}`)), {
        'Content-Type': 'application/json',
        'Cache-Control': options.tileJSONCacheControl ?? 'public, max-age=300',
        ...(options.publicUrl ? {} : { Vary: 'Host' }),
      })
    }
    catch {
      // Already reported, where it failed.
      return respond(request, 503, 'The tile host is not answering', { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' })
    }
  }

  return {
    handle,
    fetch: async request => (await handle(request)) ?? respond(request, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' }),
    tile,
    tileJSON,
  }
}
