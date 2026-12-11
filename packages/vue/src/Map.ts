import type { HQIntegrations, RequestHeaders, RequestTransformFunction } from 'ts-maps'
import type { PropType, Ref } from 'vue'
import { Map as MapInstance } from 'ts-maps'
import { defineComponent, getCurrentInstance, h, onBeforeUnmount, onMounted, provide, shallowRef, watch } from 'vue'
import { mapKey } from './provideKey'

type MapEventName
  = | 'click'
    | 'dblclick'
    | 'mousedown'
    | 'mouseup'
    | 'mouseover'
    | 'mouseout'
    | 'mousemove'
    | 'contextmenu'
    | 'focus'
    | 'blur'
    | 'preclick'
    | 'load'
    | 'unload'
    | 'viewreset'
    | 'move'
    | 'movestart'
    | 'moveend'
    | 'drag'
    | 'dragstart'
    | 'dragend'
    | 'zoom'
    | 'zoomstart'
    | 'zoomend'
    | 'zoomlevelschange'
    | 'resize'
    | 'autopanstart'
    | 'layeradd'
    | 'layerremove'
    | 'baselayerchange'
    | 'overlayadd'
    | 'overlayremove'
    | 'locationfound'
    | 'locationerror'
    | 'popupopen'
    | 'popupclose'
    | 'tooltipopen'
    | 'tooltipclose'
    | 'style-load'
    | 'styledataloading'

/** A style, by value: its URL, or its JSON. */
function styleKey(style: unknown): string {
  return typeof style === 'string' ? style : JSON.stringify(style)
}

/** True when the parent vnode attached a listener for `eventName` (e.g. `@click` / `onStyle-load`). */
function hasVnodeListener(vnodeProps: Record<string, unknown> | null | undefined, eventName: string): boolean {
  if (!vnodeProps)
    return false
  const cap = `on${eventName[0]!.toUpperCase()}${eventName.slice(1)}`
  if (cap in vnodeProps)
    return true
  const camel = cap.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
  return camel !== cap && camel in vnodeProps
}

const FORWARDED_EVENTS: readonly MapEventName[] = [
  'click',
  'dblclick',
  'mousedown',
  'mouseup',
  'mouseover',
  'mouseout',
  'mousemove',
  'contextmenu',
  'focus',
  'blur',
  'preclick',
  'load',
  'unload',
  'viewreset',
  'move',
  'movestart',
  'moveend',
  'drag',
  'dragstart',
  'dragend',
  'zoom',
  'zoomstart',
  'zoomend',
  'zoomlevelschange',
  'resize',
  'autopanstart',
  'layeradd',
  'layerremove',
  'baselayerchange',
  'overlayadd',
  'overlayremove',
  'locationfound',
  'locationerror',
  'popupopen',
  'popupclose',
  'tooltipopen',
  'tooltipclose',
  'styledataloading',
]

/**
 * Root component — creates a `Map` on mount, provides it via `mapKey`, and
 * re-emits core events as Vue events.
 */
