import type { AutocompleteSuggestion } from '../autocomplete/controller'
import type { GeocoderProvider, GeocodingResult, GeocodingSuggestion } from '../services/types'
import { AddressAutocompleteController } from '../autocomplete/controller'
import * as DomEvent from '../dom/DomEvent'
import * as DomUtil from '../dom/DomUtil'
import { DivIcon } from '../layer/marker/DivIcon'
import { Marker } from '../layer/marker/Marker'
import { PhotonGeocoder } from '../services/providers/Photon'
import { Control } from './Control'
import { dropProviderCredit, showProviderCredit } from './credit'

/**
 * A place search box, sitting on top of the geocoder providers in
 * `services/`.
 *
 * The adapters have always been there; what was missing was the control that
 * makes them usable without hand-rolling an input, a debounce, a result list
 * and keyboard handling on every map. The default provider is Photon, which
 * needs no key and is made for search as you type — so
 * `control.geocoder().addTo(map)` searches out of the box. Given a provider
 * that mustn't be asked on every keystroke (the public Nominatim server, whose
 * policy forbids it), the box searches when you press Enter instead.
 *
 * Requests are debounced and the in-flight one is aborted on every keystroke.
 * That is politeness towards a public endpoint as much as it is correctness:
 * without the abort, a slow early response can land after a fast later one and
 * repopulate the list with results for a query the user has already moved past.
 *
 * A provider with `suggest`/`retrieve` is asked for suggestions while typing
 * and for one full result when a suggestion is chosen, all under one session
 * token. The token is renewed after a selection, on clear, and after
 * `sessionTimeout` without typing. Others are asked to `search`, as before.
 *
 * The typing, debouncing, aborting and session handling are the
 * `AddressAutocompleteController`'s, shared with the standalone
 * `AddressAutocomplete`; this control adds the map: proximity to its centre,
 * moving to the chosen place, a marker, and events on the map.
 */
export interface GeocoderControlOptions {
  position?: string
  /** Defaults to Photon (keyless, built for search as you type). */
  provider?: GeocoderProvider
  /**
   * Search while typing, or only on Enter. Defaults to what the provider
   * allows: on, except for the public Nominatim server.
   */
  searchAsYouType?: boolean
  placeholder?: string
  title?: string
  /** Maximum results to request and show. Default 5. */
  limit?: number
  /** Milliseconds of quiet before a request goes out. Default 300. */
  debounce?: number
  /** Shortest query worth sending. Default 3. */
  minLength?: number
  /** Start as a button that expands into an input on click. Default false. */
  collapsed?: boolean
  /** Animate to the result rather than jumping. Default true. */
  flyTo?: boolean
  /** Zoom applied when a result carries no bounding box. Default 14. */
  zoom?: number
  /** Drop a marker on the chosen result. Default true. */
  marker?: boolean
  /** Bias results towards the current map centre. Default true. */
  proximity?: boolean
  language?: string
  countries?: string[]
  bbox?: [number, number, number, number]
  errorText?: string
  noResultsText?: string
  /**
   * Milliseconds without typing after which a suggest/retrieve provider's
   * session token is renewed. Default 120000.
   */
  sessionTimeout?: number
}

const CLASS = 'tsmap-control-geocoder'

export class GeocoderControl extends Control {
  declare _input?: HTMLInputElement
  declare _defaultProvider?: GeocoderProvider
  declare _list?: HTMLUListElement
  declare _toggle?: HTMLAnchorElement
  /** The typeahead behind the box. */
  declare _controller?: AddressAutocompleteController
  declare _stops: Array<() => void>
  /** The provider's data credit shown in the map's attribution. */
  declare _credit?: string
  declare _marker?: Marker
  declare _expanded?: boolean
  declare _onOutsidePointer?: (e: Event) => void
  declare _onMapKeyDown?: (e: KeyboardEvent) => void

