// The MapsHQ basemap: the built-in light and dark styles pointed at the
// MapsHQ tile host, with its key and its attribution.

import type { RequestHeaders } from '../map/transformRequest'
import type { Style as StyleSpec } from '../style-spec/types'
import type { BasemapStyleOptions } from './basemap'
import { STYLE_REQUEST_HEADERS } from '../map/transformRequest'
import { dark, light } from './basemap'

/** The MapsHQ tile host. */
export const MAPSHQ_TILES_URL = 'https://tiles.mapshq.org'

export interface MapsHQStyleOptions extends Omit<BasemapStyleOptions, 'url'> {
  /**
   * A MapsHQ key. Sent as the `X-MapsHQ-Key` header on requests to the tile
   * host (see `keyTransport`), never to any other.
   */
  key?: string
  /** Default `'light'`. Pair `'dark'` with the map's `theme: 'dark'`. */
  theme?: 'light' | 'dark'
  /** Default `https://tiles.mapshq.org`: a staging host, or your own proxy. */
  baseUrl?: string
  /**
   * How the key travels. `'header'` (default) carries it in the style for the
   * map's request hook, so it is not in any URL or cache key. `'query'` adds
   * `?key=` to the TileJSON URL, for a renderer without the hook; only use it
   * with a publishable key restricted by origin.
   */
  keyTransport?: 'header' | 'query'
}

/** The headers that carry a MapsHQ key to its tile host, by URL prefix. */
export function mapshqRequestHeaders(key: string, baseUrl: string = MAPSHQ_TILES_URL): RequestHeaders {
  return { [`${baseUrl.replace(/\/$/, '')}/`]: { 'X-MapsHQ-Key': key } }
}

/**
 * The MapsHQ basemap, in light or dark:
 *
 * ```ts
 * new Map('map', { style: styles.mapshq({ key: 'mapshq_pk_…' }) })
 * ```
 *
 * The source is the host's TileJSON, `{baseUrl}/tiles.json`, in the
 * OpenMapTiles schema, so the style needs no layer remapping; its attribution
 * comes from the TileJSON and shows in the attribution control. Given `tiles`
 * (from `resolveTileJSON`, with a fallback host), those are used instead.
 */
export function mapshq(options: MapsHQStyleOptions = {}): StyleSpec {
  const { key, theme = 'light', baseUrl = MAPSHQ_TILES_URL, keyTransport = 'header', ...basemap } = options
  const base = baseUrl.replace(/\/$/, '')
  const viaQuery = !!key && keyTransport === 'query'
  const source: BasemapStyleOptions = basemap.tiles
    ? basemap
    : { ...basemap, url: `${base}/tiles.json${viaQuery ? `?key=${encodeURIComponent(key!)}` : ''}` }
  const make = theme === 'dark' ? dark : light
  const style = make({ ...source, name: basemap.name ?? `MapsHQ ${theme}` })
  if (key && !viaQuery)
    style.metadata = { ...style.metadata, [STYLE_REQUEST_HEADERS]: mapshqRequestHeaders(key, base) }
  return style
}
