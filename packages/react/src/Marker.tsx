import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import { Marker as TsMarker } from 'ts-maps'
import { useMap } from './useMap'

export interface MarkerProps {
  position: [number, number]
  options?: Record<string, unknown>
  onClick?: (e: any) => void
  onDragEnd?: (e: any) => void
  children?: ReactNode
}

/**
 * Adds a `Marker` to the surrounding `<Map>`. Updates its position when the
 * `position` prop changes and removes itself on unmount.
 */
export function Marker({ position, options, onClick, onDragEnd }: MarkerProps): null {
  const map = useMap()
  const markerRef = useRef<InstanceType<typeof TsMarker> | null>(null)
  const lastPosRef = useRef<[number, number] | null>(null)
  const onClickRef = useRef(onClick)
  const onDragEndRef = useRef(onDragEnd)
  onClickRef.current = onClick
  onDragEndRef.current = onDragEnd

  useEffect(() => {
    const marker = new TsMarker(position, options)
    ;(map as unknown as { addLayer: (l: any) => void }).addLayer(marker)
    markerRef.current = marker
    lastPosRef.current = [position[0], position[1]]
    const handleClick = (e: any) => onClickRef.current?.(e)
    const handleDragEnd = (e: any) => onDragEndRef.current?.(e)
    ;(marker as any).on('click', handleClick)
    ;(marker as any).on('dragend', handleDragEnd)
    return () => {
      ;(marker as any).off('click', handleClick)
      ;(marker as any).off('dragend', handleDragEnd)
      ;(map as unknown as { removeLayer: (l: any) => void }).removeLayer(marker)
      markerRef.current = null
      lastPosRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map])

  // Position updates are applied without rebuilding the marker.
  useEffect(() => {
    const marker = markerRef.current
    if (!marker)
      return
    const prev = lastPosRef.current
    if (prev && prev[0] === position[0] && prev[1] === position[1])
      return
    lastPosRef.current = [position[0], position[1]]
    ;(marker as unknown as { setLatLng: (p: [number, number]) => void }).setLatLng(position)
  }, [position[0], position[1]])

  return null
}
