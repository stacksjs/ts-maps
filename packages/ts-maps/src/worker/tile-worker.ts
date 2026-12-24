// A Cloudflare Worker that serves tiles out of a PMTiles archive in R2,
// cached at the edge one tile at a time: vector tiles (MVT) and raster tiles
// (PNG, JPEG, WebP, AVIF; elevation as Terrarium or Mapbox RGB PNG, say).
//
// Reading an archive straight from a bucket works (`pmtiles://` in the
// browser), but every tile is then a ranged GET that goes all the way to R2:
// uncached, 160-600 ms. Put this Worker on the bucket's hostname and the same
// archive is served as plain `{z}/{x}/{y}.pbf` URLs, each one cached in the
// colo that first asked for it, so a repeat tile never leaves the edge:
//
//   GET /tiles.json                    the bucket's `tiles.json`, its
//                                      `pmtiles://` archive rewritten into
//                                      tile URLs on this host
//   GET /<archive>/{z}/{x}/{y}.pbf     one tile from `<archive>.pmtiles`;
//                                      `.png`, `.jpg`, `.webp` or `.avif`
//                                      for a raster archive, as its header says
//   GET|HEAD anything else             the R2 object of that key, with Range,
//                                      so `pmtiles://` clients and any other
//                                      file in the bucket keep working
//
// Tile URLs carry the archive's own key (`/planet/20261006/14/2620/6332.pbf`).
// Builds are published under new keys, so a tile URL never changes meaning
// and is cached `immutable` for a year: by browsers, and here, in
// `caches.default`. Publishing a new build changes `tiles.json` (cached for a
// minute), which changes every tile URL at once.
//
// Below the response cache, each isolate keeps open readers for the archives
// it has served (header, root and leaf directories decoded in memory, LRU
// bounded), and leaf directories also go to the Cache API, so even a cold
// isolate usually needs exactly one R2 read per new tile.

import type { ExecutionContext, R2Bucket, R2Object, R2ObjectBody, R2Range, WorkerCache } from './types'
import { compressionName } from '../core-map/pmtiles/compression'
import type { TileTypeCode } from '../core-map/pmtiles/header'
import { Compression, TileType, tileTypeContentType } from '../core-map/pmtiles/header'
import { acceptsEncoding, matchesEtag, tileInArchive } from '../core-map/pmtiles/http'
import { PMTiles } from '../core-map/pmtiles/PMTiles'
import { isPMTilesUrl, pmtilesArchiveUrl } from '../core-map/pmtiles/protocol'
import { PMTILES_MAX_ZOOM } from '../core-map/pmtiles/tileid'
import { ArchiveNotFoundError, hasBody, R2Source } from './r2'

export interface TileWorkerOptions {
  /** Name of the R2 bucket binding in `wrangler.toml`. Default `TILES`. */
  binding?: string
  /** Key of the published TileJSON in the bucket, served at `/<key>`. Default `tiles.json`. */
  tilejsonKey?: string
  /**
   * `Cache-Control` for tiles (and their `204` / `404` answers). Tile URLs
   * name an archive build, so the default is a year, `immutable`.
   */
  tileCacheControl?: string
  /** `Cache-Control` for the TileJSON. Default one minute, so a new build goes live within a minute. */
  tilejsonCacheControl?: string
  /**
   * A second cache tier shared by every data center.
   *
   * `caches.default` is local to one data center, and Cloudflare's tiered
   * cache does not reach it, so without this each city cuts each tile out of
   * the archive itself: a header read, a directory read and a range read, a
   * second or so. With it, a tile cut once is written back to the bucket as
   * its own small object under `prefix`, and every other data center fetches
   * that object from `origin` (a public hostname of the same bucket) through
   * Cloudflare's CDN, where tiered cache applies: a nearby upper tier answers,
   * and R2 is asked once per region.
   */
  tileStore?: {
    /** Public origin of the bucket, e.g. `https://tiles-origin.example.com`. */
    origin: string
    /** Key prefix for stored tiles. Default `_tiles/`. */
    prefix?: string
  }
  /**
   * Gate every request before any cache is read, so cached tiles are gated
   * too. Return a `Response` to refuse (it gets the CORS headers, so a
   * browser can read it), nothing to allow, or `{ context }` to allow and
   * hand `onServed` a small value, an account id say. Never asked for an
   * `OPTIONS` preflight.
   */
  // eslint-disable-next-line no-unused-vars
  authorize?: (request: Request, env: TileWorkerEnv, ctx: ExecutionContext) => AuthorizeResult | Promise<AuthorizeResult>
  /**
   * Told once per tile, TileJSON or bucket object served, through
   * `ctx.waitUntil`, after the response is made: for usage accounting. A
   * failure here never touches the response.
   */
  // eslint-disable-next-line no-unused-vars
  onServed?: (event: TileServedEvent, env: TileWorkerEnv, ctx: ExecutionContext) => void | Promise<void>
  /**
   * Request headers a preflight allows besides `Range`, `If-Match` and
   * `If-None-Match`, e.g. `['X-MapsHQ-Key']`. A preflight that names its
   * headers has them allowed as well.
   */
  allowHeaders?: string[]
  /**
   * The origin the edge cache keys tiles (and PMTiles directories) on,
   * instead of the request's: with one tileset under several hostnames, a
   * tile first asked for on one is a cache hit on the others. TileJSON is
   * still cached per host, since its tile URLs name the host.
   */
  cacheOrigin?: string
  /**
   * Shape each host's TileJSON, after its tile URLs are rewritten: a name,
   * a description, an attribution of its own. Return the document to serve.
   */
  // eslint-disable-next-line no-unused-vars
  tileJson?: (document: TileJSONDocument, request: Request) => TileJSONDocument
  /** Per hostname, fields for its TileJSON: `{ 'tiles.mapshq.org': { name: 'MapsHQ' } }`. Applied before `tileJson`. */
  hosts?: Record<string, TileJSONHostFields>
  /**
   * Let a host's `attribution` (or `tileJson`) replace the published one.
   * Default false: the data's own attribution is kept, after the host's,
   * since the data's licence requires it.
   */
  replaceAttribution?: boolean
}

