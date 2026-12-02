/**
 * Phase 19 demo — the MapsHQ basemap.
 *
 * `styles.mapshq({ key })` points the built-in light or dark style at the
 * MapsHQ tile host. The key travels as the `X-MapsHQ-Key` header on requests
 * to that host only, through the map's request hook, so it is in no URL and
 * no cache key. The attribution comes from the host's TileJSON.
 *
 * `?key=mapshq_pk_…` sets the key, `?theme=dark` the theme, and
 * `?baseUrl=https://…` another host (a staging one).
 */

import { control, Map, styles } from '../../packages/ts-maps/src/core-map'

const params = new URLSearchParams(location.search)
const prefersDark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches
const theme = (params.get('theme') as 'light' | 'dark' | null) ?? (prefersDark ? 'dark' : 'light')

const map = new Map('map', {
  center: [40.7128, -74.006],
  zoom: 12,
  theme,
  style: styles.mapshq({
    key: params.get('key') ?? undefined,
    baseUrl: params.get('baseUrl') ?? undefined,
    theme,
  }),
})

control.scale({ transient: true }).addTo(map)

// Until the host answers (no key, or offline), say so rather than show a blank map.
map.on('error', () => {
  const note = document.getElementById('status')
  if (note)
    note.textContent = 'The MapsHQ tile host did not answer. Add ?key=mapshq_pk_… to the address, or ?baseUrl= for another host.'
})

const scope = globalThis as unknown as { demo: unknown }
scope.demo = { map, styles }
