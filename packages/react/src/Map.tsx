import type { CSSProperties, ReactElement, ReactNode } from 'react'
import type { MapEventProps } from './eventProps'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { HQIntegrations, RequestHeaders, RequestTransformFunction } from 'ts-maps'
import { Map as MapInstance } from 'ts-maps'
import { EVENT_PROPS } from './eventProps'
import { MapContext } from './MapContext'

export interface MapProps extends MapEventProps {
  /** Map center as `[lat, lng]`. Followed when its value changes. */
  center?: [number, number]
  zoom?: number
  bearing?: number
  pitch?: number
  /** How far the map can tilt, in degrees. The core's default is 85. Read once, when the map is created. */
  maxPitch?: number
  /** The least the map can tilt, in degrees. Default 0. Read once, when the map is created. */
  minPitch?: number
  /** Turn and tilt the map by dragging with the right mouse button, or the left with Alt held. The core's default is true. Read once, when the map is created. */
  dragRotate?: boolean
  /** Whether that drag also tilts the map. The core's default is true; false makes it only turn. Read once, when the map is created. */
  pitchWithRotate?: boolean
  /** Style specification (object) or stylesheet URL. Followed when it changes. */
  style?: unknown
  /**
   * The language the built-in controls speak, unless one has its own
   * `locale`. Default the browser's. A change reaches each control the next
   * time it draws its words; give the control its own `locale` to relabel it
   * at once.
   */
  locale?: string
  /**
   * Change the map's requests for tiles, glyphs, sprites, TileJSON and the
   * style: return `{ url, headers?, credentials? }`, or nothing to leave one
   * alone. A new function is used from the next request on.
   */
  transformRequest?: RequestTransformFunction
  /** HQ configuration, read once when the map mounts. */
  integrations?: HQIntegrations | false
  /** Headers to add by URL prefix, as plain data: `{ 'https://tiles.example.com/': { 'X-Key': key } }`. Followed by value. */
  requestHeaders?: RequestHeaders
  /** CSS styles applied to the container div. */
  containerStyle?: CSSProperties
  /** CSS class applied to the container div. */
  className?: string
  /** Called once the underlying map has mounted. */
  onLoad?: (map: MapInstance) => void
  children?: ReactNode
}

/** A style, by value: its URL, or its JSON. */
function styleKey(style: unknown): string {
  return typeof style === 'string' ? style : JSON.stringify(style)
}

/**
 * Root component that owns a map and exposes it to descendants
 * via context. The instance is created on client-side mount only — during SSR
 * we render an empty container div.
 */
