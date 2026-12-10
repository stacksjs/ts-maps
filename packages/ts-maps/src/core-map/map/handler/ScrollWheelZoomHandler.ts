import type { LatLng } from '../../geo/LatLng'
import type { Point } from '../../geometry/Point'
import * as DomEvent from '../../dom/DomEvent'
import { Handler } from '../../core/Handler'
import { Map, prefersReducedMotion } from '../Map'

Map.mergeOptions({
  scrollWheelZoom: true,

  /**
   * How much wheel travel is one zoom level.
   *
   * A notched mouse wheel reports ~53px per notch in Chrome and 120 in
   * Firefox's line mode, both normalised to pixels upstream. 60 puts a single
   * notch a little under a full level, which is what every other map does — a
   * notch that jumps exactly one level feels like a slideshow.
   */
  wheelPxPerZoomLevel: 60,

  /**
   * Seconds for the camera to catch up with a notched mouse wheel.
   *
   * Not a duration in the usual sense: the zoom converges exponentially on
   * wherever the wheel has pushed it, so a gesture that keeps going never
   * waits for an animation to finish. Continuous trackpad streams use a
   * tighter time constant automatically so they feel glued to the fingers.
   */
  wheelSmoothing: 0.095,

  /**
   * Legacy. Kept so a config that sets it still loads; the handler no longer
   * waits for the wheel to stop before it moves, which is what made scrolling
   * feel like it was ignoring the first part of every gesture.
   */
  wheelDebounceTime: 40,
})

/** Pointer travel in pixels before an in-flight wheel zoom re-anchors under the new cursor. */
const REANCHOR_DISTANCE = 6
/** Quiet gap in ms after which a follow-up wheel event re-anchors fresh. */
const REANCHOR_GAP_MS = 160
/** Trackpad continuous scrolls emit small pixel-mode deltas; tighten lag for them. */
const TRACKPAD_SMOOTHING_CAP = 0.045
/** Remaining zoom delta small enough (< 0.14% scale) to snap cleanly and settle. */
const SETTLE_EPSILON = 0.002

/**
 * Continuous scroll-wheel zoom.
 *
 * Wheel events push a target zoom and a single rAF loop eases the live zoom
 * toward it, keeping the point under the cursor fixed. Trackpad pinches
 * (`ctrlKey`) are applied directly with debounced settling, continuous
 * trackpad scrolls get low-latency smoothing, and moving the pointer mid-scroll
 * smoothly re-anchors to the cursor's new position.
 */
export class ScrollWheelZoomHandler extends Handler {
  /** Where the camera is heading. Equal to the live zoom when at rest. */
  declare _targetZoom: number | null
  /** The container point the gesture is anchored to. */
  declare _anchor?: Point
  /** The world position under `_anchor` when the gesture started. */
  declare _anchorLatLng?: LatLng
  declare _frame?: number
  declare _settleTimer?: ReturnType<typeof setTimeout>
  declare _lastFrameTime: number
  declare _lastWheelTime: number
  declare _isTrackpad: boolean
  declare _active: boolean
  private _boundTick = (ts: number): void => this._tick(ts)

  addHooks(): void {
    DomEvent.on(this._map._container, 'wheel', this._onWheelScroll, this)
    this._targetZoom = null
    this._active = false
    this._lastFrameTime = 0
    this._lastWheelTime = 0
    this._isTrackpad = false
  }

  removeHooks(): void {
    DomEvent.off(this._map._container, 'wheel', this._onWheelScroll, this)
    this.cancel()
  }

  /**
   * Immediately abort any in-flight wheel easing or settle timer. Called by
   * `Map._stop()` when a drag, click, or programmatic camera move takes over.
   */
  cancel(): void {
    this._stopFrames()
    this._clearSettleTimer()
    if (this._active) {
      this._settle()
    }
    else {
      this._targetZoom = null
      this._anchor = undefined
      this._anchorLatLng = undefined
    }
  }

