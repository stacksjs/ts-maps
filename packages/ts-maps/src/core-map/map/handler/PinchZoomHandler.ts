import type { LatLng } from '../../geo/LatLng'
import type { Point } from '../../geometry/Point'
import * as DomEvent from '../../dom/DomEvent'
import * as PointerEvents from '../../dom/DomEvent.PointerEvents'
import { Handler } from '../../core/Handler'
import { Map, prefersReducedMotion } from '../Map'

Map.mergeOptions({
  pinchZoom: true,
  bounceAtZoomLimits: true,
  pinchInertia: true,
  twoFingerTapZoom: true,
})

/** Maximum rubber-band overshoot in zoom levels when pinching past min/max zoom. */
const MAX_ZOOM_OVERSHOOT = 0.55
/** Window (ms) over which pinch velocity is sampled for release momentum. */
const VELOCITY_WINDOW_MS = 100
/** Minimum zoom velocity (levels/sec) required to coast on release. */
const MIN_INERTIA_VELOCITY = 0.65
/** Maximum extra zoom levels a brisk pinch flick can coast after release. */
const MAX_INERTIA_DELTA = 1.25
/** Maximum duration (ms) for a quick two-finger tap to zoom out. */
const TWO_FINGER_TAP_MAX_MS = 260

export class PinchZoomHandler extends Handler {
  _zooming = false
  _moved = false
  _isTouch = false
  declare _centerPoint?: Point
  declare _startLatLng?: LatLng
  declare _pinchStartLatLng?: LatLng
  declare _lastMidpoint?: Point
  declare _startDist?: number
  declare _startZoom?: number
  declare _pinchStartTime?: number
  declare _zoom?: number
  declare _center?: LatLng
  declare _animRequest?: number
  _samples: Array<{ zoom: number, time: number }> = []

  private _boundApplyFrame = (): void => {
    this._animRequest = undefined
    if (this._center && this._zoom !== undefined) {
      if (this._zoom < this._map.getZoom())
        this._map._relaxPitchForGlobeZoom?.(this._zoom)
      this._map._move(this._center, this._zoom, { pinch: true, round: false })
    }
  }

  addHooks(): void {
    this._map._container.classList.add('tsmap-touch-zoom')
    DomEvent.on(this._map._container, 'pointerdown', this._onPointerStart, this)
  }

  removeHooks(): void {
    this._map._container.classList.remove('tsmap-touch-zoom')
    DomEvent.off(this._map._container, 'pointerdown', this._onPointerStart, this)
    this._detachGestureListeners()
    if (this._animRequest !== undefined) {
      cancelAnimationFrame(this._animRequest)
      this._animRequest = undefined
    }
    this._zooming = false
    this._moved = false
    this._samples.length = 0
  }

  _gestureDoc(): Document | undefined {
    return this._map._container?.ownerDocument ?? (typeof document !== 'undefined' ? document : undefined)
  }

  _detachGestureListeners(): void {
    DomEvent.off(this._map._container, 'pointermove', this._onPointerMove, this)
    const doc = this._gestureDoc()
    if (doc)
      DomEvent.off(doc as any, 'pointerup pointercancel', this._onPointerEnd, this)
  }

  _rubberBandZoom(rawZoom: number): number {
    const map = this._map
    const min = map.getMinZoom()
    const max = map.getMaxZoom()
    if (rawZoom < min) {
      const overflow = min - rawZoom
      return min - MAX_ZOOM_OVERSHOOT * Math.tanh(overflow / MAX_ZOOM_OVERSHOOT)
    }
    if (rawZoom > max) {
      const overflow = rawZoom - max
      return max + MAX_ZOOM_OVERSHOOT * Math.tanh(overflow / MAX_ZOOM_OVERSHOOT)
    }
    return rawZoom
  }

  _onPointerStart(e: PointerEvent): void {
    const map = this._map
    const pointers = PointerEvents.getPointers()
    if (pointers.length !== 2 || this._zooming)
      return

    const p1 = map.pointerEventToContainerPoint(pointers[0])
    const p2 = map.pointerEventToContainerPoint(pointers[1])
    const midpoint = p1.add(p2)._divideBy(2)

    // Interrupt any in-flight zoom/pan animation so the fingers take control immediately.
    map._stop()

    this._centerPoint = map.getSize()._divideBy(2)
    this._startLatLng = map.containerPointToLatLng(this._centerPoint)
    this._lastMidpoint = midpoint
    if (map.options.pinchZoom !== 'center')
      this._pinchStartLatLng = map.containerPointToLatLng(midpoint)

    this._startDist = p1.distanceTo(p2)
    const startZoom = map.getZoom() as number
    this._startZoom = startZoom
    this._pinchStartTime = Date.now()
    this._isTouch = e.pointerType === 'touch'
    this._samples = [{ zoom: startZoom, time: this._pinchStartTime }]

    this._moved = false
    this._zooming = true

    DomEvent.on(this._map._container, 'pointermove', this._onPointerMove, this)
    const doc = this._gestureDoc()
    if (doc)
      DomEvent.on(doc as any, 'pointerup pointercancel', this._onPointerEnd, this)

    e.preventDefault()
  }

