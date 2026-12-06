// PMTiles v3 reader — in-house, zero-dep.
// Independent TypeScript implementation of
// https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md. The API is
// shaped like the reference `pmtiles` package (getHeader / getMetadata /
// getZxy-style lookups) so it reads familiarly, but no code was copied.
//
// Looking up a tile is at most a few range reads, most of them cached:
//
//   1. open      read bytes [0, 16 KiB): header + root directory   (once)
//   2. descend   root entry → leaf directory → …                  (cached)
//   3. fetch     the tile's own byte range                        (every time)
//
// Steps 1 and 2 are memoised as *promises*, not values, so a burst of
// concurrent tile requests — a map opening fires dozens at once — shares one
// in-flight read of each directory instead of racing to fetch it N times.
// Because those reads are shared, they never take a caller's AbortSignal: one
// cancelled request must not fail the directory read twenty others await.
// Only the final, per-tile read is abortable.
//
// Archives get rebuilt (a weekly OSM refresh) and replaced under the same name.
// Two mechanisms keep a long-lived reader honest about that: sources report an
// identity (ETag) with each read and throw `PMTilesChangedError` on a mismatch,
// which makes the reader drop its caches and retry; and with `revalidate` set,
// the header is re-read periodically, which catches the case no tile read
// would — a request for a tile the *old* directory says does not exist.

import type { Decompressor } from './compression'
import type { CompactDirectory, Entry } from './directory'
import type { CompressionCode, PMTilesHeader } from './header'
import type { RangeResponse, Source } from './sources'
import { defaultDecompress } from './compression'
import { decodeCompactDirectory, findTileInCompactDirectory } from './directory'
import { parseHeader, PMTILES_HEADER_LENGTH, PMTILES_ROOT_FETCH_LENGTH, PMTilesFormatError } from './header'
import { FetchSource, PMTilesChangedError } from './sources'
import { zxyToTileId } from './tileid'

export interface PMTilesOptions {
  /** Decompressor for non-gzip archives. Default handles none + gzip. */
  decompress?: Decompressor
  /** Leaf directories kept decoded in memory. Default 64 (a few MB at most). */
  directoryCacheSize?: number
  /**
   * Re-read the header at most this often (ms) to notice a replaced archive.
   * Default `false`: the archive is assumed immutable for the reader's life.
   */
  revalidate?: number | false
}

/** A tile exactly as stored in the archive. */
export interface PMTilesTile {
  /** The stored bytes — still compressed with `compression`. */
  data: Uint8Array
  compression: CompressionCode
  tileId: number
  /** Absolute byte offset of the tile in the archive; stable per content. */
  offset: number
}

/** Byte location of a tile inside the archive, resolved from directories alone. */
export interface PMTilesTileLocation {
  tileId: number
  /** Absolute byte offset of the tile in the archive. */
  offset: number
  /** Stored byte length of the tile in the archive. */
  length: number
  compression: CompressionCode
  /** Archive fingerprint (`getVersion()`) this location came from. */
  version: string
  /** Source ETag at the time the header was read, if any. */
  etag?: string
}

/** Everything learned from the first 16 KiB. */
interface Opened {
  header: PMTilesHeader
  root: CompactDirectory
  etag?: string
  /** Short hash of header + root directory + source etag. */
  version: string
}

const TEXT_ENCODER = new TextEncoder()
const TEXT_DECODER = new TextDecoder()

// The spec caps directory depth (root → leaf → leaf → leaf); anything deeper
// is a corrupt archive looping on itself.
const MAX_DEPTH = 4

async function shortHash(parts: Array<Uint8Array | string | undefined>): Promise<string> {
  const chunks = parts.map(p => p === undefined ? new Uint8Array(0) : typeof p === 'string' ? TEXT_ENCODER.encode(p) : p)
  const total = chunks.reduce((n, c) => n + c.length, 0)
  const joined = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) {
    joined.set(chunk, at)
    at += chunk.length
  }
  if (globalThis.crypto?.subtle) {
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', joined))
    return Array.from(digest.subarray(0, 8), b => b.toString(16).padStart(2, '0')).join('')
  }
  // FNV-1a fallback for runtimes without WebCrypto.
  let h = 0x811C9DC5
  for (let i = 0; i < joined.length; i++)
    h = Math.imul(h ^ joined[i]!, 0x01000193)
  return (h >>> 0).toString(16).padStart(8, '0')
}

export class PMTiles {
  readonly source: Source
  private readonly decompress: Decompressor
  private readonly cacheSize: number
  private readonly revalidate: number | false
  private opened?: Promise<Opened>
  private openedAt = 0
  private metadata?: Promise<Record<string, unknown>>
  // Keyed by archive version + absolute byte offset, so a leaf read on behalf
  // of an old build can never be served to a lookup against the new one. Map
  // iteration order doubles as LRU order.
  private readonly directories = new Map<string, Promise<CompactDirectory>>()