export const Map = defineComponent({
  name: 'MapInstance',
  props: {
    center: { type: Array as unknown as PropType<[number, number]>, default: undefined },
    zoom: { type: Number, default: undefined },
    bearing: { type: Number, default: undefined },
    pitch: { type: Number, default: undefined },
    /** How far the map can tilt, in degrees. The core's default is 85. Read once, when the map is created. */
    maxPitch: { type: Number, default: undefined },
    /** The least the map can tilt, in degrees. Default 0. Read once, when the map is created. */
    minPitch: { type: Number, default: undefined },
    /** Turn and tilt the map by dragging with the right mouse button, or the left with Alt held. The core's default is true. Read once, when the map is created. */
    dragRotate: { type: Boolean, default: undefined },
    /** Whether that drag also tilts the map. The core's default is true; false makes it only turn. Read once, when the map is created. */
    pitchWithRotate: { type: Boolean, default: undefined },
    style: { type: [Object, String] as PropType<unknown>, default: undefined },
    /**
     * The language the built-in controls speak, unless one has its own
     * `locale`. Default the browser's. A change reaches each control the next
     * time it draws its words; give the control its own `locale` to relabel
     * it at once.
     */
    locale: { type: String, default: undefined },
    /**
     * Change the map's requests for tiles, glyphs, sprites, TileJSON and the
     * style: return `{ url, headers?, credentials? }`, or nothing to leave
     * one alone. A new function is used from the next request on.
     */
    transformRequest: { type: Function as PropType<RequestTransformFunction>, default: undefined },
    /** Headers to add by URL prefix, as plain data: `{ 'https://tiles.example.com/': { 'X-Key': key } }`. */
    requestHeaders: { type: Object as PropType<RequestHeaders>, default: undefined },
    /** HQ configuration, read once when the map mounts. */
    integrations: { type: [Object, Boolean] as PropType<HQIntegrations | false>, default: undefined },
    containerStyle: { type: Object as PropType<Record<string, string | number>>, default: undefined },
    containerClass: { type: [String, Array, Object] as PropType<unknown>, default: undefined },
  },
  emits: [...FORWARDED_EVENTS, 'style-load', 'load-map'] as unknown as string[],
  setup(props, { slots, emit, expose }) {
    const mapRef: Ref<MapInstance | null> = shallowRef(null)
    const containerRef = shallowRef<HTMLDivElement | null>(null)
    provide(mapKey, mapRef)

    const currentInstance = getCurrentInstance()
    const bindings: { event: string, handler: (e: any) => void }[] = []

    onMounted(() => {
      if (!containerRef.value)
        return
      const options: Record<string, unknown> = {}
      if (props.center !== undefined)
        options.center = props.center
      if (props.zoom !== undefined)
        options.zoom = props.zoom
      if (props.bearing !== undefined)
        options.bearing = props.bearing
      if (props.pitch !== undefined)
        options.pitch = props.pitch
      if (props.maxPitch !== undefined)
        options.maxPitch = props.maxPitch
      if (props.minPitch !== undefined)
        options.minPitch = props.minPitch
      if (props.dragRotate !== undefined)
        options.dragRotate = props.dragRotate
      if (props.pitchWithRotate !== undefined)
        options.pitchWithRotate = props.pitchWithRotate
      if (props.style !== undefined)
        options.style = props.style
      if (props.locale !== undefined)
        options.locale = props.locale
      if (props.transformRequest !== undefined)
        options.transformRequest = props.transformRequest
      if (props.requestHeaders !== undefined)
        options.requestHeaders = props.requestHeaders

      if (props.integrations !== undefined)
        options.integrations = props.integrations

      const instance = new MapInstance(containerRef.value, options)
      mapRef.value = instance
      emit('load-map', instance)

      // Subscribe only to map events the parent actually listens to, avoiding
      // 30+ idle closure subscriptions firing on every frame of pan/zoom.
      const vnodeProps = currentInstance?.vnode.props as Record<string, unknown> | null | undefined
      for (const name of FORWARDED_EVENTS) {
        if (vnodeProps && !hasVnodeListener(vnodeProps, name))
          continue
        const handler = (e: any): void => {
          emit(name, e)
        }
        instance.on(name, handler)
        bindings.push({ event: name, handler })
      }
      // The map fires `load` from its constructor, before the listener above
      // existed: a map already loaded says so now.
      if ((instance as any)._loaded && (!vnodeProps || hasVnodeListener(vnodeProps, 'load')))
        queueMicrotask(() => emit('load', { type: 'load', target: instance }))
      if (!vnodeProps || hasVnodeListener(vnodeProps, 'style-load')) {
        const styleLoadHandler = (e: any): void => {
          emit('style-load', e)
        }
        instance.on('style.load', styleLoadHandler)
        bindings.push({ event: 'style.load', handler: styleLoadHandler })
      }
    })

    // Camera and style are followed by value: a parent that renders the
    // same center (a new array each time) or an inline style object again
    // mustn't undo a pan or set the style a second time. Reference-guarding
    // `props.style` avoids re-stringifying a 50 KB style JSON when unchanged.
    let lastStyleRef: unknown
    let lastStyleKey: string | undefined
    watch(
      () => [props.center?.[0], props.center?.[1], props.zoom] as const,
      () => {
        const m = mapRef.value
        if (!m)
          return
        if (props.center && props.zoom !== undefined)
          m.setView(props.center, props.zoom)
        else if (props.center)
          m.setView(props.center, m.getZoom())
        else if (props.zoom !== undefined)
          m.setZoom(props.zoom)
      },
    )

    watch(
      () => {
        const s = props.style
        if (s === undefined) {
          lastStyleRef = undefined
          lastStyleKey = undefined
          return undefined
        }
        if (s === lastStyleRef)
          return lastStyleKey
        lastStyleRef = s
        lastStyleKey = styleKey(s)
        return lastStyleKey
      },
      (key, previous) => {
        const m = mapRef.value
        if (!m || key === undefined || key === previous)
          return
        m.setStyle(props.style as unknown as Parameters<MapInstance['setStyle']>[0])
      },
    )

    watch(
      () => props.bearing,
      (bearing) => {
        const m = mapRef.value as unknown as { setBearing?: (b: number) => void } | null
        if (!m || bearing === undefined)
          return
        m.setBearing?.(bearing)
      },
    )

    watch(
      () => props.pitch,
      (pitch) => {
        const m = mapRef.value as unknown as { setPitch?: (p: number) => void } | null
        if (!m || pitch === undefined)
          return
        m.setPitch?.(pitch)
      },
    )

    watch(
      () => props.locale,
      (locale) => {
        if (mapRef.value)
          mapRef.value.options.locale = locale
      },
    )

    watch(
      () => props.transformRequest,
      transform => mapRef.value?.setTransformRequest(transform),
    )

    watch(
      () => props.requestHeaders,
      headers => mapRef.value?.setRequestHeaders(headers),
      { deep: true },
    )

    onBeforeUnmount(() => {
      const m = mapRef.value
      if (!m)
        return
      for (const b of bindings)
        m.off(b.event, b.handler)
      bindings.length = 0
      try {
        (m as unknown as { remove?: () => void }).remove?.()
      }
      catch {
        // ignore — host is being torn down
      }
      mapRef.value = null
    })

    expose({ map: mapRef })

    return () =>
      h(
        'div',
        {
          ref: containerRef,
          class: props.containerClass as unknown,
          style: props.containerStyle,
        },
        mapRef.value ? slots.default?.() : [],
      )
  },
})

export default Map
