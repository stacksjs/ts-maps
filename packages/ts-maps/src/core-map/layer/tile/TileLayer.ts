import type { Point } from '../../geometry/Point'
import Browser from '../../core/Browser'
import * as Util from '../../core/Util'
import * as DomEvent from '../../dom/DomEvent'
import { activeOfflineMaps, offlineMapsNow } from '../../offline/OfflineMaps'
import type { RequestParameters } from '../../map/transformRequest'
import { needsFetch, requestInitFor, transformRequestFor } from '../../map/transformRequest'
import { cachedFetch, getDefaultCache, TileCache } from '../../storage'
import { GridLayer } from './GridLayer'

export class TileLayer extends GridLayer {
  declare _url: string
  declare _offlineCache?: TileCache
  declare _activeBlobUrls: Set<string>

  initialize(url: string, options?: any): void {
    super.initialize(options)
    this._url = url

    if (this.options!.attribution === null) {
      const urlHostname = new URL(url, location.href).hostname
      const osmHosts = ['tile.openstreetmap.org', 'tile.osm.org']
      if (osmHosts.some(host => urlHostname.endsWith(host)))
      this.options!.attribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }

    if (this.options!.detectRetina && Browser.retina && this.options!.maxZoom > 0) {
      this.options!.tileSize = Math.floor(this.options!.tileSize / 2)
      if (!this.options!.zoomReverse) {
        this.options!.zoomOffset++
        this.options!.maxZoom = Math.max(this.options!.minZoom, this.options!.maxZoom - 1)
      }
      else {
        this.options!.zoomOffset--
        this.options!.minZoom = Math.min(this.options!.maxZoom, this.options!.minZoom + 1)
      }
      this.options!.minZoom = Math.max(0, this.options!.minZoom)
    }
    else if (!this.options!.zoomReverse) {
      this.options!.maxZoom = Math.max(this.options!.minZoom, this.options!.maxZoom)
    }
    else {
      this.options!.minZoom = Math.min(this.options!.maxZoom, this.options!.minZoom)
    }

    if (typeof this.options!.subdomains === 'string')
    this.options!.subdomains = this.options!.subdomains.split('')

    const offline = this.options!.offlineCache
    if (offline instanceof TileCache)
      this._offlineCache = offline
    else if (offline === true)
      this._offlineCache = getDefaultCache()

    this._activeBlobUrls = new Set<string>()

    this.on('tileunload', this._onTileRemove)
  }

  setUrl(url: string, noRedraw?: boolean): this {
    if (this._url === url && noRedraw === undefined)
    noRedraw = true
    this._url = url
    if (!noRedraw)
    this.redraw()
    return this
  }

  createTile(coords: Point & { z: number }, done: (err: any, tile: HTMLElement) => void): HTMLElement {
    const tile = document.createElement('img')
    tile.decoding = 'async'

    DomEvent.on(tile, 'load', this._tileOnLoad.bind(this, done, tile))
    DomEvent.on(tile, 'error', this._tileOnError.bind(this, done, tile))

    if (this.options!.crossOrigin || this.options!.crossOrigin === '')
    tile.crossOrigin = this.options!.crossOrigin === true ? '' : this.options!.crossOrigin

    if (typeof this.options!.referrerPolicy === 'string')
    tile.referrerPolicy = this.options!.referrerPolicy

    tile.alt = ''

    const url = this.getTileUrl(coords)
    // Downloaded maps are read first; while it is still unknown whether there
    // are any, the tile waits the moment it takes to find out.
    if (offlineMapsNow())
      this._resolveOffline(tile, url, done)
    else
      this._resolveOnline(tile, url)

    return tile
  }

  _resolveOnline(tile: HTMLImageElement, url: string): void {
    // The map's `transformRequest` hook. An <img> cannot send headers, so a
    // hook that adds them means fetching the tile and showing it as a blob.
    const request = transformRequestFor(this._map?._transformRequest, url, 'Tile')
    if (this._offlineCache)
      this._resolveThroughCache(tile, url, request)
    else if (needsFetch(request))
      this._resolveWithRequest(tile, request!)
    else
      tile.src = request?.url ?? url
  }

  /** Fetch a tile with the hook's headers and credentials, and show its bytes. */
  _resolveWithRequest(tile: HTMLImageElement, request: RequestParameters): void {
    fetch(request.url, requestInitFor(request)).then(async (res) => {
      if (!res.ok)
        throw new Error(`HTTP ${res.status} fetching ${request.url}`)
      const data = new Uint8Array(await res.arrayBuffer())
      if (!this._showBytes(tile, data, res.headers.get('content-type') ?? 'image/png'))
        tile.src = request.url
    }).catch(() => {
      // Through the browser's own pathway, so the tile errors as any other.
      tile.src = request.url
    })
  }

  _resolveOffline(tile: HTMLImageElement, url: string, done: (err: any, tile: HTMLElement) => void): void {
    activeOfflineMaps()
      .then(async (maps) => {
        const hit = await maps?.lookup(url).catch(() => undefined)
        if (hit?.data.byteLength && this._showBytes(tile, hit.data, hit.mime))
          return
        if (maps?.enabled && maps.onlyOffline)
          this._tileOnError(done, tile, new Error(`Only using offline maps, and ${url} is not downloaded`))
        else
          this._resolveOnline(tile, url)
      })
      .catch(() => this._resolveOnline(tile, url))
  }

  declare _removedTiles?: WeakSet<HTMLElement>

  /** True while `tile` has not been aborted or removed from the layer. */
  _isLiveTile(tile: HTMLElement): boolean {
    if (!this._map)
      return false
    return !this._removedTiles?.has(tile)
  }

