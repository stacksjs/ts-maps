import { beforeEach, describe, expect, mock, test } from 'bun:test'
import * as core from 'ts-maps'
import * as services from 'ts-maps/services'
import { bindingSnippets, CHECKED_DOC_PAGES, missingSnippetImports, snippetParseError, usedComponents } from '../../ts-maps/test/helpers/doc-snippets'

// A Nuxt module is not a component — it is a setup function that registers
// things with Nuxt. Running it for real would mean booting Nuxt, so `@nuxt/kit`
// is replaced with a recorder and the module's own setup is called directly.
// What that covers is everything the module actually contains: which
// components it registers, under what names, which composables it
// auto-imports, and whether the stylesheet is injected. Nuxt's own plumbing is
// Nuxt's to test.
//
// Before this, the package had a typecheck and nothing else — which would not
// have noticed a component dropped from the list, a prefix applied to some
// names and not others, or the CSS being pushed twice.

interface RegisteredComponent {
  name: string
  export: string
  filePath: string
}

const registered: RegisteredComponent[] = []
const imported: Array<{ name: string, from: string }> = []

mock.module('@nuxt/kit', () => ({
  // The real one wraps setup in compatibility checks and module bookkeeping
  // that need a live Nuxt. Handing the definition back lets the test call
  // setup with options it resolves itself.
  defineNuxtModule: (definition: any) => definition,
  addComponent: (component: RegisteredComponent) => {
    registered.push(component)
  },
  addImports: (imports: Array<{ name: string, from: string }>) => {
    imported.push(...imports)
  },
  createResolver: (base: string) => ({
    resolve: (path: string) => new URL(path, base).pathname,
  }),
}))

const { default: module } = await import('../src/module')

/**
 * The Vue binding's source, not its package entry.
 *
 * What these tests are guarding against is the two packages drifting apart as
 * they are edited separately, and the package entry points at a build — which
 * can be stale, or absent, and would then report a mismatch that is not real.
 * The specifier is held in a variable so the sources are not pulled into this
 * package's TypeScript program, which typechecks under different settings.
 */
const VUE_SOURCE = '../../vue/src/index'

function vueBinding(): Promise<Record<string, unknown>> {
  return import(VUE_SOURCE)
}

interface FakeNuxt {
  options: { css?: string[] }
}

function run(options: Record<string, unknown> = {}, nuxt: FakeNuxt = { options: {} }): FakeNuxt {
  const defaults = (module as any).defaults ?? {}
  ;(module as any).setup({ ...defaults, ...options }, nuxt)
  return nuxt
}

beforeEach(() => {
  registered.length = 0
  imported.length = 0
})

describe('module metadata', () => {
  test('declares the config key apps write against', () => {
    expect((module as any).meta.configKey).toBe('tsMaps')
    expect((module as any).meta.name).toBe('ts-maps-nuxt')
  })

  test('defaults are what an app gets with no configuration', () => {
    expect((module as any).defaults).toEqual({ prefix: 'TsMaps', css: true })
  })
})

describe('component registration', () => {
  test('registers the whole Vue surface, prefixed', () => {
    run()

    const names = registered.map(c => c.name)
    expect(names).toEqual([
      'TsMapsMap',
      'TsMapsTileLayer',
      'TsMapsMarker',
      'TsMapsPopup',
      'TsMapsSource',
      'TsMapsLayer',
      'TsMapsTerritoryLayer',
      'TsMapsRunTrailLayer',
      'TsMapsTurnByTurn',
      'TsMapsOfflineMaps',
      'TsMapsMapType',
      'TsMapsIndoorMap',
      'TsMapsLandmark',
      'TsMapsTrees',
      'TsMapsLookAround',
      'TsMapsSearch',
      'TsMapsAddressAutocomplete',
      'TsMapsZoomControl',
      'TsMapsNavigationControl',
      'TsMapsGeocoderControl',
      'TsMapsFullscreenControl',
      'TsMapsLocateControl',
      'TsMapsScaleControl',
      'TsMapsAttributionControl',
    ])
  })

  test('every component resolves to a real export of the Vue binding', async () => {
    run()
    const vue = await vueBinding()

    for (const component of registered) {
      expect(component.filePath).toBe('@ts-maps/vue')
      // A name that does not exist would fail at runtime in an app and pass
      // every check here — which is exactly the kind of drift a binding
      // accumulates when the packages are edited separately.
      expect(vue).toHaveProperty(component.export)
    }
  })

  test('a custom prefix applies to every component, not some', () => {
    run({ prefix: 'Geo' })
    expect(registered.every(c => c.name.startsWith('Geo'))).toBe(true)
    expect(registered.map(c => c.name)).toContain('GeoMap')
  })

  test('an empty prefix leaves the bare names', () => {
    run({ prefix: '' })
    expect(registered.map(c => c.name)).toContain('Map')
  })

  test('LayersControl is deliberately absent', () => {
    // It takes dictionaries of live layer instances, so it stays imperative
    // via `useMap()`. Registering it would offer a component that cannot
    // express its own props.
    run()
    expect(registered.map(c => c.name)).not.toContain('TsMapsLayersControl')
  })
})