  _onWheelScroll(e: WheelEvent): void {
    const map = this._map

    // Sharing the page (`cooperativeGestures`): a plain wheel scrolls it, and
    // is left alone — not stopped, not prevented — so it does.
    if (map.cooperativeGestures?.wheelBelongsToPage?.(e))
      return

    const delta = DomEvent.getWheelDelta(e)

    DomEvent.stop(e)

    if (!delta)
      return

    // A trackpad pinch. Finer deltas, and a much larger divisor, so a gesture
    // covers a sane amount of zoom rather than the whole range.
    const pinch = e.ctrlKey === true
    const pxPerLevel = map.options.wheelPxPerZoomLevel as number
    const step = delta / (pinch ? pxPerLevel * 2 : pxPerLevel)

    const currentZoom = map.getZoom()
    const baseZoom = this._active && this._targetZoom !== null ? this._targetZoom : currentZoom
    const nextTarget = map._limitZoom(baseZoom + step)

    // Already clamped at minZoom/maxZoom and idle: don't fire a no-op zoomstart/end.
    if (!this._active && Math.abs(nextTarget - currentZoom) < 1e-6)
      return

    const now = Date.now()
    const centerMode = map.options.scrollWheelZoom === 'center'
    const desiredAnchor = centerMode ? undefined : map.pointerEventToContainerPoint(e)

    // Detect continuous precision trackpad scroll vs discrete mouse wheel notch.
    const looksLikeTrackpad = !pinch && e.deltaMode === 0 && Math.abs(e.deltaY) < 40

    if (!this._active) {
      // Stop any running camera animation first before activating wheel zoom.
      map._stop()
      this._anchor = desiredAnchor
      this._anchorLatLng = desiredAnchor ? map.containerPointToLatLng(desiredAnchor) : undefined
      this._targetZoom = map.getZoom()
      this._isTrackpad = looksLikeTrackpad
      this._active = true
      map._moveStart(true, false)
    }
    else {
      // Re-anchor smoothly if the user moved their cursor to inspect another
      // spot on the map, or resumed scrolling after a brief pause.
      if (
        !centerMode
        && desiredAnchor
        && (
          !this._anchor
          || this._anchor.distanceTo(desiredAnchor) > REANCHOR_DISTANCE
          || now - this._lastWheelTime > REANCHOR_GAP_MS
        )
      ) {
        this._anchor = desiredAnchor
        this._anchorLatLng = map.containerPointToLatLng(desiredAnchor)
      }
      if (!looksLikeTrackpad)
        this._isTrackpad = false
    }

    this._lastWheelTime = now
    const liveZoom = map.getZoom()
    const remaining = (this._targetZoom as number) - liveZoom
    // When the user reverses wheel direction mid-glide, drop leftover momentum
    // from the old direction so the camera reverses immediately on frame 1.
    const nextBase = Math.abs(remaining) > 1e-6 && Math.sign(step) !== Math.sign(remaining)
      ? liveZoom
      : (this._targetZoom as number)
    this._targetZoom = map._limitZoom(nextBase + step)

    // A pinch (or reduced-motion user) applies directly without laggy easing.
    if (pinch || prefersReducedMotion()) {
      this._applyZoom(this._targetZoom as number)
      this._scheduleSettle()
      return
    }

    this._clearSettleTimer()
    if (this._frame === undefined)
      this._startFrames()
  }

  /**
   * Move the camera to `zoom`, keeping the anchor point fixed.
   *
   * The centre is derived rather than tracked: project the anchor's world
   * position at the new zoom, offset by where the anchor sits in the
   * container, and unproject. That is exactly `setZoomAround`'s maths, applied
   * per frame and without going through `setView` — which would start its own
   * animation and undo the smoothness this exists to provide.
   */
  _applyZoom(zoom: number, settling = false): void {
    const map = this._map
    const anchor = this._anchor
    const anchorLatLng = this._anchorLatLng
    const data = settling ? { round: false } : { round: false, wheelZoom: true }
    if (zoom < map.getZoom())
      map._relaxPitchForGlobeZoom?.(zoom)

    if (!anchor || !anchorLatLng) {
      map._move(map.getCenter(), zoom, data)
      return
    }

    // Measured on the ground, so the anchor holds on a rotated or tilted map.
    const offset = map._groundOffset(anchor)
    const center = map.unproject(map.project(anchorLatLng, zoom).subtract(offset), zoom)

    map._move(center, zoom, data)
  }

  _startFrames(): void {
    this._lastFrameTime = 0
    this._frame = requestAnimationFrame(this._boundTick)
  }

  _stopFrames(): void {
    if (this._frame !== undefined) {
      cancelAnimationFrame(this._frame)
      this._frame = undefined
    }
  }

  _clearSettleTimer(): void {
    if (this._settleTimer !== undefined) {
      clearTimeout(this._settleTimer)
      this._settleTimer = undefined
    }
  }

  _tick(timestamp: number): void {
    const map = this._map
    const target = this._targetZoom

    if (target === null || !this._active) {
      this._frame = undefined
      return
    }

    // Frame-rate independent easing. A fixed per-frame fraction converges
    // twice as fast on a 120Hz display as on a 60Hz one, so the same gesture
    // feels different on two machines; deriving the fraction from elapsed time
    // makes it feel the same on both.
    const dt = this._lastFrameTime ? Math.min(Math.max((timestamp - this._lastFrameTime) / 1000, 0), 0.1) : 1 / 60
    this._lastFrameTime = timestamp

    const baseSmoothing = Math.max(0.01, map.options.wheelSmoothing as number)
    const smoothing = this._isTrackpad ? Math.min(baseSmoothing, TRACKPAD_SMOOTHING_CAP) : baseSmoothing
    const t = 1 - Math.exp(-dt / smoothing)

    const current = map.getZoom()
    const remaining = target - current

    // Close enough that another frame would not be visible. Snapping here is
    // what lets the loop actually stop cleanly without a long invisible tail.
    if (Math.abs(remaining) < SETTLE_EPSILON) {
      this._applyZoom(target, true)
      this._frame = undefined
      this._settle()
      return
    }

    this._applyZoom(current + remaining * t)
    this._frame = requestAnimationFrame(this._boundTick)
  }

  /**
   * A pinch or reduced-motion wheel has no easing loop to notice that it
   * finished, so the end of the gesture is inferred from the wheel going quiet.
   */
  _scheduleSettle(): void {
    this._stopFrames()
    this._clearSettleTimer()
    this._settleTimer = setTimeout(() => {
      this._settleTimer = undefined
      if (this._frame === undefined && this._active)
        this._settle()
    }, 120)
  }

  /** End the gesture: fire `zoomend`/`moveend` once, and forget the anchor. */
  _settle(): void {
    if (!this._active)
      return

    this._clearSettleTimer()
    this._active = false
    this._targetZoom = null
    this._anchor = undefined
    this._anchorLatLng = undefined
    this._isTrackpad = false
    this._map._moveEnd(true)
  }
}

Map.addInitHook('addHandler', 'scrollWheelZoom', ScrollWheelZoomHandler)