  _onPointerMove(e: PointerEvent): void {
    const pointers = PointerEvents.getPointers()
    if (pointers.length !== 2 || !this._zooming)
      return

    if (!this._startDist || this._startDist < 1)
      return

    const map = this._map
    const p1 = map.pointerEventToContainerPoint(pointers[0])
    const p2 = map.pointerEventToContainerPoint(pointers[1])
    const scale = p1.distanceTo(p2) / this._startDist

    const rawZoom = map.getScaleZoom(scale, this._startZoom)
    const nextZoom: number = !map.options.bounceAtZoomLimits
      ? map._limitZoom(rawZoom)
      : this._rubberBandZoom(rawZoom)
    this._zoom = nextZoom

    if (map.options.pinchZoom === 'center') {
      this._center = this._startLatLng
      if (scale === 1)
        return
    }
    else {
      const midpoint = p1._add(p2)._divideBy(2)
      this._lastMidpoint = midpoint
      const delta = midpoint.subtract(this._centerPoint as Point)
      if (scale === 1 && delta.x === 0 && delta.y === 0)
        return
      // The pinched point stays between the fingers, measured on the ground
      // so it holds on a rotated or tilted map too.
      this._center = map.unproject(
        map.project(this._pinchStartLatLng as LatLng, this._zoom).subtract(map._groundOffset(midpoint)),
        this._zoom,
      )
    }

    const now = Date.now()
    this._samples.push({ zoom: nextZoom, time: now })
    while (this._samples.length > 2 && now - this._samples[0]!.time > VELOCITY_WINDOW_MS)
      this._samples.shift()

    if (!this._moved) {
      map._moveStart(true, false)
      this._moved = true
    }

    if (this._animRequest !== undefined)
      cancelAnimationFrame(this._animRequest)

    this._animRequest = requestAnimationFrame(this._boundApplyFrame)

    e.preventDefault()
  }

  _onPointerEnd(e?: PointerEvent): void {
    this._detachGestureListeners()
    if (this._animRequest !== undefined) {
      cancelAnimationFrame(this._animRequest)
      this._animRequest = undefined
    }

    const map = this._map
    const wasZooming = this._zooming
    const wasMoved = this._moved
    const isTouch = this._isTouch
    const startTime = this._pinchStartTime ?? 0
    const midpoint = this._lastMidpoint

    this._zooming = false
    this._moved = false

    if (!wasZooming)
      return

    // Quick two-finger touch tap zooms out smoothly around the midpoint.
    if (!wasMoved) {
      this._samples.length = 0
      if (
        isTouch
        && e?.type !== 'pointercancel'
        && map.options.twoFingerTapZoom !== false
        && Date.now() - startTime <= TWO_FINGER_TAP_MAX_MS
      ) {
        const targetZoom = map._limitZoom((map._zoomAnimTarget ?? map.getZoom()) - (map.options.zoomDelta ?? 1))
        if (Math.abs(targetZoom - map.getZoom()) > 1e-6) {
          if (map.options.pinchZoom === 'center' || !midpoint)
            map.setZoom(targetZoom)
          else
            map.setZoomAround(midpoint, targetZoom)
        }
      }
      return
    }

    const zoom = this._zoom as number
    const center = this._center as LatLng
    const limited = map._limitZoom(zoom)
    const samples = this._samples.slice()
    this._samples.length = 0

    // The last pointermove's frame was cancelled above; apply it, so the map
    // ends exactly where the fingers left it rather than one frame short.
    map._move(center, zoom, { pinch: true, round: false })

    const around = map.options.pinchZoom === 'center' ? undefined : midpoint

    // Pinched past a zoom limit: spring back smoothly around the pinch anchor.
    if (Math.abs(limited - zoom) >= 1e-6) {
      if (map.options.zoomAnimation && !prefersReducedMotion()) {
        map._moveEnd(true)
        const targetCenter = around
          ? map.unproject(map.project(map.containerPointToLatLng(around), limited).subtract(map._groundOffset(around)), limited)
          : map.getCenter()
        map._animateZoomAround(targetCenter, limited, { duration: 240, around })
      }
      else {
        map._resetView(center, limited)
      }
      return
    }

    // Gentle pinch zoom momentum when released briskly.
    if (
      e?.type !== 'pointercancel'
      && map.options.pinchInertia !== false
      && map.options.zoomAnimation !== false
      && !prefersReducedMotion()
      && samples.length >= 2
    ) {
      const now = Date.now()
      const last = samples[samples.length - 1]!
      const first = samples[0]!
      const dt = (last.time - first.time) / 1000
      if (dt >= 0.012 && now - last.time <= 80) {
        const velocity = (last.zoom - first.zoom) / dt
        if (Math.abs(velocity) >= MIN_INERTIA_VELOCITY) {
          const coast = Math.max(-MAX_INERTIA_DELTA, Math.min(MAX_INERTIA_DELTA, velocity * 0.14))
          const targetZoom = map._limitZoom(zoom + coast)
          if (Math.abs(targetZoom - zoom) > 0.02) {
            const targetCenter = around
              ? map.unproject(map.project(map.containerPointToLatLng(around), targetZoom).subtract(map._groundOffset(around)), targetZoom)
              : map.getCenter()
            const duration = Math.round(Math.min(340, Math.max(180, 160 + Math.abs(targetZoom - zoom) * 180)))
            map._moveEnd(true)
            map._animateZoomAround(targetCenter, targetZoom, { duration, around })
            return
          }
        }
      }
    }

    map._moveEnd(true)
  }
}

Map.addInitHook('addHandler', 'pinchZoom', PinchZoomHandler)

Map.addInitHook(function (this: any) {
  this.touchZoom = this.pinchZoom
  if (this.options.touchZoom !== undefined) {
    // eslint-disable-next-line no-console
    console.warn('Map: touchZoom option is deprecated and will be removed in future versions. Use pinchZoom instead.')
    this.options.pinchZoom = this.options.touchZoom
    delete this.options.touchZoom
  }
  if (this.options.pinchZoom)
    this.pinchZoom.enable()
  else
    this.pinchZoom.disable()
})