export function Map(props: MapProps): ReactElement {
  const {
    center,
    zoom,
    bearing,
    pitch,
    maxPitch,
    minPitch,
    dragRotate,
    pitchWithRotate,
    style,
    locale,
    transformRequest,
    requestHeaders,
    integrations,
    containerStyle,
    className,
    onLoad,
    children,
    ...rest
  } = props

  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MapInstance | null>(null)
  const [map, setMap] = useState<MapInstance | null>(null)
  // The latest event props, read when an event fires: listeners are bound
  // once per handler prop, not again for every render's new functions.
  const handlersRef = useRef<Record<string, unknown>>(rest)
  handlersRef.current = rest
  // The style the map was last given, by value: a style written inline is a
  // new object every render, and setting it again would fire style.load each
  // time.
  const appliedStyle = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (!containerRef.current || mapRef.current)
      return

    const options: Record<string, unknown> = {}
    if (center !== undefined)
      options.center = center
    if (zoom !== undefined)
      options.zoom = zoom
    if (bearing !== undefined)
      options.bearing = bearing
    if (pitch !== undefined)
      options.pitch = pitch
    if (maxPitch !== undefined)
      options.maxPitch = maxPitch
    if (minPitch !== undefined)
      options.minPitch = minPitch
    if (dragRotate !== undefined)
      options.dragRotate = dragRotate
    if (pitchWithRotate !== undefined)
      options.pitchWithRotate = pitchWithRotate
    if (style !== undefined) {
      options.style = style
      appliedStyle.current = styleKey(style)
    }
    if (locale !== undefined)
      options.locale = locale
    if (transformRequest !== undefined)
      options.transformRequest = transformRequest
    if (requestHeaders !== undefined)
      options.requestHeaders = requestHeaders

    if (integrations !== undefined)
      options.integrations = integrations

    const instance = new MapInstance(containerRef.current, options)
    mapRef.current = instance
    setMap(instance)
    onLoad?.(instance)

    return () => {
      try {
        ;(instance as unknown as { remove?: () => void }).remove?.()
      }
      catch {
        // ignore cleanup errors; the host is being torn down
      }
      mapRef.current = null
      setMap(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Which event props are given: listeners change when one comes or goes,
  // and each calls whatever function the prop holds now.
  const bound = Object.keys(EVENT_PROPS).filter(prop => typeof (rest as Record<string, unknown>)[prop] === 'function').join(',')

  useEffect(() => {
    if (!map || !bound)
      return
    const bindings: { event: string, handler: (e: any) => void }[] = []
    for (const prop of bound.split(',')) {
      const event = EVENT_PROPS[prop]!
      const h = (e: any): void => {
        const handler = handlersRef.current[prop]
        if (typeof handler === 'function')
          handler(e)
      }
      map.on(event, h)
      bindings.push({ event, handler: h })
      // The map fires `load` from its constructor, before any listener
      // can exist: a map already loaded is told to this one now.
      if (event === 'load' && (map as any)._loaded)
        queueMicrotask(() => h({ type: 'load', target: map }))
    }
    return () => {
      for (const b of bindings)
        map.off(b.event, b.handler)
    }
  }, [map, bound])

  // Camera props are followed by value: a parent that re-renders with the
  // same `center` (a new array each time) mustn't undo a pan the user made.
  const appliedCamera = useRef<{ map: MapInstance | null, lat?: number, lng?: number, zoom?: number }>({ map: null })
  useEffect(() => {
    if (!map)
      return
    const prev = appliedCamera.current
    const lat = center?.[0]
    const lng = center?.[1]
    if (prev.map !== map) {
      // Initial mount already received `center` and `zoom` in `new Map(...)`.
      appliedCamera.current = { map, lat, lng, zoom }
      return
    }
    if (prev.lat === lat && prev.lng === lng && prev.zoom === zoom)
      return
    appliedCamera.current = { map, lat, lng, zoom }
    if (center !== undefined && zoom !== undefined)
      map.setView(center, zoom)
    else if (center !== undefined)
      map.setView(center, map.getZoom())
    else if (zoom !== undefined)
      map.setZoom(zoom)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, center?.[0], center?.[1], zoom])

  useEffect(() => {
    if (!map || style === undefined)
      return
    const key = styleKey(style)
    if (key === appliedStyle.current)
      return
    appliedStyle.current = key
    map.setStyle(style as Parameters<MapInstance['setStyle']>[0])
  }, [map, style])

  useEffect(() => {
    if (!map || bearing === undefined)
      return
    ;(map as unknown as { setBearing?: (b: number) => void }).setBearing?.(bearing)
  }, [map, bearing])

  useEffect(() => {
    if (!map || pitch === undefined)
      return
    ;(map as unknown as { setPitch?: (p: number) => void }).setPitch?.(pitch)
  }, [map, pitch])

  useEffect(() => {
    if (map)
      map.options.locale = locale
  }, [map, locale])

  useEffect(() => {
    if (map && map.options.transformRequest !== transformRequest)
      map.setTransformRequest(transformRequest)
  }, [map, transformRequest])

  const prevHeadersRef = useRef<RequestHeaders | undefined>(undefined)
  const prevHeadersKeyRef = useRef<string | undefined>(undefined)
  const headersKey = requestHeaders === prevHeadersRef.current
    ? prevHeadersKeyRef.current
    : (prevHeadersRef.current = requestHeaders, prevHeadersKeyRef.current = requestHeaders === undefined ? undefined : JSON.stringify(requestHeaders))
  useEffect(() => {
    if (map && JSON.stringify(map.options.requestHeaders) !== headersKey)
      map.setRequestHeaders(requestHeaders)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, headersKey])

  const contextValue = useMemo(() => ({ map }), [map])

  return (
    <MapContext.Provider value={contextValue}>
      <div ref={containerRef} className={className} style={containerStyle}>
        {map ? children : null}
      </div>
    </MapContext.Provider>
  )
}