/** A TileJSON document, as published in the bucket. */
export type TileJSONDocument = Record<string, unknown> & { name?: string, description?: string, attribution?: string, tiles?: unknown }

/** What a host may set in its TileJSON. */
export interface TileJSONHostFields {
  name?: string
  description?: string
  attribution?: string
}

/** What `authorize` answers: a refusal, nothing (allowed), or allowed with a context for `onServed`. */
export type AuthorizeResult = Response | { context?: unknown } | void | undefined

/** A response the Worker served, for `onServed`. */
export interface TileServedEvent {
  /** A tile, the TileJSON, or another bucket object (an archive read by range, say). */
  kind: 'tile' | 'tilejson' | 'archive'
  status: number
  /** Bytes of body sent, as stored (compressed for a compressed tile). 0 for none. */
  bytes: number
  z?: number
  x?: number
  y?: number
  /** The archive key for a tile, else the object key. */
  archive: string
  /** Where it came from: this data center's cache, the shared tile store, or the bucket itself. */
  cacheTier: 'edge' | 'store' | 'origin'
  /** The hostname the request arrived on. */
  host: string
  request: Request
  /** What `authorize` attached, if anything. */
  context?: unknown
}

/**
 * A Worker's `env`: the bucket binding lives under `options.binding`. Typed
 * as `object` so an app's own `Env` interface is accepted as it is.
 */
export type TileWorkerEnv = object

/** A response, and what `onServed` is told of it. */
interface Served {
  response: Response
  event?: Omit<TileServedEvent, 'status' | 'host' | 'request' | 'context'>
}

/** A module Worker: `export default createTileWorker()`. */
export interface TileWorker {
  // eslint-disable-next-line no-unused-vars
  fetch: (request: Request, env: TileWorkerEnv, ctx: ExecutionContext) => Promise<Response>
}

const DEFAULT_TILE_CACHE = 'public, max-age=31536000, immutable'
const DEFAULT_TILEJSON_CACHE = 'public, max-age=60'
const NO_STORE = 'no-store'

/**
 * Archives an isolate keeps open. Each holds its header and up to
 * `DIRECTORY_CACHE_SIZE` compact leaf directories (~3-5 MB per planet archive),
 * keeping isolate memory comfortably inside Cloudflare Workers' 128 MB cap.
 */
const MAX_OPEN_ARCHIVES = 3
const DIRECTORY_CACHE_SIZE = 20

/**
 * The path extension of each tile type served. Vector tiles keep `.pbf`, so
 * existing tile URLs are unchanged; a raster archive answers on its own.
 */
const TILE_EXTENSIONS: Partial<Record<TileTypeCode, string>> = {
  [TileType.Mvt]: 'pbf',
  [TileType.Png]: 'png',
  [TileType.Jpeg]: 'jpg',
  [TileType.Webp]: 'webp',
  [TileType.Avif]: 'avif',
}
const EXTENSION_TYPES: Record<string, TileTypeCode> = Object.fromEntries(
  Object.entries(TILE_EXTENSIONS).map(([type, extension]) => [extension, Number(type) as TileTypeCode]),
)

/** `/<archive key>/{z}/{x}/{y}.<extension>`; the key may itself contain slashes. */
const TILE_PATH = /^\/(.+)\/(\d{1,2})\/(\d{1,8})\/(\d{1,8})\.(pbf|png|jpg|webp|avif)$/

const CORS_ORIGIN = '*'
const CORS_EXPOSE = 'ETag, Content-Range, Content-Length, Accept-Ranges, Content-Encoding'
const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': CORS_ORIGIN,
  'Access-Control-Expose-Headers': CORS_EXPOSE,
}

const TEXT = 'text/plain; charset=utf-8'
const TEXT_ENCODER = new TextEncoder()
const EMPTY_BYTES = new Uint8Array(0)

/**
 * `encodeBody: 'manual'` is how a Worker returns bytes that are *already*
 * compressed: the runtime sends them as-is under the `Content-Encoding` the
 * headers name, instead of compressing them a second time. Other runtimes
 * ignore the field.
 */
type WorkerResponseInit = ResponseInit & { encodeBody?: 'automatic' | 'manual' }

function respond(status: number, body: BodyInit | null, headers: Record<string, string> | Headers = {}, manual = false): Response {
  const all = new Headers(headers)
  all.set('Access-Control-Allow-Origin', CORS_ORIGIN)
  all.set('Access-Control-Expose-Headers', CORS_EXPOSE)
  const init: WorkerResponseInit = { status, headers: all }
  if (manual)
    init.encodeBody = 'manual'
  return new Response(body, init)
}