  _revokeBlobUrl(el: HTMLImageElement): void {
    const src = el.getAttribute('src') ?? ''
    if (src.startsWith('blob:') && this._activeBlobUrls.has(src)) {
      const URLCtor = (globalThis as any).URL
      if (URLCtor && typeof URLCtor.revokeObjectURL === 'function')
        URLCtor.revokeObjectURL(src)
      this._activeBlobUrls.delete(src)
    }
  }

  /** Point an image at bytes already in hand. False where this environment cannot. */
  _showBytes(tile: HTMLImageElement, data: Uint8Array, mime: string): boolean {
    if (!this._isLiveTile(tile))
      return true
    const URLCtor = (globalThis as any).URL
    if (!URLCtor || typeof URLCtor.createObjectURL !== 'function' || typeof (globalThis as any).Blob !== 'function')
      return false
    const blobUrl = URLCtor.createObjectURL(new (globalThis as any).Blob([data], { type: mime })) as string
    this._activeBlobUrls.add(blobUrl)
    tile.src = blobUrl
    return true
  }

  _resolveThroughCache(tile: HTMLImageElement, url: string, request?: RequestParameters): void {
    const cache = this._offlineCache ?? getDefaultCache()
    // Cached under `url`, the URL before the hook.
    cachedFetch(url, { cache, request: request && { url: request.url, init: requestInitFor(request) } }).then((res) => {
      // No Blob / URL.createObjectURL — fall back to plain URL; `res.data`
      // still populated the cache, which is the point of the trip.
      if (!this._showBytes(tile, res.data, res.mime))
        tile.src = url
    }).catch(() => {
      // Network + cache both failed: surface a load error via the browser's
      // own pathway by attempting the original URL, which will then hit the
      // `errorTileUrl` handler.
      tile.src = url
    })
  }

  getTileUrl(coords: Point & { z: number }): string {
    const data: any = Object.create(this.options!)
    Object.assign(data, {
      r: Browser.retina ? '@2x' : '',
      s: this._getSubdomain(coords),
      x: coords.x,
      y: coords.y,
      // The tile's own zoom: a tilted map loads coarser tiles in the distance.
      z: this._getZoomForUrl(coords.z),
    })
    if (this._map && !this._map.options.crs.infinite) {
      const invertedY = this._gridFor(coords.z).range!.max.y - coords.y
      if (this.options!.tms)
      data.y = invertedY
      data['-y'] = invertedY
    }
    return Util.template(this._url, data)
  }

  _tileOnLoad(done: (err: any, tile: HTMLElement) => void, tile: HTMLElement): void {
    done(null, tile)
  }

  _tileOnError(done: (err: any, tile: HTMLElement) => void, tile: HTMLImageElement, e: any): void {
    const errorUrl = this.options!.errorTileUrl
    if (errorUrl && tile.getAttribute('src') !== errorUrl)
    tile.src = errorUrl
    done(e, tile)
  }

  _onTileRemove(e: any): void {
    const tile = e.tile as HTMLImageElement
    tile.onload = null
    tile.onerror = null
    this._revokeBlobUrl(tile)
  }

  _getZoomForUrl(z?: number): number {
    let zoom = z ?? this._tileZoom as number
    const maxZoom = this.options!.maxZoom
    const zoomReverse = this.options!.zoomReverse
    const zoomOffset = this.options!.zoomOffset
    if (zoomReverse)
    zoom = maxZoom - zoom
    return zoom + zoomOffset
  }

  _getSubdomain(tilePoint: Point): string {
    const index = Math.abs(tilePoint.x + tilePoint.y) % this.options!.subdomains.length
    return this.options!.subdomains[index]
  }

  onRemove(map: any): void {
    super.onRemove(map)
    const URLCtor = (globalThis as any).URL
    if (URLCtor && typeof URLCtor.revokeObjectURL === 'function') {
      for (const url of this._activeBlobUrls)
        URLCtor.revokeObjectURL(url)
    }
    this._activeBlobUrls.clear()
    this._removedTiles = undefined
  }

  _abortLoading(): void {
    for (const i of Object.keys(this._tiles)) {
      const entry = this._tiles[i]
      if (entry.coords.z !== this._tileZoom && !entry.current) {
        const tile = entry.el as HTMLImageElement

        tile.onload = Util.falseFn as any
        tile.onerror = Util.falseFn as any

        if (!tile.complete) {
          ;(this._removedTiles ??= new WeakSet()).add(tile)
          this._revokeBlobUrl(tile)
          tile.setAttribute('src', '')
          const coords = entry.coords
          tile.remove()
          delete this._tiles[i]
          this.fire('tileabort', { tile, coords })
        }
      }
    }
  }

  _removeTile(key: string): void {
    const tile = this._tiles[key]
    if (!tile)
    return
    const el = tile.el as HTMLImageElement
    ;(this._removedTiles ??= new WeakSet()).add(el)
    this._revokeBlobUrl(el)
    el.setAttribute('src', '')
    super._removeTile(key)
  }

  _tileReady(coords: any, err?: any, tile?: HTMLElement): void {
    if (!this._map || (tile && tile.getAttribute('src') === ''))
    return
    super._tileReady(coords, err, tile)
  }

  _clampZoom(zoom: number): number {
    return Math.round(super._clampZoom(zoom))
  }
}

TileLayer.setDefaultOptions( {
  minZoom: 0,
  maxZoom: 18,
  subdomains: 'abc',
  errorTileUrl: '',
  zoomOffset: 0,
  tms: false,
  zoomReverse: false,
  detectRetina: false,
  crossOrigin: false,
  referrerPolicy: false,
})