  constructor(source: Source | string, options: PMTilesOptions = {}) {
    this.source = typeof source === 'string' ? new FetchSource(source) : source
    this.decompress = options.decompress ?? defaultDecompress
    this.cacheSize = options.directoryCacheSize ?? 64
    this.revalidate = options.revalidate ?? false
  }

  /** Forget the header, metadata and every cached directory. */
  clearCache(): void {
    this.opened = undefined
    this.metadata = undefined
    this.directories.clear()
  }

  async getHeader(): Promise<PMTilesHeader> {
    return (await this.open()).header
  }

  /**
   * A short fingerprint of this archive build: changes whenever the archive is
   * rewritten, so it can version tile URLs that are cached forever.
   */
  async getVersion(): Promise<string> {
    return (await this.open()).version
  }

  /** The archive's JSON metadata (`name`, `attribution`, `vector_layers`, …). */
  async getMetadata(): Promise<Record<string, unknown>> {
    this.metadata ??= this.loadMetadata().catch(async (error) => {
      this.metadata = undefined
      if (!(error instanceof PMTilesChangedError))
        throw error
      // Replaced between the header read and this one: reload and read the
      // new build's metadata once.
      this.clearCache()
      return this.loadMetadata()
    })
    return this.metadata
  }

  /**
   * Resolve a tile's byte range from the directory tree without reading tile
   * bytes. Lets HTTP servers answer `304 Not Modified` and passthrough `HEAD`
   * with zero tile I/O.
   */
  async locateTile(z: number, x: number, y: number): Promise<PMTilesTileLocation | undefined> {
    const tileId = zxyToTileId(z, x, y)
    const opened = this.open()
    try {
      return await this.resolveLocation(await opened, tileId)
    }
    catch (error) {
      if (!(error instanceof PMTilesChangedError))
        throw error
      if (this.opened === opened)
        this.clearCache()
      return this.resolveLocation(await this.open(), tileId)
    }
  }

  /**
   * Fetch the stored bytes for a location returned by `locateTile()`.
   * Retries once against a freshly opened archive if the source changed.
   */
  async readLocatedTile(location: PMTilesTileLocation, signal?: AbortSignal): Promise<PMTilesTile | undefined> {
    const opened = this.opened
    try {
      const { data } = await this.read(location.offset, location.length, location.etag, signal)
      return { data, compression: location.compression, tileId: location.tileId, offset: location.offset }
    }
    catch (error) {
      if (!(error instanceof PMTilesChangedError))
        throw error
      if (this.opened === opened)
        this.clearCache()
      return this.readTile(await this.open(), location.tileId, signal)
    }
  }

  /**
   * The stored bytes for `z/x/y`, still compressed, or `undefined` when the
   * archive has no tile there. Use `getTileData` for decompressed bytes.
   */
  async getTile(z: number, x: number, y: number, signal?: AbortSignal): Promise<PMTilesTile | undefined> {
    const tileId = zxyToTileId(z, x, y)
    const opened = this.open()
    try {
      return await this.readTile(await opened, tileId, signal)
    }
    catch (error) {
      // The archive was swapped for a new build mid-read (an ETag moved, or
      // the host answered 412 / 416 for a range the old header promised).
      // Drop everything learned about the old one and try once more against
      // the new one.
      if (!(error instanceof PMTilesChangedError))
        throw error
      // A map fires thirty tile reads at once, so thirty of them see the
      // change together. Only the first throws the old build away; the rest
      // find a reload already under way and share it, so the header is
      // re-read once rather than thirty times.
      if (this.opened === opened)
        this.clearCache()
      return this.readTile(await this.open(), tileId, signal)
    }
  }

  /** Decompressed bytes for `z/x/y`, or `undefined`. */
  async getTileData(z: number, x: number, y: number, signal?: AbortSignal): Promise<Uint8Array | undefined> {
    const tile = await this.getTile(z, x, y, signal)
    if (!tile)
      return undefined
    return this.decompress(tile.data, tile.compression)
  }

  /** Undo `compression` with this reader's decompressor. */
  async decompressBytes(bytes: Uint8Array, compression: CompressionCode): Promise<Uint8Array> {
    return this.decompress(bytes, compression)
  }

  /**
   * Every tile entry in id order, walking leaf directories as it goes: the
   * whole index, without touching tile data. For tooling — inventories,
   * extracts, picking a dense tile to test with — not for request paths.
   * Offsets are absolute; an entry covers ids `[tileId, tileId + runLength)`.
   */
  async* entries(): AsyncGenerator<Entry> {
    const opened = await this.open()
    const { header } = opened
    const walk = async function* (this: PMTiles, dir: CompactDirectory, depth: number): AsyncGenerator<Entry> {
      if (depth >= MAX_DEPTH)
        throw new PMTilesFormatError(`PMTiles: directory nesting deeper than ${MAX_DEPTH} levels in ${this.source.getKey()}`)
      for (let i = 0; i < dir.count; i++) {
        const runLength = dir.runLengths[i]!
        const offset = dir.offsets[i]!
        const length = dir.lengths[i]!
        if (runLength > 0)
          yield { tileId: dir.tileIds[i]!, offset: header.tileDataOffset + offset, length, runLength }
        else
          yield* walk.call(this, await this.leaf(opened, header.leafDirectoryOffset + offset, length), depth + 1)
      }
    }
    yield* walk.call(this, opened.root, 0)
  }

