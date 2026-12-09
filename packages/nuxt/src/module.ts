import { createRequire } from 'node:module'
import { addComponent, addImports, createResolver, defineNuxtModule } from '@nuxt/kit'

export interface ModuleOptions {
  /** Component-name prefix. Defaults to `'TsMaps'`. */
  prefix?: string
  /** Inject ts-maps.css automatically via Nuxt's CSS registry. */
  css?: boolean
}

// Minimal local shape for the Nuxt instance — we only touch `options.css`.
// Declaring it here avoids depending on `@nuxt/schema` purely for typing.
interface NuxtLike {
  options: { css?: string[] }
}

// `isolatedDeclarations` requires the default export's type to be spellable
// without inference, so we name the module first.
const tsMapsNuxtModule: ReturnType<typeof defineNuxtModule<ModuleOptions>> = defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'ts-maps-nuxt',
    configKey: 'tsMaps',
    compatibility: { nuxt: '>=3.12' },
  },
  defaults: {
    prefix: 'TsMaps',
    css: true,
  },
  setup(options: ModuleOptions, nuxt: NuxtLike) {
    const { resolve } = createResolver(import.meta.url)

    if (options.css) {
      let cssPath: string
      try {
        cssPath = createRequire(import.meta.url).resolve('ts-maps/styles.css')
      }
      catch {
        cssPath = resolve('../../ts-maps/src/core-map/ts-maps.css')
      }
      nuxt.options.css = nuxt.options.css ?? []
      if (!nuxt.options.css.includes(cssPath))
        nuxt.options.css.push(cssPath)
    }

    const prefix = options.prefix ?? 'TsMaps'
    const components: [string, string][] = [
      ['Map', 'Map'],
      ['TileLayer', 'TileLayer'],
      ['Marker', 'Marker'],
      ['Popup', 'Popup'],
      ['Source', 'Source'],
      ['Layer', 'Layer'],
      ['TerritoryLayer', 'TerritoryLayer'],
      ['RunTrailLayer', 'RunTrailLayer'],
      ['TurnByTurn', 'TurnByTurn'],
      ['OfflineMaps', 'OfflineMaps'],
      ['MapType', 'MapType'],
      ['IndoorMap', 'IndoorMap'],
      ['Landmark', 'Landmark'],
      ['Trees', 'Trees'],
      ['LookAround', 'LookAround'],
      ['Search', 'Search'],
      // Address autocomplete needs no map: it mounts on its own input, and
      // attaches in onMounted, so server rendering gives a plain input.
      ['AddressAutocomplete', 'AddressAutocomplete'],
      // Controls. `LayersControl` is not here: it takes dictionaries of live
      // layer instances, so it stays imperative via `useMap()`.
      ['ZoomControl', 'ZoomControl'],
      ['NavigationControl', 'NavigationControl'],
      ['GeocoderControl', 'GeocoderControl'],
      ['FullscreenControl', 'FullscreenControl'],
      ['LocateControl', 'LocateControl'],
      ['ScaleControl', 'ScaleControl'],
      ['AttributionControl', 'AttributionControl'],
    ]

    for (const [source, exportName] of components) {
      addComponent({
        name: `${prefix}${source}`,
        export: exportName,
        filePath: '@ts-maps/vue',
      })
    }

    // Auto-imported composables — `useMap()`, `useMapOptional()`, `useMapEvent()`.
    addImports([
      { name: 'useMap', from: '@ts-maps/vue' },
      { name: 'useMapOptional', from: '@ts-maps/vue' },
      { name: 'useMapEvent', from: '@ts-maps/vue' },
    ])
  },
})

export default tsMapsNuxtModule
