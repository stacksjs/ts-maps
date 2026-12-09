import * as DomEvent from '../../dom/DomEvent'
import * as PointerEvents from '../../dom/DomEvent.PointerEvents'
import { Handler } from '../../core/Handler'
import { Map, prefersReducedMotion } from '../Map'

Map.mergeOptions({ touchRotate: true })

/** Twist threshold in degrees before rotation engages (prevents accidental twist during pinch). */
const ROTATE_DEADZONE_DEG = 6
/** Snap gently back to due north when released within this many degrees of 0°. */
const NORTH_SNAP_DEG = 5

// Rotates the map's bearing by the angular delta of a two-finger twist gesture.
// Shares the pointerdown channel with PinchZoomHandler; both apply their
// respective deltas in the same frame.
export class TwoFingerRotateHandler extends Handler {
  _rotating = false
  _moved = false
  declare _startAngle: number
  declare _startBearing: number
  declare _nextBearing: number
  declare _pivot: { x: number, y: number }
  declare _animRequest?: number

  private _boundApply = (): void => {
    this._animRequest = undefined
    const map = this._map
    const bearing = ((this._nextBearing % 360) + 360) % 360
    if (bearing === map._bearing)
      return
    map._bearing = bearing
    map._applyCameraTransform()
    map.fire('rotate', { bearing })
  }

  addHooks(): void {
    DomEvent.on(this._map._container, 'pointerdown', this._onPointerStart, this)
  }

  removeHooks(): void {
    DomEvent.off(this._map._container, 'pointerdown', this._onPointerStart, this)
    this._detachGestureListeners()
    if (this._animRequest !== undefined) {
      cancelAnimationFrame(this._animRequest)
      this._animRequest = undefined
    }
    this._rotating = false
    this._moved = false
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

  _onPointerStart(_e: PointerEvent): void {
    const pointers = PointerEvents.getPointers()
    if (pointers.length !== 2 || this._rotating)
      return

    const map = this._map
    const p1 = map.pointerEventToContainerPoint(pointers[0])
    const p2 = map.pointerEventToContainerPoint(pointers[1])

    this._startAngle = Math.atan2(p2.y - p1.y, p2.x - p1.x)
    this._startBearing = map.getBearing()
    this._nextBearing = this._startBearing

    // Pivot: map center for 'center', otherwise midpoint between the two fingers.
    if (map.options.touchRotate === 'center') {
      const size = map.getSize()
      this._pivot = { x: size.x / 2, y: size.y / 2 }
    }
    else {
      this._pivot = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }
    }

    this._rotating = true
    this._moved = false

    DomEvent.on(this._map._container, 'pointermove', this._onPointerMove, this)
    const doc = this._gestureDoc()
    if (doc)
      DomEvent.on(doc as any, 'pointerup pointercancel', this._onPointerEnd, this)
  }

  _onPointerMove(e: PointerEvent): void {
    const pointers = PointerEvents.getPointers()
    if (pointers.length !== 2 || !this._rotating)
      return

    const map = this._map
    const p1 = map.pointerEventToContainerPoint(pointers[0])
    const p2 = map.pointerEventToContainerPoint(pointers[1])

    const currentAngle = Math.atan2(p2.y - p1.y, p2.x - p1.x)
    let deltaDeg = (currentAngle - this._startAngle) * 180 / Math.PI
    // Normalize shortest angular difference across ±180°.
    deltaDeg = ((deltaDeg + 540) % 360) - 180

    if (!this._moved) {
      if (Math.abs(deltaDeg) < ROTATE_DEADZONE_DEG)
        return
      // Subtract the deadzone so bearing begins smoothly from 0° change.
      this._startAngle = currentAngle - (Math.sign(deltaDeg) * (Math.abs(deltaDeg) - ROTATE_DEADZONE_DEG) * Math.PI) / 180
      deltaDeg = Math.sign(deltaDeg) * (Math.abs(deltaDeg) - ROTATE_DEADZONE_DEG)
      this._moved = true
      map.fire('rotatestart', { bearing: map._bearing })
    }

    // Fingers turning clockwise turn the map clockwise with them, which
    // brings a direction further anticlockwise to the top: the bearing falls.
    this._nextBearing = this._startBearing - deltaDeg

    if (this._animRequest !== undefined)
      cancelAnimationFrame(this._animRequest)

    this._animRequest = requestAnimationFrame(this._boundApply)

    e.preventDefault()
  }

  _onPointerEnd(): void {
    if (this._animRequest !== undefined) {
      cancelAnimationFrame(this._animRequest)
      this._animRequest = undefined
    }

    this._detachGestureListeners()

    const map = this._map
    const wasMoved = this._moved
    this._rotating = false
    this._moved = false

    if (!wasMoved)
      return

    // Apply the final bearing sample before ending the gesture.
    const finalBearing = ((this._nextBearing % 360) + 360) % 360
    if (finalBearing !== map._bearing) {
      map._bearing = finalBearing
      map._applyCameraTransform()
      map.fire('rotate', { bearing: finalBearing })
    }
    map.fire('rotateend', { bearing: map._bearing })

    // Gentle magnetic snap back to north when released nearly upright.
    const distFromNorth = Math.min(map._bearing, 360 - map._bearing)
    if (distFromNorth > 0 && distFromNorth <= NORTH_SNAP_DEG) {
      if (prefersReducedMotion())
        map.setBearing(0)
      else
        map.rotateTo(0, { animate: true, duration: 180 })
    }
  }
}

Map.addInitHook('addHandler', 'touchRotate', TwoFingerRotateHandler)