  async close(): Promise<void> {
    this.clearCache()
    await this.source.close?.()
  }

  // ---------- internals ----------

  private open(): Promise<Opened> {
    const previous = this.opened
    if (previous && this.revalidate !== false && Date.now() - this.openedAt >= this.revalidate) {
      // Re-read the root; if the archive's version moved, everything cached
      // from the old build is wrong. A failed re-read keeps the old state.
      this.openedAt = Date.now()
      this.opened = this.readRoot().then(next => previous.then((prev) => {
        if (prev.version !== next.version) {
          this.directories.clear()
          this.metadata = undefined
        }
        return next
      }, () => next)).catch(() => previous)
    }
    if (!this.opened) {
      this.openedAt = Date.now()
      const opening = this.readRoot().catch((error) => {
        // Never memoise a failure: a flaky network on first open must not
        // poison the reader for the life of the process.
        if (this.opened === opening)
          this.opened = undefined
        throw error
      })
      this.opened = opening
    }
    return this.opened
  }

  private async readRoot(): Promise<Opened> {
    const first = await this.source.getBytes(0, PMTILES_ROOT_FETCH_LENGTH)
    const bytes = first.data
    const header = parseHeader(bytes)

    const rootEnd = header.rootDirectoryOffset + header.rootDirectoryLength
    let rootBytes: Uint8Array
    if (rootEnd <= bytes.length) {
      rootBytes = bytes.subarray(header.rootDirectoryOffset, rootEnd)
    }
    else {
      // Out of spec (root must sit in the first 16 KiB), but cheap to tolerate.
      rootBytes = (await this.read(header.rootDirectoryOffset, header.rootDirectoryLength, first.etag)).data
    }
    const root = decodeCompactDirectory(await this.decompress(rootBytes, header.internalCompression))
    const version = await shortHash([bytes.subarray(0, PMTILES_HEADER_LENGTH), rootBytes, first.etag])
    return { header, root, etag: first.etag, version }
  }

  private async read(offset: number, length: number, etag: string | undefined, signal?: AbortSignal): Promise<RangeResponse> {
    const result = await this.source.getBytes(offset, length, signal, etag)
    if (result.data.length < length)
      throw new PMTilesFormatError(`PMTiles: ${this.source.getKey()} is truncated (wanted ${length} bytes at ${offset}, got ${result.data.length})`)
    return result
  }

  private async loadMetadata(): Promise<Record<string, unknown>> {
    const { header, etag } = await this.open()
    if (header.metadataLength === 0)
      return {}
    const { data } = await this.read(header.metadataOffset, header.metadataLength, etag)
    const text = TEXT_DECODER.decode(await this.decompress(data, header.internalCompression))
    const parsed = JSON.parse(text) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      throw new PMTilesFormatError('PMTiles: metadata is not a JSON object')
    return parsed as Record<string, unknown>
  }

  private leaf(opened: Opened, offset: number, length: number): Promise<CompactDirectory> {
    const key = `${opened.version}:${offset}`
    const cached = this.directories.get(key)
    if (cached) {
      // Refresh LRU position.
      this.directories.delete(key)
      this.directories.set(key, cached)
      return cached
    }
    const loading = (async () => {
      const { data } = await this.read(offset, length, opened.etag)
      return decodeCompactDirectory(await this.decompress(data, opened.header.internalCompression))
    })()
    // Only forget it if it is still ours: a clear + refetch may have replaced it.
    loading.catch(() => {
      if (this.directories.get(key) === loading)
        this.directories.delete(key)
    })
    this.directories.set(key, loading)
    while (this.directories.size > this.cacheSize)
      this.directories.delete(this.directories.keys().next().value!)
    return loading
  }

  private async resolveLocation(opened: Opened, tileId: number): Promise<PMTilesTileLocation | undefined> {
    const { header } = opened
    let dir = opened.root

    for (let depth = 0; depth < MAX_DEPTH; depth++) {
      const entry = findTileInCompactDirectory(dir, tileId)
      if (!entry)
        return undefined
      if (entry.runLength > 0) {
        return {
          tileId,
          offset: header.tileDataOffset + entry.offset,
          length: entry.length,
          compression: header.tileCompression,
          version: opened.version,
          etag: opened.etag,
        }
      }
      dir = await this.leaf(opened, header.leafDirectoryOffset + entry.offset, entry.length)
    }
    throw new PMTilesFormatError(`PMTiles: directory nesting deeper than ${MAX_DEPTH} levels in ${this.source.getKey()}`)
  }

  private async readTile(opened: Opened, tileId: number, signal?: AbortSignal): Promise<PMTilesTile | undefined> {
    const location = await this.resolveLocation(opened, tileId)
    if (!location)
      return undefined
    const { data } = await this.read(location.offset, location.length, location.etag, signal)
    return { data, compression: location.compression, tileId, offset: location.offset }
  }
}
