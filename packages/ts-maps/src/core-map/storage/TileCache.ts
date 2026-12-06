/**
 * Async key-value store for tile bytes, with TTL + LRU pruning. The default
 * backend is in-memory; callers may inject their own (e.g. an IndexedDB-backed
 * one in browsers) via the `backend` option.
 */

export interface Tile {
  key: string
  data: Uint8Array
  mime: string
  bytes: number
  addedAt: number
}

export interface TileCacheBackend {
  get: (key: string) => Promise<Tile | undefined>
  put: (tile: Tile) => Promise<void>
  delete: (key: string) => Promise<void>
  clear: () => Promise<void>
  all: () => Promise<Tile[]>
  close?: () => void | Promise<void>
}

export interface TileCacheOptions {
  /** Entry expiration in ms. `0` disables TTL pruning. Default: 0. */
  ttlMs?: number
  /** Soft cap on number of cached entries. Default: Infinity. */
  maxEntries?: number
  /** Soft cap on total bytes. Default: Infinity. */
  maxBytes?: number
  /** Custom backend. Defaults to an in-memory `Map`. */
  backend?: TileCacheBackend
}

export interface TileCacheSize {
  entries: number
  bytes: number
}

interface MemoryBackend extends TileCacheBackend {
  stats: () => TileCacheSize
  evictTo: (maxEntries: number, maxBytes: number) => void
}

function createMemoryBackend(): MemoryBackend {
  let store = new Map<string, Tile>()
  let totalBytes = 0
  return {
    get: async (key) => {
      const hit = store.get(key)
      if (hit) {
        // Refresh LRU recency in O(1).
        store.delete(key)
        store.set(key, hit)
      }
      return hit
    },
    put: async (tile) => {
      const prev = store.get(tile.key)
      if (prev) {
        totalBytes -= prev.bytes
        store.delete(tile.key)
      }
      store.set(tile.key, tile)
      totalBytes += tile.bytes
    },
    delete: async (key) => {
      const prev = store.get(key)
      if (prev) {
        totalBytes -= prev.bytes
        store.delete(key)
      }
    },
    clear: async () => {
      store.clear()
      totalBytes = 0
    },
    all: async () => [...store.values()],
    close: () => {
      store = new Map()
      totalBytes = 0
    },
    stats: () => ({ entries: store.size, bytes: totalBytes }),
    evictTo: (maxEntries, maxBytes) => {
      while (store.size > 0 && (store.size > maxEntries || totalBytes > maxBytes)) {
        const oldestKey = store.keys().next().value!
        const oldest = store.get(oldestKey)!
        store.delete(oldestKey)
        totalBytes -= oldest.bytes
      }
    },
  }
}

export class TileCache {
  private readonly _ttlMs: number
  private readonly _maxEntries: number
  private readonly _maxBytes: number
  private readonly _customBackend?: TileCacheBackend
  private _backend: TileCacheBackend
  private _memBackend?: MemoryBackend

  constructor(options: TileCacheOptions = {}) {
    this._ttlMs = options.ttlMs ?? 0
    this._maxEntries = options.maxEntries ?? Number.POSITIVE_INFINITY
    this._maxBytes = options.maxBytes ?? Number.POSITIVE_INFINITY
    this._customBackend = options.backend
    if (options.backend) {
      this._backend = options.backend
    }
    else {
      this._memBackend = createMemoryBackend()
      this._backend = this._memBackend
    }
  }

  async get(key: string): Promise<Tile | undefined> {
    const tile = await this._backend.get(key)
    if (!tile)
      return undefined
    if (this._isExpired(tile)) {
      await this._backend.delete(key)
      return undefined
    }
    return tile
  }

  async put(key: string, data: Uint8Array, mime: string): Promise<void> {
    const tile: Tile = {
      key,
      data,
      mime,
      bytes: data.byteLength,
      addedAt: Date.now(),
    }
    await this._backend.put(tile)
    // Auto-enforce bounds on the in-memory backend in O(evicted) so memory
    // never grows unboundedly even if callers don't explicitly call prune().
    if (this._memBackend && (Number.isFinite(this._maxEntries) || Number.isFinite(this._maxBytes)))
      this._memBackend.evictTo(this._maxEntries, this._maxBytes)
  }

  async delete(key: string): Promise<void> {
    await this._backend.delete(key)
  }

  async clear(): Promise<void> {
    await this._backend.clear()
  }

  async size(): Promise<TileCacheSize> {
    if (this._memBackend)
      return this._memBackend.stats()
    const all = await this._backend.all()
    let bytes = 0
    for (const t of all) bytes += t.bytes
    return { entries: all.length, bytes }
  }

  /**
   * Drop expired entries, then enforce `maxEntries` / `maxBytes` by removing
   * least-recently-used tiles first.
   */
  async prune(): Promise<void> {
    if (this._memBackend && this._ttlMs <= 0) {
      this._memBackend.evictTo(this._maxEntries, this._maxBytes)
      return
    }
    const all = await this._backend.all()
    const live: Tile[] = []
    for (const t of all) {
      if (this._isExpired(t))
        await this._backend.delete(t.key)
      else
        live.push(t)
    }

    live.sort((a, b) => a.addedAt - b.addedAt)

    let totalBytes = 0
    for (const t of live) totalBytes += t.bytes

    let entries = live.length
    let idx = 0
    while (idx < live.length && (entries > this._maxEntries || totalBytes > this._maxBytes)) {
      const oldest = live[idx++]!
      await this._backend.delete(oldest.key)
      totalBytes -= oldest.bytes
      entries -= 1
    }
  }

  /**
   * Tear down the backend. Subsequent operations lazily rebuild a fresh
   * default backend, unless the cache was constructed with a custom one
   * (in which case we leave reconstruction up to the caller).
   */
  async close(): Promise<void> {
    if (this._backend.close)
      await this._backend.close()
    this._memBackend = createMemoryBackend()
    this._backend = this._memBackend
  }

  private _isExpired(tile: Tile): boolean {
    if (this._ttlMs <= 0)
      return false
    return Date.now() - tile.addedAt > this._ttlMs
  }
}
