<script lang="ts">
  import { onDestroy, onMount, setContext } from 'svelte'
  import { Map as MapInstance, type HQIntegrations, type RequestHeaders, type RequestTransformFunction } from 'ts-maps'
  import { MAP_CONTEXT_KEY, type MapContextValue } from './context'
  import { syncEvents, unbindEvents } from './eventProps'
  import { type Applied, followBearing, followCamera, followPitch, followStyle } from './follow'

  /** Map center as `[lat, lng]`. Followed: a new value moves the map. */
  export let center: [number, number] | undefined = undefined
  export let zoom: number | undefined = undefined
  export let bearing: number | undefined = undefined
  export let pitch: number | undefined = undefined
  /** How far the map can tilt, in degrees. The core's default is 85. Read once, when the map is created. */
  export let maxPitch: number | undefined = undefined
  /** The least the map can tilt, in degrees. Default 0. Read once, when the map is created. */
  export let minPitch: number | undefined = undefined
  /** Turn and tilt the map by dragging with the right mouse button, or the left with Alt held. The core's default is true. Read once, when the map is created. */
  export let dragRotate: boolean | undefined = undefined
  /** Whether that drag also tilts the map. The core's default is true; false makes it only turn. Read once, when the map is created. */
  export let pitchWithRotate: boolean | undefined = undefined
  /**
   * The map's style: a style object, such as `styles.light({ url })`, or a
   * stylesheet URL. A new one is set with `setStyle`.
   */
  export let style: object | string | undefined = undefined
  /**
   * The language the built-in controls speak, unless one has its own
   * `locale`. Default the browser's. A change reaches each control the next
   * time it draws its words; give the control its own `locale` to relabel it
   * at once.
   */
  export let locale: string | undefined = undefined
  /**
   * Change the map's requests for tiles, glyphs, sprites, TileJSON and the
   * style: return `{ url, headers?, credentials? }`, or nothing to leave one
   * alone. A new function is used from the next request on.
   */
  export let transformRequest: RequestTransformFunction | undefined = undefined
  /** HQ configuration, read once when the map mounts. */
  export let integrations: HQIntegrations | false | undefined = undefined
  /** Headers to add by URL prefix, as plain data: `{ 'https://tiles.example.com/': { 'X-Key': key } }`. */
  export let requestHeaders: RequestHeaders | undefined = undefined
  /** CSS for the container div, after its default `width:100%;height:100%`. */
  export let containerStyle: string | undefined = undefined
  /** A class for the container div, next to `ts-map`. */
  let className: string | undefined = undefined
  export { className as class }
  /** Called with the `Map` once it is built. The map's `load` event is `onLoadEvent`. */
  export let onLoad: ((map: MapInstance) => void) | undefined = undefined

  // Map events, with the same names as the React and Solid bindings. See
  // eventProps.ts for the event each one stands for.
  /* eslint-disable no-unused-vars */
  export let onClick: ((e: any) => void) | undefined = undefined
  export let onDblClick: ((e: any) => void) | undefined = undefined
  export let onMouseDown: ((e: any) => void) | undefined = undefined
  export let onMouseUp: ((e: any) => void) | undefined = undefined
  export let onMouseOver: ((e: any) => void) | undefined = undefined
  export let onMouseOut: ((e: any) => void) | undefined = undefined
  export let onMouseMove: ((e: any) => void) | undefined = undefined
  export let onContextMenu: ((e: any) => void) | undefined = undefined
  export let onFocus: ((e: any) => void) | undefined = undefined
  export let onBlur: ((e: any) => void) | undefined = undefined
  export let onPreclick: ((e: any) => void) | undefined = undefined
  export let onLoadEvent: ((e: any) => void) | undefined = undefined
  export let onUnload: ((e: any) => void) | undefined = undefined
  export let onViewReset: ((e: any) => void) | undefined = undefined
  export let onMove: ((e: any) => void) | undefined = undefined
  export let onMoveStart: ((e: any) => void) | undefined = undefined
  export let onMoveEnd: ((e: any) => void) | undefined = undefined
  export let onDrag: ((e: any) => void) | undefined = undefined
  export let onDragStart: ((e: any) => void) | undefined = undefined
  export let onDragEnd: ((e: any) => void) | undefined = undefined
  export let onZoom: ((e: any) => void) | undefined = undefined
  export let onZoomStart: ((e: any) => void) | undefined = undefined
  export let onZoomEnd: ((e: any) => void) | undefined = undefined
  export let onZoomLevelsChange: ((e: any) => void) | undefined = undefined
  export let onResize: ((e: any) => void) | undefined = undefined
  export let onAutoPanStart: ((e: any) => void) | undefined = undefined
  export let onLayerAdd: ((e: any) => void) | undefined = undefined
  export let onLayerRemove: ((e: any) => void) | undefined = undefined
  export let onBaseLayerChange: ((e: any) => void) | undefined = undefined
  export let onOverlayAdd: ((e: any) => void) | undefined = undefined
  export let onOverlayRemove: ((e: any) => void) | undefined = undefined
  export let onLocationFound: ((e: any) => void) | undefined = undefined
  export let onLocationError: ((e: any) => void) | undefined = undefined
  export let onPopupOpen: ((e: any) => void) | undefined = undefined
  export let onPopupClose: ((e: any) => void) | undefined = undefined
  export let onTooltipOpen: ((e: any) => void) | undefined = undefined
  export let onTooltipClose: ((e: any) => void) | undefined = undefined
  export let onStyleLoad: ((e: any) => void) | undefined = undefined
  export let onStyleDataLoading: ((e: any) => void) | undefined = undefined
  /* eslint-enable no-unused-vars */

  let container: HTMLDivElement | null = null
  let map: MapInstance | null = null

  setContext<MapContextValue>(MAP_CONTEXT_KEY, { getMap: () => map })

  // What the map was last given; see follow.ts.
  const applied: Applied = {}
  const bound: Record<string, (e: any) => void> = {}
  const loadState = { loadTold: false }

  onMount(() => {
    if (!container) return
    const options: Record<string, unknown> = {}
    if (center !== undefined) options.center = center
    if (zoom !== undefined) options.zoom = zoom
    if (bearing !== undefined) options.bearing = bearing
    if (pitch !== undefined) options.pitch = pitch
    if (maxPitch !== undefined) options.maxPitch = maxPitch
    if (minPitch !== undefined) options.minPitch = minPitch
    if (dragRotate !== undefined) options.dragRotate = dragRotate
    if (pitchWithRotate !== undefined) options.pitchWithRotate = pitchWithRotate
    if (style !== undefined) options.style = style
    if (locale !== undefined) options.locale = locale
    if (transformRequest !== undefined) options.transformRequest = transformRequest
    if (requestHeaders !== undefined) options.requestHeaders = requestHeaders
    Object.assign(applied, { center, zoom, bearing, pitch, style })
    if (integrations !== undefined) options.integrations = integrations
    const instance = new MapInstance(container, options)
    // Bound before anything else can run: a style given to the constructor
    // fires `style.load` a microtask later.
    syncEvents(instance, handlers, () => handlers, bound, loadState)
    map = instance
    onLoad?.(instance)
  })

  $: handlers = {
    onClick,
    onDblClick,
    onMouseDown,
    onMouseUp,
    onMouseOver,
    onMouseOut,
    onMouseMove,
    onContextMenu,
    onFocus,
    onBlur,
    onPreclick,
    onLoadEvent,
    onUnload,
    onViewReset,
    onMove,
    onMoveStart,
    onMoveEnd,
    onDrag,
    onDragStart,
    onDragEnd,
    onZoom,
    onZoomStart,
    onZoomEnd,
    onZoomLevelsChange,
    onResize,
    onAutoPanStart,
    onLayerAdd,
    onLayerRemove,
    onBaseLayerChange,
    onOverlayAdd,
    onOverlayRemove,
    onLocationFound,
    onLocationError,
    onPopupOpen,
    onPopupClose,
    onTooltipOpen,
    onTooltipClose,
    onStyleLoad,
    onStyleDataLoading,
  } as Record<string, ((e: any) => void) | undefined>

  $: if (map) syncEvents(map, handlers, () => handlers, bound, loadState)
  $: if (map) followCamera(map, center, zoom, applied)
  $: if (map) followBearing(map, bearing, applied)
  $: if (map) followPitch(map, pitch, applied)
  $: if (map) followStyle(map, style, applied)
  $: if (map) map.options.locale = locale
  $: if (map) map.setTransformRequest(transformRequest)
  $: if (map) map.setRequestHeaders(requestHeaders)

  onDestroy(() => {
    if (map) unbindEvents(map, bound)
    try {
      ;(map as unknown as { remove?: () => void } | null)?.remove?.()
    }
    catch {
      // ignore — host is being torn down
    }
    map = null
  })
</script>

<div
  bind:this={container}
  class={className ? `ts-map ${className}` : 'ts-map'}
  style="width:100%;height:100%;{containerStyle ?? ''}"
>
  {#if map}
    <slot />
  {/if}
</div>
