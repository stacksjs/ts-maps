import type { LatLng } from '../../geo/LatLng'
import type { Point } from '../../geometry/Point'
import * as DomEvent from '../../dom/DomEvent'
import * as PointerEvents from '../../dom/DomEvent.PointerEvents'
import { Handler } from '../../core/Handler'
import { Map } from '../Map'

Map.mergeOptions({ doubleClickZoom: true, doubleTapDragZoom: true })

/** Maximum interval (ms) between first tap release and second press for double-tap-drag. */
const DOUBLE_TAP_WINDOW_MS = 320
/** Maximum distance (px) between first and second tap to count as one double-tap. */
const DOUBLE_TAP_SLOP = 32
/** Vertical finger drag (px) required before double-tap-drag starts zooming. */
const TAP_DRAG_THRESHOLD = 8
/** Vertical pixels per zoom level during one-handed double-tap-drag zoom. */
const TAP_DRAG_PX_PER_ZOOM = 140

export class DoubleClickZoomHandler extends Handler {
  _lastTapTime = 0
  _lastTapX = 0
  _lastTapY = 0
  _tapPointerId: number | null = null
  _tapDownX = 0
  _tapDownY = 0
  _tapDownTime = 0
  _tapDragPending = false
  _tapDragging = false
  _suppressNextDblClickUntil = 0
  _draggingWasEnabled = false
  declare _dragAnchor?: Point
  declare _dragAnchorLatLng?: LatLng
  declare _dragStartZoom?: number
  declare _dragStartY?: number

  addHooks(): void {
    this._map.on('dblclick', this._onDoubleClick, this)
    DomEvent.on(this._map._container, 'pointerdown', this._onTouchPointerDown, this)
  }

  removeHooks(): void {
    this._map.off('dblclick', this._onDoubleClick, this)
    DomEvent.off(this._map._container, 'pointerdown', this._onTouchPointerDown, this)
    this._endTapDrag(false)
  }

  _gestureDoc(): Document | undefined {
    return this._map._container?.ownerDocument ?? (typeof document !== 'undefined' ? document : undefined)
  }

  _onDoubleClick(e: any): void {
    if (Date.now() < this._suppressNextDblClickUntil)
      return

    const map = this._map
    // Count from where an in-flight zoom is heading so rapid double-clicks compound cleanly.
    const oldZoom = map._zoomAnimTarget ?? map.getZoom()
    const delta = map.options.zoomDelta
    const zoom = map._limitZoom(e.originalEvent.shiftKey ? oldZoom - delta : oldZoom + delta)
    if (Math.abs(zoom - oldZoom) < 1e-6)
      return
    if (map.options.doubleClickZoom === 'center')
      map.setZoom(zoom)
    else
      map.setZoomAround(e.containerPoint, zoom)
  }

  _onTouchPointerDown(e: PointerEvent): void {
    const map = this._map
    if (e.pointerType !== 'touch' || map.options.doubleTapDragZoom === false)
      return

    if (PointerEvents.getPointers().length > 1) {
      this._endTapDrag(false)
      this._lastTapTime = 0
      return
    }

    const now = Date.now()
    const nearLastTap = this._lastTapTime > 0
      && now - this._lastTapTime <= DOUBLE_TAP_WINDOW_MS
      && Math.hypot(e.clientX - this._lastTapX, e.clientY - this._lastTapY) <= DOUBLE_TAP_SLOP

    if (nearLastTap) {
      this._tapPointerId = e.pointerId
      this._tapDragPending = true
      this._tapDragging = false
      this._dragStartY = e.clientY
      this._dragAnchor = map.pointerEventToContainerPoint(e)
      this._dragAnchorLatLng = map.containerPointToLatLng(this._dragAnchor)
      this._dragStartZoom = map.getZoom()
      this._lastTapTime = 0

      DomEvent.on(map._container, 'pointermove', this._onTouchPointerMove, this)
      const doc = this._gestureDoc()
      if (doc)
        DomEvent.on(doc as any, 'pointerup pointercancel', this._onTouchPointerEnd, this)
      return
    }

    // Track potential first tap.
    this._tapPointerId = e.pointerId
    this._tapDownX = e.clientX
    this._tapDownY = e.clientY
    this._tapDownTime = now
    const doc = this._gestureDoc()
    if (doc)
      DomEvent.on(doc as any, 'pointerup pointercancel', this._onFirstTapUp, this)
  }

