import type { PropType } from 'vue'
import { control } from 'ts-maps'
import { defineComponent, onBeforeUnmount, watch } from 'vue'
import { useMap } from './useMap'

/**
 * Declarative wrappers for the map's controls.
 *
 * ```vue
 * <MapInstance :center="[34.02, -118.47]" :zoom="14">
 *   <TsNavigationControl position="topright" show-compass />
 *   <TsGeocoderControl placeholder="Search for a place" />
 * </MapInstance>
 * ```
 *
 * `LayersControl` is deliberately absent: it takes dictionaries of live layer
 * instances, which is imperative by nature. Use `useMap()` and
 * `control.layers(...)` for that one.
 */

export type ControlPosition = 'topleft' | 'topright' | 'bottomleft' | 'bottomright'

type ControlFactory = (options?: any) => { addTo: (map: any) => unknown, remove: () => unknown }

/**
 * Build a component from a control factory.
 *
 * `options` is watched deeply so a reactive options object updates the control,
 * which is rebuilt rather than mutated — controls read most of their options
 * once, when they build their DOM. So is a new `locale`, the language of the
 * zoom, navigation, locate and fullscreen controls' titles.
 */
function shallowEqual(a: Record<string, unknown> | undefined, b: Record<string, unknown> | undefined): boolean {
  if (a === b)
    return true
  if (!a || !b)
    return false
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length)
    return false
  for (let i = 0; i < keysA.length; i++) {
    const k = keysA[i]!
    if (!Object.prototype.hasOwnProperty.call(b, k) || !Object.is(a[k], b[k]))
      return false
  }
  return true
}

function createControlComponent(factory: ControlFactory, name: string) {
  return defineComponent({
    name,
    props: {
      position: { type: String as PropType<ControlPosition>, default: undefined },
      options: { type: Object as PropType<Record<string, unknown>>, default: undefined },
      /** The language of its titles. Default the map's `locale`, else the browser's. */
      locale: { type: String, default: undefined },
    },
    setup(props) {
      const mapRef = useMap()
      let instance: ReturnType<ControlFactory> | null = null
      let lastOptions: Record<string, unknown> | undefined

      const detach = (): void => {
        instance?.remove()
        instance = null
      }

      const attach = (map: unknown): void => {
        if (!map)
          return
        detach()
        lastOptions = props.options ? { ...props.options } : undefined
        instance = factory({
          ...(props.position ? { position: props.position } : {}),
          ...(props.locale ? { locale: props.locale } : {}),
          ...props.options,
        })
        instance.addTo(map)
      }

      // Track top-level option entries without a deep graph walk (which would
      // traverse nested provider instances and rebuild controls on fresh
      // inline object literals with identical values).
      const stops = [
        watch(mapRef, map => attach(map), { immediate: true }),
        watch(() => props.position, () => attach(mapRef.value)),
        watch(() => props.locale, () => attach(mapRef.value)),
        watch(
          () => props.options ? Object.entries(props.options) : undefined,
          () => {
            if (shallowEqual(lastOptions, props.options))
              return
            attach(mapRef.value)
          },
        ),
      ]

      onBeforeUnmount(() => {
        for (const stop of stops) stop()
        detach()
      })

      return () => null
    },
  })
}

export const ZoomControl: ReturnType<typeof createControlComponent> = createControlComponent(control.zoom as ControlFactory, 'TsZoomControl')
export const NavigationControl: ReturnType<typeof createControlComponent> = createControlComponent(control.navigation as ControlFactory, 'TsNavigationControl')
export const GeocoderControl: ReturnType<typeof createControlComponent> = createControlComponent(control.geocoder as ControlFactory, 'TsGeocoderControl')
export const FullscreenControl: ReturnType<typeof createControlComponent> = createControlComponent(control.fullscreen as ControlFactory, 'TsFullscreenControl')
export const LocateControl: ReturnType<typeof createControlComponent> = createControlComponent(control.locate as ControlFactory, 'TsLocateControl')
export const ScaleControl: ReturnType<typeof createControlComponent> = createControlComponent(control.scale as ControlFactory, 'TsScaleControl')
export const AttributionControl: ReturnType<typeof createControlComponent> = createControlComponent(control.attribution as ControlFactory, 'TsAttributionControl')