describe('composables', () => {
  test('auto-imports the composables the binding exports', async () => {
    run()
    expect(imported).toEqual([
      { name: 'useMap', from: '@ts-maps/vue' },
      { name: 'useMapOptional', from: '@ts-maps/vue' },
      { name: 'useMapEvent', from: '@ts-maps/vue' },
    ])

    const vue = await vueBinding()
    for (const composable of imported)
      expect(typeof (vue as any)[composable.name]).toBe('function')
  })
})

describe('stylesheet', () => {
  test('is added to the app css by default', () => {
    const nuxt = run()
    expect(nuxt.options.css?.length).toBe(1)
    expect(nuxt.options.css?.[0]).toContain('ts-maps.css')
  })

  test('opting out leaves the css list alone', () => {
    const nuxt = run({ css: false })
    expect(nuxt.options.css).toBeUndefined()
  })

  test('an existing css list is appended to, not replaced', () => {
    const nuxt = run({}, { options: { css: ['~/assets/app.css'] } })
    expect(nuxt.options.css?.[0]).toBe('~/assets/app.css')
    expect(nuxt.options.css?.length).toBe(2)
  })

  test('running twice does not add the stylesheet twice', () => {
    // Nuxt may call a module's setup more than once across a dev restart, and
    // a duplicated stylesheet is a duplicated cascade.
    const nuxt: FakeNuxt = { options: {} }
    run({}, nuxt)
    run({}, nuxt)
    expect(nuxt.options.css?.length).toBe(1)
  })
})

describe('locale', () => {
  test('TsMapsMap and TsMapsSearch take a locale, and a map in German speaks German', async () => {
    run()
    const vue = await vueBinding()
    const component = (name: string): any => vue[registered.find(c => c.name === name)!.export]
    const { createApp, h, nextTick } = await import('vue')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp({
      render: () => h(component('TsMapsMap'), { center: [37.79, -122.4], zoom: 15, locale: 'de' }, () => [
        h(component('TsMapsSearch'), { provider: null, offline: null, recents: false, details: null }),
        h(component('TsMapsZoomControl'), { position: 'topright', locale: 'en' }),
      ]),
    })
    app.mount(host)
    await nextTick()

    expect(host.querySelector('.tsmap-search-input')?.getAttribute('placeholder')).toBe('Karten durchsuchen')
    expect(host.querySelector('.tsmap-top.tsmap-left .tsmap-control-zoom-in')?.getAttribute('title')).toBe('Vergrößern')
    // A control's own locale wins over the map's.
    expect(host.querySelector('.tsmap-top.tsmap-right .tsmap-control-zoom-in')?.getAttribute('title')).toBe('Zoom in')

    app.unmount()
    host.remove()
  })
})

describe('TsMapsAddressAutocomplete', () => {
  test('is the Vue binding\'s, forwards every prop and event, and renders a plain input on the server', async () => {
    const { expectEvents, expectForwarded, parityCallbacks, parityProps } = await import('../../ts-maps/test/helpers/autocomplete-parity')
    run()
    const vue = await vueBinding()
    const Component = vue[registered.find(c => c.name === 'TsMapsAddressAutocomplete')!.export]
    const { createApp, createSSRApp, h, nextTick } = await import('vue')
    const { renderToString } = await import('vue/server-renderer')
    const props = parityProps()
    const html = await renderToString(createSSRApp({ render: () => h(Component, props) }))
    expect(html).toStartWith('<input')

    const { calls, handlers } = parityCallbacks('on')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = createApp({ render: () => h(Component, { ...props, ...handlers }) })
    app.mount(host)
    await nextTick()
    const instance = expectForwarded(host.querySelector('input'), props)
    await expectEvents(instance, calls)
    app.unmount()
    host.remove()
  })
})

// The samples in docs/ marked for Nuxt must keep working: components are
// auto-imported, so each tag must be one the module registers.
describe('docs samples for Nuxt', () => {
  for (const snippet of bindingSnippets('nuxt', CHECKED_DOC_PAGES)) {
    test(`${snippet.file}:${snippet.line}`, () => {
      run()
      const names = new Set(registered.map(c => c.name))
      expect(snippetParseError(snippet)).toBeNull()
      expect(missingSnippetImports(snippet, { 'ts-maps': core, 'ts-maps/services': services }, specifier => import.meta.resolve(specifier))).toEqual([])
      expect(usedComponents(snippet).filter(tag => !names.has(tag))).toEqual([])
    })
  }
})
