import * as DomEvent from '../dom/DomEvent'
import * as DomUtil from '../dom/DomUtil'
import { controlLocale, message } from '../i18n'
import { Map } from '../map/Map'
import { Control } from './Control'

export class ZoomControl extends Control {
  declare _zoomInButton?: HTMLAnchorElement
  declare _zoomOutButton?: HTMLAnchorElement
  declare _disabled?: boolean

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
    map.off('zoom zoomend zoomlevelschange', this._updateDisabled, this)
  }

  disable(): this {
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
    const current = this._map._zoomAnimTarget ?? this._map._zoom
    if (!this._disabled && current < this._map.getMaxZoom() - 1e-6)
      this._map.zoomIn(this._map.options.zoomDelta * (e.shiftKey ? 3 : 1))
  }

  _zoomOut(e: any): void {
    const current = this._map._zoomAnimTarget ?? this._map._zoom
    if (!this._disabled && current > this._map.getMinZoom() + 1e-6)
      this._map.zoomOut(this._map.options.zoomDelta * (e.shiftKey ? 3 : 1))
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
