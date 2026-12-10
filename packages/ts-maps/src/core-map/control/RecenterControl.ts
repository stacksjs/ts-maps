import * as DomEvent from '../dom/DomEvent'
import * as DomUtil from '../dom/DomUtil'
import { Control } from './Control'

export interface RecenterControlOptions {
  position?: string
  /** Tooltip / aria-label for the button. Default `'Recenter map'`. */
  title?: string
  /** `'circle'` draws a floating circular FAB; `'rounded'` uses standard bar chrome. Default `'circle'`. */
  shape?: 'circle' | 'rounded'
  /** Optional extra CSS class on the control container. */
  className?: string
  /** Callback invoked when the user activates the recenter button. */
  onClick?: (map: any) => void
}

const CLASS = 'tsmap-control-recenter'

/**
 * Floating crosshair button that recenters the viewport on an app-defined
 * target (such as a live order route, courier, or store).
 */
export class RecenterControl extends Control {
  declare _button?: HTMLAnchorElement

  onAdd(map: any): HTMLElement {
    const options = this.options as RecenterControlOptions
    const shape = options.shape ?? 'circle'
    const extra = options.className ? ` ${options.className}` : ''
    const container = DomUtil.create('div', `${CLASS} ${CLASS}-${shape} tsmap-bar${extra}`)

    const link = DomUtil.create('a', `${CLASS}-button`, container) as HTMLAnchorElement
    link.href = '#'
    const title = options.title ?? 'Recenter map'
    link.title = title
    link.setAttribute('role', 'button')
    link.setAttribute('aria-label', title)
    link.innerHTML = '<span class="tsmap-locate-icon" aria-hidden="true"></span>'

    DomEvent.disableClickPropagation(link)
    DomEvent.on(link, 'click', DomEvent.stop)
    DomEvent.on(link, 'click', this._onClick, this)
    DomEvent.on(link, 'click', this._refocusOnMap, this)

    this._button = link
    return container
  }

  onRemove(): void {
    this._button = undefined
  }

  _onClick(): void {
    const options = this.options as RecenterControlOptions
    options.onClick?.(this._map)
    this._map?.fire?.('recenter', { control: this })
  }
}

RecenterControl.setDefaultOptions({
  position: 'bottomright',
  title: 'Recenter map',
  shape: 'circle',
})
