import { useEffect, useRef } from 'react'
import { useMapOptional } from './useMap'

// eslint-disable-next-line no-unused-vars
export type MapEventHandler = (e: any) => void

/**
 * Subscribe to a `Map` event for the lifetime of the calling component.
 * Uses a ref for `handler` so inline callbacks do not unsubscribe and
 * resubscribe on every parent render.
 */
export function useMapEvent(event: string, handler: MapEventHandler): void {
  const map = useMapOptional()
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  useEffect(() => {
    if (!map)
      return
    const listener: MapEventHandler = e => handlerRef.current(e)
    map.on(event, listener)
    return () => {
      map.off(event, listener)
    }
  }, [map, event])
}