  _onFirstTapUp(e: PointerEvent): void {
    if (e.pointerId !== this._tapPointerId)
      return
    const doc = this._gestureDoc()
    if (doc)
      DomEvent.off(doc as any, 'pointerup pointercancel', this._onFirstTapUp, this)

    if (e.type === 'pointercancel') {
      this._lastTapTime = 0
      return
    }

    const now = Date.now()
    if (
      now - this._tapDownTime <= 260
      && Math.hypot(e.clientX - this._tapDownX, e.clientY - this._tapDownY) <= 20
    ) {
      this._lastTapTime = now
      this._lastTapX = e.clientX
      this._lastTapY = e.clientY
    }
    else {
      this._lastTapTime = 0
    }
  }

  _onTouchPointerMove(e: PointerEvent): void {
    if (!this._tapDragPending || e.pointerId !== this._tapPointerId)
      return

    if (PointerEvents.getPointers().length > 1) {
      this._endTapDrag(true)
      return
    }

    const map = this._map
    const dy = e.clientY - (this._dragStartY ?? e.clientY)

    if (!this._tapDragging) {
      if (Math.abs(dy) < TAP_DRAG_THRESHOLD)
        return
      this._tapDragging = true
      this._draggingWasEnabled = !!map.dragging?.enabled?.()
      if (this._draggingWasEnabled)
        map.dragging.disable()
      map._stop()
      map._moveStart(true, false)
    }

    if (e.cancelable)
      e.preventDefault()

    const zoom = map._limitZoom((this._dragStartZoom ?? map.getZoom()) + dy / TAP_DRAG_PX_PER_ZOOM)
    if (Math.abs(zoom - map.getZoom()) < 1e-6)
      return
    if (map.options.doubleClickZoom === 'center' || !this._dragAnchor || !this._dragAnchorLatLng) {
      map._move(map.getCenter(), zoom, { pinch: true, round: false })
    }
    else {
      const center = map.unproject(
        map.project(this._dragAnchorLatLng, zoom).subtract(map._groundOffset(this._dragAnchor)),
        zoom,
      )
      map._move(center, zoom, { pinch: true, round: false })
    }
  }

  _onTouchPointerEnd(e: PointerEvent): void {
    if (e.pointerId !== this._tapPointerId)
      return
    this._endTapDrag(true)
  }

  _endTapDrag(fireMoveEnd: boolean): void {
    const map = this._map
    DomEvent.off(map._container, 'pointermove', this._onTouchPointerMove, this)
    const doc = this._gestureDoc()
    if (doc) {
      DomEvent.off(doc as any, 'pointerup pointercancel', this._onTouchPointerEnd, this)
      DomEvent.off(doc as any, 'pointerup pointercancel', this._onFirstTapUp, this)
    }

    const wasDragging = this._tapDragging
    this._tapDragPending = false
    this._tapDragging = false
    this._tapPointerId = null

    if (this._draggingWasEnabled) {
      this._draggingWasEnabled = false
      map.dragging?.enable?.()
    }

    if (wasDragging) {
      // Prevent the synthetic dblclick from also firing after a double-tap-drag.
      this._suppressNextDblClickUntil = Date.now() + 300
      if (fireMoveEnd)
        map._moveEnd(true)
    }
  }
}

Map.addInitHook('addHandler', 'doubleClickZoom', DoubleClickZoomHandler)
