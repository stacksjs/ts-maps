import * as DomEvent from '../dom/DomEvent'
import * as DomUtil from '../dom/DomUtil'
import { controlLocale, message } from '../i18n'
import { Map } from '../map/Map'
import { Control } from './Control'

const HOLD_DELAY_MS = 380
const HOLD_INTERVAL_MS = 220

export class ZoomControl extends Control {
  declare _zoomInButton?: HTMLAnchorElement
  declare _zoomOutButton?: HTMLAnchorElement
  declare _disabled?: boolean
  declare _holdTimer?: ReturnType<typeof setTimeout>
  declare _holdInterval?: ReturnType<typeof setInterval>
  declare _heldZoom?: boolean
  declare _onHoldEndBound?: () => void

  onAdd(map: any): HTMLElement {
    const zoomName = 'tsmap-control-zoom'
    const container = DomUtil.create('div', `${zoomName} tsmap-bar`)
    const options = this.options!
    // Titles from the catalogue, in the control's `locale`, unless given.
    const locale = controlLocale(this)

    this._zoomInButton = this._createButton(options.zoomInText, options.zoomInTitle ?? message(locale, 'zoom.in'), `${zoomName}-in`, container, this._zoomIn)
    this._zoomOutButton = this._createButton(options.zoomOutText, options.zoomOutTitle ?? message(locale, 'zoom.out'), `${zoomName}-out`, container, this._zoomOut)

    this._updateDisabled()
    map.on('zoom zoomend zoomlevelschange', this._updateDisabled, this)
    return container
  }

  onRemove(map: any): void {
    this._stopHold()
    map.off('zoom zoomend zoomlevelschange', this._updateDisabled, this)
  }

  disable(): this {
    this._stopHold()
    this._disabled = true
    this._updateDisabled()
    return this
  }

  enable(): this {
    this._disabled = false
    this._updateDisabled()
    return this
  }

  _zoomIn(e: any): void {
    if (this._heldZoom) {
      this._heldZoom = false
      return
    }
    const current = this._map._zoomAnimTarget ?? this._map._zoom
    if (!this._disabled && current < this._map.getMaxZoom() - 1e-6)
      this._map.zoomIn(this._map.options.zoomDelta * (e?.shiftKey ? 3 : 1))
  }

  _zoomOut(e: any): void {
    if (this._heldZoom) {
      this._heldZoom = false
      return
    }
    const current = this._map._zoomAnimTarget ?? this._map._zoom
    if (!this._disabled && current > this._map.getMinZoom() + 1e-6)
      this._map.zoomOut(this._map.options.zoomDelta * (e?.shiftKey ? 3 : 1))
  }

  _startHold(fn: (e: any) => void, e: PointerEvent): void {
    if (this._disabled || (e.button !== undefined && e.button !== 0))
      return
    this._stopHold()
    this._heldZoom = false
    const step = (): void => {
      if (this._disabled || !this._map) {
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

  _createButton(html: string, title: string, className: string, container: HTMLElement, fn: (e: any) => void): HTMLAnchorElement {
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
    DomEvent.on(link, 'pointerdown', (e: PointerEvent) => this._startHold(fn, e), this)
    DomEvent.on(link, 'pointerleave', this._stopHold, this)
    return link
  }

  _updateDisabled(): void {
    const map = this._map
    const className = 'tsmap-disabled'
    const current = map._zoomAnimTarget ?? map._zoom

    this._zoomInButton?.classList.remove(className)
    this._zoomOutButton?.classList.remove(className)
    this._zoomInButton?.setAttribute('aria-disabled', 'false')
    this._zoomOutButton?.setAttribute('aria-disabled', 'false')

    if (this._disabled || current <= map.getMinZoom() + 1e-6) {
      this._zoomOutButton?.classList.add(className)
      this._zoomOutButton?.setAttribute('aria-disabled', 'true')
    }
    if (this._disabled || current >= map.getMaxZoom() - 1e-6) {
      this._zoomInButton?.classList.add(className)
      this._zoomInButton?.setAttribute('aria-disabled', 'true')
    }
  }
}

ZoomControl.setDefaultOptions( {
  position: 'topleft',
  zoomInText: '<span aria-hidden="true">+</span>',
  zoomOutText: '<span aria-hidden="true">&#x2212;</span>',
})

Map.mergeOptions( { zoomControl: true })

Map.addInitHook(function (this: any) {
  if (this.options.zoomControl) {
    this.zoomControl = new ZoomControl()
    this.addControl(this.zoomControl)
  }
})