  onAdd(_map: any): HTMLElement {
    const options = this.options as GeocoderControlOptions

    const container = DomUtil.create('div', `${CLASS} tsmap-bar`)

    if (options.collapsed) {
      const toggle = DomUtil.create('a', `${CLASS}-toggle`, container) as HTMLAnchorElement
      toggle.href = '#'
      toggle.title = options.title ?? 'Search for a place'
      toggle.setAttribute('role', 'button')
      toggle.setAttribute('aria-label', toggle.title)
      toggle.setAttribute('aria-expanded', 'false')
      toggle.innerHTML = '<span class="tsmap-geocoder-icon" aria-hidden="true"></span>'
      DomEvent.on(toggle, 'click', DomEvent.stop)
      DomEvent.on(toggle, 'click', this._onToggle, this)
      this._toggle = toggle
    }

    const form = DomUtil.create('div', `${CLASS}-form`, container)

    const input = DomUtil.create('input', `${CLASS}-input`, form) as HTMLInputElement
    input.type = 'text'
    input.placeholder = options.placeholder ?? 'Search'
    input.setAttribute('role', 'combobox')
    input.setAttribute('aria-autocomplete', 'list')
    input.setAttribute('aria-expanded', 'false')
    input.setAttribute('aria-label', options.title ?? 'Search for a place')
    input.autocomplete = 'off'

    const list = DomUtil.create('ul', `${CLASS}-list`, container) as HTMLUListElement
    list.setAttribute('role', 'listbox')

    this._input = input
    this._list = list
    this._container = container
    this._startController()

    // Without these the map steals the drag, the wheel, and the double-click
    // from an input sitting on top of it.
    DomEvent.disableClickPropagation(container)
    DomEvent.disableScrollPropagation(container)
    DomEvent.on(input, 'input', this._onInput, this)
    DomEvent.on(input, 'keydown', this._onKeyDown, this)

    this._onOutsidePointer = (e: Event) => {
      const target = e.target as Node | null
      if (target && container.contains(target))
        return
      if (this._container?.classList.contains(`${CLASS}-open`)) {
        this._container.classList.remove(`${CLASS}-open`)
        this._input?.setAttribute('aria-expanded', 'false')
        this._input?.removeAttribute('aria-activedescendant')
        this._list?.replaceChildren()
      }
      if (options.collapsed && this._expanded && !this._input?.value?.trim())
        this._setExpanded(false)
    }
    _map?.getContainer?.()?.addEventListener('pointerdown', this._onOutsidePointer)

    this._onMapKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey)
        return
      const target = e.target as HTMLElement | null
      const tag = target?.tagName?.toUpperCase()
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable)
        return
      e.preventDefault()
      e.stopPropagation()
      if (!this._expanded)
        this._setExpanded(true)
      this._input?.focus()
    }
    _map?.getContainer?.()?.addEventListener('keydown', this._onMapKeyDown)

    this._setExpanded(!options.collapsed)
    return container
  }

  onRemove(map: any): void {
    if (this._onOutsidePointer) {
      map.getContainer?.()?.removeEventListener('pointerdown', this._onOutsidePointer)
      this._onOutsidePointer = undefined
    }
    if (this._onMapKeyDown) {
      map.getContainer?.()?.removeEventListener('keydown', this._onMapKeyDown)
      this._onMapKeyDown = undefined
    }
    dropProviderCredit(map, this._credit)
    this._credit = undefined
    for (const stop of this._stops?.splice(0) ?? [])
      stop()
    this._controller?.destroy()
    this._controller = undefined
    this._marker?.remove()
    this._marker = undefined
  }

  /** The controller for the box, wired to the list, the map and its events. */
  _startController(): void {
    const options = this.options as GeocoderControlOptions
    const provider = this._provider()
    const controller = new AddressAutocompleteController({
      provider,
      limit: options.limit ?? 5,
      debounce: options.debounce ?? 300,
      minLength: options.minLength ?? 3,
      proximity: options.proximity === false ? undefined : () => this._map?.getCenter?.(),
      language: options.language,
      countries: options.countries,
      bbox: options.bbox,
      typeahead: options.searchAsYouType,
      sessionTimeout: options.sessionTimeout,
    })
    this._controller = controller
    this._stops = [
      controller.subscribe((state) => {
        if (state.loading)
          this._container?.classList.add(`${CLASS}-busy`)
        else
          this._container?.classList.remove(`${CLASS}-busy`)
        this._renderList()
      }),
      controller.on('results', ({ query, suggestions }) => {
        this._credit = showProviderCredit(this._map, controller.options.provider, this._credit)
        if (suggestions.every(s => s.result)) {
          this._map?.fire?.('geocoderesults', { query, results: suggestions.map(s => s.result!) })
          return
        }
        // `results` keeps its shape for listeners written before
        // suggestions: those that say where they are, as results.
        const results = suggestions
          .filter(s => s.center)
          .map(s => ({ text: suggestionLabel(s), center: s.center!, placeType: s.placeType, properties: s.properties }))
        this._map?.fire?.('geocoderesults', { query, results, suggestions })
      }),
      controller.on('select', ({ result }) => this._choose(result)),
      controller.on('error', ({ query, error }) => this._map?.fire?.('geocodeerror', { query, error })),
    ]
  }

  /**
   * Ask another provider from the next keystroke on (Photon for none). The
   * session ends, and what is listed stays until the next answer.
   */
  setProvider(provider: GeocoderProvider | null | undefined): this {
    const options = this.options as GeocoderControlOptions
    options.provider = provider ?? undefined
    this._controller?.setOptions({ provider: this._provider() })
    return this
  }

  /** Fill the box and search, as though the text had been typed. */
  setQuery(query: string): this {
    if (this._input)
      this._input.value = query
    if (this._typeahead())
      this._controller?.setQuery(query)
    else if (query.trim().length >= ((this.options as GeocoderControlOptions).minLength ?? 3))
      this._controller?.submit(query)
    return this
  }

  /** Empty the box, drop the results, and remove the result marker. */
  clear(): this {
    this._controller?.clear()
    if (this._input)
      this._input.value = ''
    this._marker?.remove()
    this._marker = undefined
    return this
  }

  _onToggle(): void {
    this._setExpanded(!this._expanded)
    if (this._expanded)
      this._input?.focus()
  }

  _setExpanded(expanded: boolean): void {
    this._expanded = expanded
    // add/remove rather than toggle(class, force) — see Map._applyTheme.
    if (expanded)
      this._container?.classList.add(`${CLASS}-expanded`)
    else
      this._container?.classList.remove(`${CLASS}-expanded`)
    this._toggle?.setAttribute('aria-expanded', String(expanded))
  }

  /** The provider asked: the one given, or Photon, made once. */
  _provider(): GeocoderProvider {
    const options = this.options as GeocoderControlOptions
    return options.provider ?? (this._defaultProvider ??= new PhotonGeocoder())
  }

  _typeahead(): boolean {
    const options = this.options as GeocoderControlOptions
    return options.searchAsYouType ?? this._provider().autocomplete !== false
  }

  /** The rows listed. */
  get _suggestions(): AutocompleteSuggestion[] {
    return this._controller?.state.suggestions ?? []
  }

  /** The full results listed, from a provider asked to `search`. */
  get _results(): GeocodingResult[] {
    return this._suggestions.filter(s => s.result).map(s => s.result!)
  }

  /** The highlighted row, or -1. */
  get _selected(): number {
    return this._controller?.state.highlighted ?? -1
  }

  _onInput(): void {
    this._controller?.setQuery(this._input?.value ?? '')
  }

  _renderList(): void {
    const list = this._list
    if (!list)
      return

    list.replaceChildren()
    const rows = this._suggestions
    const selected = this._selected
    const hasResults = rows.length > 0

    if (hasResults)
      this._container?.classList.add(`${CLASS}-open`)
    else
      this._container?.classList.remove(`${CLASS}-open`)
    this._input?.setAttribute('aria-expanded', String(hasResults))

    if (!hasResults) {
      this._input?.removeAttribute('aria-activedescendant')
      return
    }

    rows.forEach((row, index) => {
      const item = DomUtil.create('li', `${CLASS}-item`, list) as HTMLLIElement
      item.textContent = row.text
      if (row.secondaryText) {
        const secondary = DomUtil.create('span', `${CLASS}-item-secondary`, item)
        secondary.textContent = row.secondaryText
      }
      item.id = `${CLASS}-item-${index}`
      item.setAttribute('role', 'option')
      item.setAttribute('aria-selected', String(index === selected))
      if (index === selected)
        item.classList.add(`${CLASS}-item-active`)
      DomEvent.on(item, 'click', DomEvent.stop)
      DomEvent.on(item, 'click', () => this.select(index), this)
    })
    if (selected >= 0)
      this._input?.setAttribute('aria-activedescendant', `${CLASS}-item-${selected}`)
  }

  _onKeyDown(event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowDown':
        DomEvent.stop(event as any)
        this._controller?.move(1)
        break
      case 'ArrowUp':
        DomEvent.stop(event as any)
        this._controller?.move(-1)
        break
      case 'Enter':
        DomEvent.stop(event as any)
        // Enter with nothing highlighted takes the top hit, which is what a
        // search box is expected to do. Searched on Enter, the first Enter
        // asks, and the next one takes a result.
        if (this._suggestions.length)
          this.select(this._selected >= 0 ? this._selected : 0)
        else if (!this._typeahead() && (this._input?.value ?? '').trim())
          this._controller?.submit(this._input?.value ?? '')
        break
      case 'Escape':
        DomEvent.stop(event as any)
        this.clear()
        break
    }
  }

  /**
   * Choose a result by index, as though it had been clicked. A suggestion is
   * retrieved first, and the map moves when its full result arrives.
   */
  select(index: number): this {
    if (this._map)
      void this._controller?.select(index)
    return this
  }

  /** Move the map to a full result and report it. */
  _choose(result: GeocodingResult): void {
    const map = this._map
    if (!map)
      return

    const options = this.options as GeocoderControlOptions
    const center: [number, number] = [result.center.lat, result.center.lng]

    if (result.bbox) {
      const [west, south, east, north] = result.bbox
      if (options.flyTo !== false && map.options?.zoomAnimation !== false && typeof map.flyToBounds === 'function')
        map.flyToBounds([[south, west], [north, east]], { padding: [48, 48], maxZoom: options.zoom ?? 16, maxDuration: 1200 })
      else
        map.fitBounds([[south, west], [north, east]], { padding: [48, 48], animate: false })
    }
    else {
      const zoom = options.zoom ?? 14
      if (options.flyTo !== false && map.options?.zoomAnimation !== false && typeof map.flyTo === 'function')
        map.flyTo(center, zoom, { maxDuration: 1200 })
      else
        map.setView(center, zoom, { animate: false })
    }

    if (options.marker !== false) {
      if (this._marker)
        this._marker.setLatLng(center)
      else
        this._marker = new Marker(center, { icon: new DivIcon({ className: `${CLASS}-marker`, iconSize: [14, 14], iconAnchor: [7, 7] }) }).addTo(map)
    }

    if (this._input)
      this._input.value = result.text

    this._renderList()
    map.fire?.('geocodeselect', { result })
  }
}

/** A suggestion as one line: its text and where it is. */
function suggestionLabel(s: GeocodingSuggestion): string {
  return s.secondaryText ? `${s.text}, ${s.secondaryText}` : s.text
}

GeocoderControl.setDefaultOptions({
  position: 'topleft',
  placeholder: 'Search',
  limit: 5,
  debounce: 300,
  minLength: 3,
  collapsed: false,
  flyTo: true,
  zoom: 14,
  marker: true,
  proximity: true,
})