function text(status: number, message: string, cacheControl: string, extra: Record<string, string> = {}): Response {
  return respond(status, message, { 'Content-Type': TEXT, 'Cache-Control': cacheControl, ...extra })
}

/**
 * The edge cache and a pre-compressed body do not mix. Stored with
 * `Content-Encoding: gzip`, a tile comes back out of `caches.default` with the
 * gzip bytes and without the header, so a browser hands compressed bytes to
 * the decoder as if they were a tile. Every cache hit was broken that way.
 *
 * So the cached copy carries its encoding in a header of its own, which the
 * cache has no opinion about, and the bytes are opaque to it. On the way out
 * the encoding is restored for a client that accepts it, and the bytes are
 * inflated for one that does not.
 */
const STORED_ENCODING = 'X-Tile-Stored-Encoding'

/** The cached copy's body size, for `onServed`: the cache does not keep a `Content-Length` for every body. */
const STORED_BYTES = 'X-Tile-Stored-Bytes'

/** The entry space for cached responses. Bumped to orphan entries stored the old way. */
const CACHE_GENERATION = 'g2'

function isSafeKey(key: string): boolean {
  if (!key || key.startsWith('/') || key.endsWith('/') || /[\x00-\x1F\x7F\\]/.test(key))
    return false
  for (const seg of key.split('/')) {
    if (!seg || seg === '.' || seg === '..')
      return false
  }
  return true
}

function fnv1aHex(input: string): string {
  let hash = 0x811C9DC5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function cacheKeyFor(url: URL, origin?: string, pathname?: string): string {
  return `${origin ?? url.origin}${pathname ?? url.pathname}?cache=${CACHE_GENERATION}`
}

/** `next` with the published attribution kept in it, unless replacing was asked for. */
function keepAttribution(next: TileJSONDocument, published: unknown, replace: boolean): TileJSONDocument {
  if (replace || typeof published !== 'string' || !published)
    return next
  const given = typeof next.attribution === 'string' ? next.attribution : ''
  if (given.includes(published))
    return next
  return { ...next, attribution: given ? `${given} ${published}` : published }
}

function forCache(response: Response, bytes?: number, rawBody?: Uint8Array | null): Response {
  const headers = new Headers(response.headers)
  const encoding = headers.get('Content-Encoding')
  if (!encoding && bytes === undefined && rawBody === undefined)
    return response
  if (encoding) {
    headers.delete('Content-Encoding')
    headers.set(STORED_ENCODING, encoding)
  }
  if (bytes !== undefined)
    headers.set(STORED_BYTES, String(bytes))
  const body = rawBody !== undefined ? (rawBody as Uint8Array<ArrayBuffer> | null) : response.body
  return new Response(body, { status: response.status, statusText: response.statusText, headers })
}

/** The body size a cached copy recorded, then the header taken off. */
function storedBytes(hit: Response): { hit: Response, bytes: number } {
  const recorded = hit.headers.get(STORED_BYTES)
  if (recorded === null)
    return { hit, bytes: Number(hit.headers.get('Content-Length') ?? 0) }
  const headers = new Headers(hit.headers)
  headers.delete(STORED_BYTES)
  return { hit: new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers }), bytes: Number(recorded) }
}

/** CORS headers added to a response made elsewhere (an `authorize` refusal), keeping its own. */
function withCors(response: Response): Response {
  const headers = new Headers(response.headers)
  let changed = false
  for (const [key, value] of Object.entries(CORS)) {
    if (!headers.has(key)) {
      headers.set(key, value)
      changed = true
    }
  }
  return changed ? new Response(response.body, { status: response.status, statusText: response.statusText, headers }) : response
}

function fromCache(request: Request, hit: Response): Response {
  const encoding = hit.headers.get(STORED_ENCODING)
  if (!encoding)
    return hit
  const headers = new Headers(hit.headers)
  headers.delete(STORED_ENCODING)
  headers.set('Vary', 'Accept-Encoding')
  if (acceptsEncoding(request.headers.get('Accept-Encoding'), encoding)) {
    headers.set('Content-Encoding', encoding)
    return new Response(hit.body, { status: hit.status, headers, encodeBody: 'manual' } as WorkerResponseInit)
  }
  if (hit.body && (encoding === 'gzip' || encoding === 'deflate')) {
    headers.delete('Content-Length')
    return new Response(hit.body.pipeThrough(new DecompressionStream(encoding)), { status: hit.status, headers })
  }
  // Cannot inflate br/zstd in a Worker without native decompression: keep
  // Content-Encoding so downstream proxies/clients never mistake compressed
  // bytes for raw protobuf.
  headers.set('Content-Encoding', encoding)
  return new Response(hit.body, { status: hit.status, headers, encodeBody: 'manual' } as WorkerResponseInit)
}

/** `caches.default` where the runtime has it (Workers), else no response cache. */
function defaultCache(): WorkerCache | undefined {
  return (globalThis as { caches?: { default?: WorkerCache } }).caches?.default
}

/**
 * Shape a full `200` for the request that asked: `304` when its
 * `If-None-Match` names the ETag, headers only for `HEAD`, otherwise as is.
 * Applied to fresh and cached responses alike.
 */
