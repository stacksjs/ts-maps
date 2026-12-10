import * as DomEvent from '../dom/DomEvent'
import * as DomUtil from '../dom/DomUtil'
import { controlLocale, message } from '../i18n'
import { Control } from './Control'

/**
 * Zoom buttons plus a compass, in one stack — Mapbox's `NavigationControl`.
 *
 * The compass is the part `ZoomControl` cannot grow into: once a map can be
 * rotated and pitched (it can — see `TwoFingerRotate` and `TwoFingerPitch`),
 * there has to be a way back to north that does not involve wrestling two
 * fingers into alignment. The needle doubles as the only always-visible
 * indication that the map is rotated at all.
 *
 * It composes rather than extends ZoomControl: the two are separate controls
 * with separate positions, and inheritance would tie their DOM together for
 * the sake of sharing one small button helper.
 */
export interface NavigationControlOptions {
  position?: string
  /** Show the +/− buttons. Default true. */
  showZoom?: boolean
  /** Show the compass / reset-bearing button. Default true. */
  showCompass?: boolean
  /** Tilt the needle to reflect pitch, and reset pitch on click. Default false. */
  visualizePitch?: boolean
  /**
   * Milliseconds the swing back to north takes. `0` snaps. Ignored when the
   * user has asked for reduced motion, which always snaps — a map spinning
   * under someone who has turned animation off is exactly the kind of motion
   * that setting exists to prevent.
   */
  resetDuration?: number
  zoomInTitle?: string
  zoomOutTitle?: string
  compassTitle?: string
  /** The language of the buttons' labels. Default the map's, else the browser's. */
  locale?: string
}

const CLASS = 'tsmap-control-navigation'
const HOLD_DELAY_MS = 380
const HOLD_INTERVAL_MS = 220

export class NavigationControl extends Control {
  declare _zoomInButton?: HTMLAnchorElement
  declare _zoomOutButton?: HTMLAnchorElement
  declare _compassButton?: HTMLAnchorElement
  declare _needle?: HTMLElement
  declare _holdTimer?: ReturnType<typeof setTimeout>
  declare _holdInterval?: ReturnType<typeof setInterval>
  declare _heldZoom?: boolean
  declare _onHoldEndBound?: () => void

  onAdd(map: any): HTMLElement {
    const options = this.options as NavigationControlOptions
    const locale = controlLocale(this)
    const container = DomUtil.create('div', `${CLASS} tsmap-bar`)

    if (options.showZoom !== false) {
      this._zoomInButton = this._createButton(
        `${CLASS}-zoom-in`,
        options.zoomInTitle ?? message(locale, 'zoom.in'),
        '<span aria-hidden="true">+</span>',
        container,
        this._zoomIn,
        true,
      )
      this._zoomOutButton = this._createButton(
        `${CLASS}-zoom-out`,
        options.zoomOutTitle ?? message(locale, 'zoom.out'),
        '<span aria-hidden="true">&#x2212;</span>',
        container,
        this._zoomOut,
        true,
      )
      this._updateDisabled()
      map.on('zoom zoomend zoomlevelschange', this._updateDisabled, this)
    }

    if (options.showCompass !== false) {
      this._compassButton = this._createButton(
        `${CLASS}-compass`,
        options.compassTitle ?? message(locale, 'compass.reset'),
        '<span class="tsmap-compass-needle" aria-hidden="true"></span>',
        container,
        this._resetNorth,
      )
      this._needle = this._compassButton.querySelector('.tsmap-compass-needle') as HTMLElement
      map.on('rotate rotateend', this._updateCompass, this)
      if (options.visualizePitch)
        map.on('pitch pitchend', this._updateCompass, this)
      this._updateCompass()
    }

    return container
  }

  onRemove(map: any): void {
    this._stopHold()
    map.off('zoom zoomend zoomlevelschange', this._updateDisabled, this)
    map.off('rotate rotateend', this._updateCompass, this)
    map.off('pitch pitchend', this._updateCompass, this)
  }

  _zoomIn(event: any): void {
    if (this._heldZoom) {
      this._heldZoom = false
      return
    }
    const map = this._map
    const current = map._zoomAnimTarget ?? map._zoom
    if (current < map.getMaxZoom() - 1e-6)
      map.zoomIn(map.options.zoomDelta * (event?.shiftKey ? 3 : 1))
  }

  _zoomOut(event: any): void {
    if (this._heldZoom) {
      this._heldZoom = false
      return
    }
    const map = this._map
    const current = map._zoomAnimTarget ?? map._zoom
    if (current > map.getMinZoom() + 1e-6)
      map.zoomOut(map.options.zoomDelta * (event?.shiftKey ? 3 : 1))
  }

