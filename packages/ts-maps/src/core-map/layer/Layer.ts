import * as Util from '../core/Util'
import { Evented } from '../core/Events'

export class Layer extends Evented {
  declare _map?: any
  declare _mapToAdd?: any
  declare _zoomAnimated?: boolean

  getEvents(): Record<string, any> { return {} }
  onAdd(_map: any): void {}
  onRemove(_map: any): void {}
  beforeAdd(_map: any): void {}

  addTo(map: any): this {
    map.addLayer(this)
    return this
  }

  remove(): this {
    return this.removeFrom(this._map || this._mapToAdd)
  }

  removeFrom(obj: any): this {
    obj?.removeLayer(this)
    return this
  }

  getPane(name?: string): HTMLElement {
    return this._map.getPane(name ? (this.options?.[name] || name) : this.options!.pane)
  }

  addInteractiveTarget(targetEl: any): this {
    this._map._targets[Util.stamp(targetEl)] = this
    return this
  }

  removeInteractiveTarget(targetEl: any): this {
    delete this._map._targets[Util.stamp(targetEl)]
    return this
  }

  getAttribution(): string | null | undefined {
    return this.options?.attribution
  }

  _layerAdd(e: any): void {
    const map = e.target
    if (!map.hasLayer(this))
    return

    this._map = map
    this._zoomAnimated = map._zoomAnimated

    const events = this.getEvents()
    if (events && Object.keys(events).length) {
      map.on(events, this)
      this.once('remove', () => map.off(events, this))
    }

    this.onAdd(map)
    this.fire('add')
    map.fire('layeradd', { layer: this })
  }
}

Layer.setDefaultOptions( {
  pane: 'overlayPane',
  attribution: null,
  bubblingPointerEvents: true,
})