function finish(request: Request, response: Response): Response {
  const etag = response.headers.get('ETag')
  const notModified = response.status === 200 && !!etag && matchesEtag(request.headers.get('If-None-Match'), etag)
  if (!notModified && request.method !== 'HEAD')
    return response
  void response.body?.cancel()
  const headers = new Headers(response.headers)
  if (notModified) {
    headers.delete('Content-Length')
    headers.delete('Content-Encoding')
  }
  return new Response(null, { status: notModified ? 304 : response.status, headers })
}

/** The fields that are set. */
function definedFields(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
}

/** `planet/20261006` → `/planet/20261006`, each segment URL-encoded. */
function keyPath(key: string): string {
  return `/${key.split('/').map(encodeURIComponent).join('/')}`
}

/**
 * The archive key behind a published tile URL:
 * `pmtiles://https://tiles.example.com/planet/20261006.pmtiles` →
 * `planet/20261006.pmtiles`. `undefined` for anything that is not one.
 */
export function archiveKeyFromTileUrl(url: unknown): string | undefined {
  if (!isPMTilesUrl(url))
    return undefined
  try {
    const key = decodeURIComponent(new URL(pmtilesArchiveUrl(url)).pathname.replace(/^\/+/, ''))
    return key.endsWith('.pmtiles') ? key : undefined
  }
  catch {
    return undefined
  }
}

/**
 * Parse a single-range `Range` header into an R2 range. Anything else
 * (absent, multi-range, malformed) is `undefined`: answered with the whole
 * object, which RFC 9110 allows for a range a server chooses to ignore.
 */
export function parseRange(header: string | null): R2Range | undefined {
  const match = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null
  if (!match)
    return undefined
  const [, from, to] = match
  if (from === '' && to === '')
    return undefined
  if (from === '')
    return { suffix: Number(to) }
  if (to === '')
    return { offset: Number(from) }
  if (Number(to) < Number(from))
    return undefined
  return { offset: Number(from), length: Number(to) - Number(from) + 1 }
}

/** The bytes `[start, end]` a range covers in an object of `size`, or `undefined` when none. */
function rangeSpan(range: R2Range, size: number): [number, number] | undefined {
  if (range.suffix !== undefined) {
    if (range.suffix === 0 || size === 0)
      return undefined
    return [Math.max(0, size - range.suffix), size - 1]
  }
  const start = range.offset ?? 0
  if (start >= size)
    return undefined
  const end = range.length === undefined ? size - 1 : Math.min(size, start + range.length) - 1
  return [start, end]
}

/** Response headers for an R2 object, the way the bucket's public endpoint sends them. */
function objectHeaders(object: R2Object): Headers {
  const headers = new Headers()
  if (object.writeHttpMetadata)
    object.writeHttpMetadata(headers)
  else if (object.httpMetadata?.contentType)
    headers.set('Content-Type', object.httpMetadata.contentType)
  if (!headers.has('Content-Type'))
    headers.set('Content-Type', 'application/octet-stream')
  headers.set('ETag', object.httpEtag || `"${object.etag}"`)
  headers.set('Last-Modified', object.uploaded.toUTCString())
  headers.set('Accept-Ranges', 'bytes')
  return headers
}

/**
 * The tile Worker. Bind an R2 bucket and export it:
 *
 * ```ts
 * import { createTileWorker } from 'ts-maps/worker'
 * export default createTileWorker()
 * ```
 */