  _startHold(fn: (event: any) => void, event: PointerEvent): void {
    if (event.button !== undefined && event.button !== 0)
      return
    this._stopHold()
    this._heldZoom = false
    const step = (): void => {
      if (!this._map) {
        this._stopHold()
        return
      }
      this._heldZoom = false
      fn.call(this, {})
      this._heldZoom = true
    }
    this._holdTimer = setTimeout(() => {
      this._holdTimer = undefined
      step()
      this._holdInterval = setInterval(step, HOLD_INTERVAL_MS)
    }, HOLD_DELAY_MS)
    this._onHoldEndBound = () => this._stopHold()
    document.addEventListener('pointerup', this._onHoldEndBound)
    document.addEventListener('pointercancel', this._onHoldEndBound)
  }

  _stopHold(): void {
    if (this._holdTimer !== undefined) {
      clearTimeout(this._holdTimer)
      this._holdTimer = undefined
    }
    if (this._holdInterval !== undefined) {
      clearInterval(this._holdInterval)
      this._holdInterval = undefined
    }
    if (this._onHoldEndBound) {
      document.removeEventListener('pointerup', this._onHoldEndBound)
      document.removeEventListener('pointercancel', this._onHoldEndBound)
      this._onHoldEndBound = undefined
    }
  }

  _resetNorth(event?: any): void {
    const map = this._map
    const options = this.options as NavigationControlOptions
    const duration = this._reducedMotion() ? 0 : (options.resetDuration ?? 300)
    const bearing = map.getBearing?.() ?? 0
    const pitch = map.getPitch?.() ?? 0
    const resetPitch = !!options.visualizePitch && typeof map.setPitch === 'function'

    // Shift-click or double-click when already facing north toggles between
    // flat (0°) and tilted 3D perspective (55°, clamped by maxPitch).
    if ((event?.shiftKey || event?.detail === 2) && Math.abs(bearing) < 1 && typeof map.setPitch === 'function') {
      const targetPitch = pitch > 10 ? 0 : Math.min(55, map.getMaxPitch?.() ?? 60)
      if (duration > 0 && typeof map.easeTo === 'function')
        map.easeTo({ pitch: targetPitch, duration })
      else
        map.setPitch(targetPitch)
      return
    }

    if (Math.abs(bearing) < 1e-6 && (!resetPitch || Math.abs(pitch) < 1e-6))
      return

    if (duration > 0 && typeof map.easeTo === 'function') {
      // Ease bearing and pitch together in one unified camera swing.
      map.easeTo({
        bearing: 0,
        ...(resetPitch ? { pitch: 0 } : {}),
        duration,
      })
    }
    else {
      map.setBearing(0)
      if (resetPitch)
        map.setPitch(0)
    }
  }

  _reducedMotion(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  _updateCompass(): void {
    const map = this._map
    const needle = this._needle
    if (!map || !needle)
      return

    const options = this.options as NavigationControlOptions
    const bearing = map.getBearing?.() ?? 0
    const pitch = map.getPitch?.() ?? 0
    // Negated: the needle keeps pointing north while the map turns under it.
    const transforms = [`rotate(${-bearing}deg)`]
    if (options.visualizePitch)
      transforms.unshift(`rotateX(${pitch}deg)`)

    needle.style.transform = transforms.join(' ')
    this._compassButton?.setAttribute('data-bearing', String(Math.round(bearing)))
    const offNorth = Math.abs(bearing) > 0.5 || (!!options.visualizePitch && Math.abs(pitch) > 0.5)
    this._compassButton?.classList.toggle('tsmap-compass-rotated', offNorth)
  }

  _updateDisabled(): void {
    const map = this._map
    const className = 'tsmap-disabled'
    if (!map)
      return

    const current = map._zoomAnimTarget ?? map._zoom
    for (const [button, disabled] of [
      [this._zoomOutButton, current <= map.getMinZoom() + 1e-6],
      [this._zoomInButton, current >= map.getMaxZoom() - 1e-6],
    ] as Array<[HTMLAnchorElement | undefined, boolean]>) {
      if (!button)
        continue
      if (disabled)
        button.classList.add(className)
      else
        button.classList.remove(className)
      button.setAttribute('aria-disabled', String(disabled))
    }
  }

  _createButton(className: string, title: string, html: string, container: HTMLElement, fn: (event: any) => void, repeatable = false): HTMLAnchorElement {
    const link = DomUtil.create('a', className, container) as HTMLAnchorElement
    link.innerHTML = html
    link.href = '#'
    link.title = title
    link.setAttribute('role', 'button')
    link.setAttribute('aria-label', title)

    DomEvent.disableClickPropagation(link)
    DomEvent.on(link, 'click', DomEvent.stop)
    DomEvent.on(link, 'click', fn, this)
    DomEvent.on(link, 'click', this._refocusOnMap, this)
    if (repeatable) {
      DomEvent.on(link, 'pointerdown', (e: PointerEvent) => this._startHold(fn, e), this)
      DomEvent.on(link, 'pointerleave', this._stopHold, this)
    }
    return link
  }
}

NavigationControl.setDefaultOptions({
  position: 'topright',
  showZoom: true,
  showCompass: true,
  visualizePitch: false,
})
