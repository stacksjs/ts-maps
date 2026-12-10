import type { Point } from '../../geometry/Point'
import * as DomEvent from '../../dom/DomEvent'
import * as DomUtil from '../../dom/DomUtil'
import { Handler } from '../../core/Handler'
import { LatLngBounds } from '../../geo/LatLngBounds'
import { Bounds } from '../../geometry/Bounds'
import { Map } from '../Map'

Map.mergeOptions( { boxZoom: true })

/** Minimum drag distance (px) before drawing a box-zoom marquee. */
const BOX_DRAG_THRESHOLD = 4
/** Minimum box dimension (px) required to trigger fitBounds on release. */
const MIN_BOX_SIZE = 5

export class BoxZoomHandler extends Handler {
  declare _container: HTMLElement
  declare _pane: HTMLElement
  _resetStateTimeout: any = 0
  _moved = false
  declare _box?: HTMLElement
  declare _startPoint?: Point
  declare _point?: Point

  initialize(map: any): void {
    super.initialize(map)
    this._container = map._container
    this._pane = map._panes.overlayPane
    this._resetStateTimeout = 0
    map.on('unload', this._destroy, this)
  }

  addHooks(): void {
    DomEvent.on(this._container, 'pointerdown', this._onPointerDown, this)
  }

  removeHooks(): void {
    DomEvent.off(this._container, 'pointerdown', this._onPointerDown, this)
    this._finish()
  }

  moved(): boolean {
    return this._moved
  }

  _destroy(): void {
    this._pane?.remove();
    (this as any)._pane = undefined
  }

  _resetState(): void {
    this._resetStateTimeout = 0
    this._moved = false
  }

  _clearDeferredResetState(): void {
    if (this._resetStateTimeout !== 0) {
      clearTimeout(this._resetStateTimeout)
      this._resetStateTimeout = 0
    }
  }

  _gestureDoc(): Document | undefined {
    return this._container?.ownerDocument ?? (typeof document !== 'undefined' ? document : undefined)
  }

  _onPointerDown(e: PointerEvent): boolean | undefined {
    if (!e.shiftKey || e.button !== 0)
      return false

    this._clearDeferredResetState()
    this._resetState()

    DomUtil.disableTextSelection()
    DomUtil.disableImageDrag()

    this._startPoint = this._map.pointerEventToContainerPoint(e)

    DomEvent.on(this._container, {
      contextmenu: DomEvent.stop,
      pointermove: this._onPointerMove,
    }, this)
    const doc = this._gestureDoc()
    if (doc) {
      DomEvent.on(doc as any, {
        pointerup: this._onPointerUp,
        pointercancel: this._onPointerCancel,
        keydown: this._onKeyDown,
      }, this)
    }
  }

  _onPointerMove(e: PointerEvent): void {
    const point = this._map.pointerEventToContainerPoint(e)

    if (!this._moved) {
      if (!this._startPoint || point.distanceTo(this._startPoint) < BOX_DRAG_THRESHOLD)
        return
      this._moved = true
      this._box = DomUtil.create('div', 'tsmap-zoom-box', this._container)
      this._container.classList.add('tsmap-crosshair')
      this._map.fire('boxzoomstart')
    }

    this._point = point

    const bounds = new Bounds(this._point, this._startPoint as Point)
    const size = bounds.getSize()

    DomUtil.setPosition(this._box as HTMLElement, bounds.min)
    this._box!.style.width = `${size.x}px`
    this._box!.style.height = `${size.y}px`
  }

  _finish(): void {
    if (this._moved) {
      this._box?.remove()
      this._container.classList.remove('tsmap-crosshair')
    }
    DomUtil.enableTextSelection()
    DomUtil.enableImageDrag()

    DomEvent.off(this._container, {
      contextmenu: DomEvent.stop,
      pointermove: this._onPointerMove,
    }, this)
    const doc = this._gestureDoc()
    if (doc) {
      DomEvent.off(doc as any, {
        pointerup: this._onPointerUp,
        pointercancel: this._onPointerCancel,
        keydown: this._onKeyDown,
      }, this)
    }
  }

  _onPointerCancel(): void {
    const wasMoved = this._moved
    this._finish()
    this._clearDeferredResetState()
    this._resetState()
    if (wasMoved)
      this._map.fire('boxzoomcancel')
  }

  _onPointerUp(e: PointerEvent): void {
    if (e.button !== 0)
      return
    this._finish()
    if (!this._moved || !this._startPoint || !this._point)
      return

    this._clearDeferredResetState()
    this._resetStateTimeout = setTimeout(this._resetState.bind(this), 0)

    const pxBounds = new Bounds(this._point, this._startPoint)
    const size = pxBounds.getSize()
    if (size.x < MIN_BOX_SIZE && size.y < MIN_BOX_SIZE)
      return

    // Project all four marquee corners so rotated or tilted maps fit the full
    // screen rectangle rather than only two opposite corners.
    const bounds = new LatLngBounds(
      this._map.containerPointToLatLng(pxBounds.min),
      this._map.containerPointToLatLng(pxBounds.max),
    )
    if (this._map.getBearing?.() || this._map.getPitch?.()) {
      bounds.extend(this._map.containerPointToLatLng([pxBounds.max.x, pxBounds.min.y]))
      bounds.extend(this._map.containerPointToLatLng([pxBounds.min.x, pxBounds.max.y]))
    }

    this._map.fitBounds(bounds).fire('boxzoomend', { boxZoomBounds: bounds })
  }

  _onKeyDown(e: KeyboardEvent): void {
    if (e.code === 'Escape') {
      const wasMoved = this._moved
      this._finish()
      this._clearDeferredResetState()
      this._resetState()
      if (wasMoved)
        this._map.fire('boxzoomcancel')
    }
  }
}

Map.addInitHook('addHandler', 'boxZoom', BoxZoomHandler)