export function createTileWorker(options: TileWorkerOptions = {}): TileWorker {
  const binding = options.binding ?? 'TILES'
  const tilejsonKey = (options.tilejsonKey ?? 'tiles.json').replace(/^\/+/, '')
  const tilejsonPath = `/${tilejsonKey}`
  const tileCacheControl = options.tileCacheControl ?? DEFAULT_TILE_CACHE
  const tilejsonCacheControl = options.tilejsonCacheControl ?? DEFAULT_TILEJSON_CACHE

  /** A byte count to keep with a cached copy, only when someone is counting. */
  const metered = (bytes: number): number | undefined => options.onServed ? bytes : undefined

  // Open readers, by archive key. Map order is LRU order. A reader is shared
  // by every request the isolate handles, so a burst of tiles from one map
  // view shares one header read and one read per leaf directory.
  const archives = new Map<string, { archive: PMTiles, source: R2Source }>()

  function bucketOf(env: TileWorkerEnv): R2Bucket {
    const bucket = (env as Record<string, unknown> | undefined)?.[binding] as R2Bucket | undefined
    if (!bucket || typeof bucket.get !== 'function')
      throw new Error(`ts-maps/worker: no R2 bucket bound as \`${binding}\` (add an [[r2_buckets]] binding to wrangler.toml)`)
    return bucket
  }

  function openArchive(bucket: R2Bucket, key: string, origin: string): { archive: PMTiles, source: R2Source } {
    const open = archives.get(key)
    if (open) {
      open.source.readThrough(bucket)
      archives.delete(key)
      archives.set(key, open)
      return open
    }
    const source = new R2Source(bucket, key, { cache: defaultCache(), cacheKeyPrefix: `${tileCacheOrigin ?? origin}/__pmtiles` })
    // No `revalidate`: builds are published under new keys, and an archive
    // overwritten in place anyway is caught by the ETag precondition on
    // every directory and tile read.
    const opened = { archive: new PMTiles(source, { directoryCacheSize: DIRECTORY_CACHE_SIZE }), source }
    archives.set(key, opened)
    while (archives.size > MAX_OPEN_ARCHIVES)
      archives.delete(archives.keys().next().value!)
    return opened
  }

  interface TileResult { response: Response, cacheable: boolean, bytes: number, rawBody?: Uint8Array | null, encoding?: string }

  /**
   * A tile cut from the archive. A reader is shared by every request in the
   * isolate, so one read that fails in R2 fails every tile waiting on it: a
   * whole map view at once. The failed reader is dropped and the tile read
   * once more through a new one; when that fails too the answer is a 503 the
   * client may ask again, never cached.
   */
  async function tileResponse(bucket: R2Bucket, archiveKey: string, origin: string, z: number, x: number, y: number, extension: string, ctx: ExecutionContext): Promise<TileResult> {
    const opened = openArchive(bucket, archiveKey, origin)
    try {
      return await cutTile(opened, archiveKey, z, x, y, extension, ctx)
    }
    catch (error) {
      // eslint-disable-next-line no-console
      console.warn(`[ts-maps/worker] ${archiveKey} ${z}/${x}/${y}: read failed, trying once more`, error)
    }
    // Only the first to fail throws the reader away; the rest share its replacement.
    if (archives.get(archiveKey) === opened)
      archives.delete(archiveKey)
    try {
      return await cutTile(openArchive(bucket, archiveKey, origin), archiveKey, z, x, y, extension, ctx)
    }
    catch (error) {
      // eslint-disable-next-line no-console
      console.error(`[ts-maps/worker] ${archiveKey} ${z}/${x}/${y}: read failed twice`, error)
      return { response: text(503, 'Tile archive unavailable', NO_STORE, { 'Retry-After': '1' }), cacheable: false, bytes: 0 }
    }
  }

  async function cutTile({ archive, source }: { archive: PMTiles, source: R2Source }, archiveKey: string, z: number, x: number, y: number, extension: string, ctx: ExecutionContext): Promise<TileResult> {
    try {
      const [header, version] = await Promise.all([archive.getHeader(), archive.getVersion()])

      // One URL per tile: the archive's own extension, never another's.
      const served = TILE_EXTENSIONS[header.tileType as TileTypeCode]
      if (!served)
        return { response: text(404, 'This archive holds a tile type this Worker does not serve', tileCacheControl), cacheable: true, bytes: 0 }
      if (served !== extension)
        return { response: text(404, `This archive holds .${served} tiles`, tileCacheControl), cacheable: true, bytes: 0 }
      if (!tileInArchive(header, z, x, y))
        return { response: text(404, 'Tile outside archive bounds', tileCacheControl), cacheable: true, bytes: 0 }

      const tile = await archive.getTile(z, x, y)
      if (!tile)
        return { response: respond(204, null, { 'Cache-Control': tileCacheControl }), cacheable: true, bytes: 0, rawBody: null }

      // Archives store tiles compressed (gzip, for every planetiler build).
      // Those bytes go out untouched: `Content-Encoding` says what they are
      // and `encodeBody: 'manual'` stops the runtime compressing them again.
      // Cloudflare inflates them itself for the rare client without gzip.
      const compressed = tile.compression !== Compression.None && tile.compression !== Compression.Unknown
      const encoding = compressed ? compressionName(tile.compression) : undefined
      const headers: Record<string, string> = {
        'Content-Type': tileTypeContentType(header.tileType),
        'Cache-Control': tileCacheControl,
        'ETag': `"${version}-${tile.offset.toString(36)}-${tile.data.length.toString(36)}"`,
      }
      if (encoding) {
        headers['Content-Encoding'] = encoding
        headers.Vary = 'Accept-Encoding'
      }
      return { response: respond(200, tile.data as Uint8Array<ArrayBuffer>, headers, compressed), cacheable: true, bytes: tile.data.length, rawBody: tile.data, encoding }
    }
    catch (error) {
      if (!(error instanceof ArchiveNotFoundError))
        throw error
      archives.delete(archiveKey)
      // Not cached: the archive may simply not be uploaded yet.
      return { response: text(404, `No archive at ${archiveKey}`, NO_STORE), cacheable: false, bytes: 0 }
    }
    finally {
      // Leaf directories this request read went to the Cache API; keep the
      // isolate alive until they are written.
      for (const write of source.takePending())
        ctx.waitUntil(write)
    }
  }

  const tileStore = options.tileStore
  const tileStoreOrigin = tileStore?.origin.replace(/\/$/, '')
  const tileCacheOrigin = options.cacheOrigin?.replace(/\/$/, '')
  const tileStorePrefix = tileStore?.prefix ?? '_tiles/'

  /**
   * The tile as its own object, through Cloudflare's CDN so tiered cache
   * applies. `undefined` when it has not been stored yet, or the origin is
   * unreachable: the caller cuts it from the archive, as before. A zero-byte
   * object is a tile the archive does not have.
   */
  async function fromTileStore(key: string, contentType: string): Promise<{ response: Response, bytes: number } | undefined> {
    let stored: Response
    try {
      stored = await fetch(`${tileStoreOrigin}/${key.split('/').map(encodeURIComponent).join('/')}`, {
        // Never cache 404/5xx at the CDN tier: a first miss is written to R2
        // right away and other colos must see it on their next fetch.
        cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 31536000, '404': 0, '500-599': 0 } },
      } as RequestInit)
    }
    catch {
      return undefined
    }
    if (stored.status !== 200) {
      void stored.body?.cancel()
      return undefined
    }
    const headers = new Headers({
      'Content-Type': contentType,
      'Cache-Control': tileCacheControl,
      ...CORS,
    })
    const etag = stored.headers.get('ETag')
    if (etag)
      headers.set('ETag', etag)
    const bytes = Number(stored.headers.get('Content-Length') ?? 0)
    if (stored.headers.get('Content-Length') === '0') {
      void stored.body?.cancel()
      return { response: new Response(null, { status: 204, headers }), bytes }
    }
    // The body arrives decoded, whatever the object was stored as, and the
    // runtime compresses it again for the client that asked.
    return { response: new Response(stored.body, { status: 200, headers }), bytes }
  }

  /** Write a tile cut from the archive back to the bucket for every other data center. */
  async function storeTile(bucket: R2Bucket, key: string, bytes: Uint8Array, contentType: string, encoding?: string): Promise<void> {
    await bucket.put!(key, bytes, {
      httpMetadata: {
        contentType,
        cacheControl: tileCacheControl,
        ...(encoding ? { contentEncoding: encoding } : {}),
      },
    })
  }

  async function serveTile(request: Request, url: URL, bucket: R2Bucket, ctx: ExecutionContext, match: RegExpExecArray): Promise<Served> {
    const [, rawKey, zs, xs, ys, extension] = match
    const contentType = tileTypeContentType(EXTENSION_TYPES[extension!]!)
    const z = Number(zs)
    const x = Number(xs)
    const y = Number(ys)
    if (z > PMTILES_MAX_ZOOM || x >= 2 ** z || y >= 2 ** z)
      return { response: text(400, `Tile ${z}/${x}/${y} does not exist`, NO_STORE) }
    let decodedKey: string
    try {
      decodedKey = decodeURIComponent(rawKey!)
    }
    catch {
      return { response: text(400, 'Malformed archive key', NO_STORE) }
    }
    if (!isSafeKey(decodedKey))
      return { response: text(400, 'Malformed archive key', NO_STORE) }
    const archiveKey = `${decodedKey}.pmtiles`
    const event = (cacheTier: TileServedEvent['cacheTier'], bytes: number): Served['event'] => ({ kind: 'tile', archive: archiveKey, z, x, y, cacheTier, bytes })

    // Keyed on the canonical decoded path alone: a query string or alternate
    // percent-encoding must not bypass the cache and reach R2. On `cacheOrigin`
    // where one is set, so every hostname of the tileset shares the tile.
    const cache = defaultCache()
    const canonicalPath = `${keyPath(decodedKey)}/${z}/${x}/${y}.${extension}`
    const cacheKey = cacheKeyFor(url, tileCacheOrigin ?? url.origin, canonicalPath)
    const cached = await cache?.match(cacheKey)
    if (cached) {
      const { hit, bytes } = options.onServed ? storedBytes(cached) : { hit: cached, bytes: 0 }
      return { response: finish(request, fromCache(request, hit)), event: event('edge', bytes) }
    }

    const storedKey = `${tileStorePrefix}${archiveKey.slice(0, -'.pmtiles'.length)}/${z}/${x}/${y}.${extension}`
    const tiered = tileStore ? await fromTileStore(storedKey, contentType) : undefined
    if (tiered) {
      const { response, bytes } = tiered
      if (cache)
        ctx.waitUntil(cache.put(cacheKey, forCache(response.clone(), metered(bytes))).catch(() => {}))
      return { response: finish(request, response), event: event('store', bytes) }
    }

    const { response, cacheable, bytes, rawBody, encoding } = await tileResponse(bucket, archiveKey, url.origin, z, x, y, extension!, ctx)
    if (cache && cacheable) {
      const cacheCopy = rawBody !== undefined
        ? forCache(response, metered(bytes), rawBody)
        : forCache(response.clone(), metered(bytes))
      ctx.waitUntil(cache.put(cacheKey, cacheCopy).catch(() => {}))
    }
    if (tileStore && cacheable && bucket.put && (response.status === 200 || response.status === 204))
      ctx.waitUntil(storeTile(bucket, storedKey, rawBody ?? EMPTY_BYTES, contentType, encoding).catch(() => {}))
    return { response: finish(request, response), event: event('origin', bytes) }
  }

  /**
   * The tile URL extension of an archive, from its header. `pbf` when the
   * header cannot be read (the archive not uploaded yet, say), as before.
   */
  async function archiveExtension(bucket: R2Bucket, archiveKey: string, origin: string, ctx: ExecutionContext): Promise<string> {
    const { archive, source } = openArchive(bucket, archiveKey, origin)
    try {
      return TILE_EXTENSIONS[(await archive.getHeader()).tileType as TileTypeCode] ?? 'pbf'
    }
    catch (error) {
      if (error instanceof ArchiveNotFoundError)
        archives.delete(archiveKey)
      return 'pbf'
    }
    finally {
      for (const write of source.takePending())
        ctx.waitUntil(write)
    }
  }

  async function serveTileJSON(request: Request, url: URL, bucket: R2Bucket, ctx: ExecutionContext): Promise<Served> {
    const event = (cacheTier: TileServedEvent['cacheTier'], bytes: number): Served['event'] => ({ kind: 'tilejson', archive: tilejsonKey, cacheTier, bytes })
    const queryKey = url.searchParams.get('key')
    const cache = queryKey ? undefined : defaultCache()
    const cacheKey = cacheKeyFor(url)
    const cached = await cache?.match(cacheKey)
    if (cached) {
      const { hit, bytes } = options.onServed ? storedBytes(cached) : { hit: cached, bytes: 0 }
      return { response: finish(request, fromCache(request, hit)), event: event('edge', bytes) }
    }

    const object = await bucket.get(tilejsonKey)
    if (!object || !hasBody(object))
      return { response: text(404, `No ${tilejsonKey} in the bucket`, NO_STORE), event: event('origin', 0) }
    let document: TileJSONDocument
    try {
      document = JSON.parse(await (object as R2ObjectBody).text()) as TileJSONDocument
    }
    catch {
      return { response: text(502, `${tilejsonKey} is not valid JSON`, NO_STORE), event: event('origin', 0) }
    }

    // `pmtiles://https://<host>/planet/20261006.pmtiles` becomes
    // `https://<this host>/planet/20261006/{z}/{x}/{y}.pbf`: the build stays in
    // the path, so every tile URL is immutable. A raster archive's URLs end in
    // its own extension (`.png` for a Terrarium elevation archive). Everything
    // else is kept, a raster-dem `encoding` included.
    const tiles = Array.isArray(document.tiles) ? document.tiles : []
    const archiveKey = archiveKeyFromTileUrl(tiles[0])
    if (archiveKey) {
      const suffix = queryKey ? `?key=${encodeURIComponent(queryKey)}` : ''
      const extension = await archiveExtension(bucket, archiveKey, url.origin, ctx)
      document.tiles = [`${url.origin}${keyPath(archiveKey.slice(0, -'.pmtiles'.length))}/{z}/{x}/{y}.${extension}${suffix}`]
    }

    // This host's name and credit. The TileJSON is cached per host (its key
    // is this request's origin), so one host never serves another's.
    const published = document.attribution
    const replace = options.replaceAttribution ?? false
    const host = options.hosts?.[url.hostname]
    if (host) {
      const { attribution, ...fields } = host
      document = keepAttribution({ ...document, ...definedFields(fields), ...(attribution ? { attribution } : {}) }, published, replace)
    }
    if (options.tileJson)
      document = keepAttribution(options.tileJson(document, request), published, replace)

    const body = JSON.stringify(document)
    const encoded = TEXT_ENCODER.encode(body)
    const bytes = encoded.byteLength
    const response = respond(200, encoded as Uint8Array<ArrayBuffer>, {
      'Content-Type': 'application/json',
      'Cache-Control': queryKey ? NO_STORE : tilejsonCacheControl,
      // Not the stored object's ETag: this is a different document (its tile
      // URLs and host metadata are rewritten), so include a hash of the rendered body.
      'ETag': `W/"tilejson-${object.etag}-${fnv1aHex(body)}"`,
    })
    if (cache)
      ctx.waitUntil(cache.put(cacheKey, forCache(response, metered(bytes), encoded)).catch(() => {}))
    return { response: finish(request, response), event: event('origin', bytes) }
  }

  /** An object response with its `onServed` event: an archive or file straight from the bucket. */
  function withObjectEvent(response: Response, url: URL): Served {
    let key = url.pathname.slice(1)
    try {
      key = decodeURIComponent(key)
    }
    catch {}
    return { response, event: { kind: 'archive', archive: key, cacheTier: 'origin', bytes: Number(response.headers.get('Content-Length') ?? 0) } }
  }

  /** Any other key: the R2 object itself, as the bucket's public endpoint would serve it. */
  async function serveObject(request: Request, url: URL, bucket: R2Bucket): Promise<Served> {
    return withObjectEvent(await objectResponse(request, url, bucket), url)
  }

  async function objectResponse(request: Request, url: URL, bucket: R2Bucket): Promise<Response> {
    let key: string
    try {
      key = decodeURIComponent(url.pathname.slice(1))
    }
    catch {
      return text(400, 'Malformed key', NO_STORE)
    }
    if (!key)
      return text(404, 'Not found', NO_STORE)
    if (!isSafeKey(key))
      return text(400, 'Malformed key', NO_STORE)
    if (tileStore && key.startsWith(tileStorePrefix))
      return text(404, 'Not found', NO_STORE)

    if (request.method === 'HEAD') {
      const object = await bucket.head(key)
      if (!object)
        return text(404, 'Not found', NO_STORE)
      const headers = objectHeaders(object)
      headers.set('Content-Length', String(object.size))
      return finish(request, respond(200, null, headers))
    }

    const range = parseRange(request.headers.get('Range'))
    const ifMatch = request.headers.get('If-Match')
    const ifNoneMatch = request.headers.get('If-None-Match')
    // Push single-ETag preconditions down to R2 so a 304 / 412 transfers zero
    // object bytes from storage into the Worker isolate.
    const singleEtag = (raw: string | null): string | undefined => {
      if (!raw || raw.includes(',') || raw.trim() === '*')
        return undefined
      const cleaned = raw.trim().replace(/^W\//i, '').replace(/^"(.*)"$/, '$1')
      return cleaned || undefined
    }
    const onlyIf = (() => {
      const em = singleEtag(ifMatch)
      const enm = singleEtag(ifNoneMatch)
      if (!em && !enm)
        return undefined
      return {
        ...(em ? { etagMatches: em } : {}),
        ...(enm ? { etagDoesNotMatch: enm } : {}),
      }
    })()

    let object: R2Object | R2ObjectBody | null
    try {
      object = await bucket.get(key, range || onlyIf ? { ...(range ? { range } : {}), ...(onlyIf ? { onlyIf } : {}) } : undefined)
    }
    catch (error) {
      // R2 rejects a range that starts past the end of the object.
      const head = range ? await bucket.head(key) : null
      if (head && !rangeSpan(range!, head.size))
        return text(416, 'Range not satisfiable', NO_STORE, { 'Content-Range': `bytes */${head.size}` })
      throw error
    }
    if (!object)
      return text(404, 'Not found', NO_STORE)

    const headers = objectHeaders(object)
    const etag = headers.get('ETag')!
    if (ifMatch && !matchesEtag(ifMatch, etag)) {
      if (hasBody(object))
        await object.body.cancel()
      return text(412, 'Precondition failed', NO_STORE)
    }
    if (matchesEtag(ifNoneMatch, etag)) {
      if (hasBody(object))
        await object.body.cancel()
      return respond(304, null, headers)
    }
    if (!hasBody(object))
      return text(404, 'Not found', NO_STORE)

    // A stored `Content-Encoding` means the stored bytes are already encoded:
    // pass them through rather than letting the runtime encode them again.
    const manual = headers.has('Content-Encoding')
    if (range) {
      const span = rangeSpan(object.range ?? range, object.size)
      if (!span) {
        await object.body.cancel()
        return text(416, 'Range not satisfiable', NO_STORE, { 'Content-Range': `bytes */${object.size}` })
      }
      headers.set('Content-Range', `bytes ${span[0]}-${span[1]}/${object.size}`)
      headers.set('Content-Length', String(span[1] - span[0] + 1))
      return respond(206, object.body, headers, manual)
    }
    headers.set('Content-Length', String(object.size))
    return respond(200, object.body, headers, manual)
  }

  const { authorize, onServed } = options
  const extraHeaders = options.allowHeaders ?? []
  const extraHeadersLower = extraHeaders.map(h => h.toLowerCase())
  const defaultPreflightAllowed = ['Range, If-Match, If-None-Match', ...extraHeaders].join(', ')

  /** Tell `onServed`, through `waitUntil`; its failures stay its own. */
  function report(served: Served, request: Request, url: URL, env: TileWorkerEnv, ctx: ExecutionContext, context: unknown): void {
    if (!onServed || !served.event)
      return
    const sentBody = request.method !== 'HEAD' && served.response.status !== 304
    const event: TileServedEvent = { ...served.event, status: served.response.status, bytes: sentBody ? served.event.bytes : 0, host: url.hostname, request, context }
    ctx.waitUntil((async () => onServed(event, env, ctx))().catch(() => {}))
  }

  return {
    async fetch(request, env, ctx) {
      if (request.method === 'OPTIONS') {
        // Constrain preflight Allow-Headers to our baseline + configured extraHeaders.
        const defaults = ['Range', 'If-Match', 'If-None-Match']
        const allowedSet = new Set([...defaults, ...extraHeaders].map(h => h.toLowerCase()))
        const asked = request.headers.get('Access-Control-Request-Headers')
        let allowed: string
        if (asked) {
          const requested = asked.split(',').map(h => h.trim()).filter(h => h && allowedSet.has(h.toLowerCase()))
          const lowerRequested = new Set(requested.map(h => h.toLowerCase()))
          const extra = extraHeaders.filter((_, i) => !lowerRequested.has(extraHeadersLower[i]!))
          allowed = [...requested, ...extra].join(', ') || defaultPreflightAllowed
        }
        else {
          allowed = defaultPreflightAllowed
        }
        return respond(204, null, {
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': allowed,
          'Access-Control-Max-Age': '86400',
        })
      }
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return text(405, 'Method not allowed', NO_STORE, { Allow: 'GET, HEAD, OPTIONS' })

      try {
        // Before any cache: a cached tile is gated as a fresh one is.
        let context: unknown
        if (authorize) {
          const verdict = await authorize(request, env, ctx)
          if (verdict instanceof Response)
            return withCors(verdict)
          context = verdict && typeof verdict === 'object' && 'context' in verdict ? verdict.context : undefined
        }
        const url = new URL(request.url)
        const bucket = bucketOf(env)
        const isTileJson = url.pathname === tilejsonPath
        const tile = isTileJson ? null : TILE_PATH.exec(url.pathname)
        const served = isTileJson
          ? await serveTileJSON(request, url, bucket, ctx)
          : tile
            ? await serveTile(request, url, bucket, ctx, tile)
            : await serveObject(request, url, bucket)
        report(served, request, url, env, ctx, context)
        return served.response
      }
      catch (error) {
        // eslint-disable-next-line no-console
        console.error('[ts-maps/worker]', error)
        return text(500, 'Tile archive unavailable', NO_STORE)
      }
    },
  }
}
