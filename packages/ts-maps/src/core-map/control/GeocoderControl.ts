import type { GeocoderProvider, GeocodingResult, GeocodingSuggestion } from '../services/types'
import * as DomEvent from '../dom/DomEvent'
import * as DomUtil from '../dom/DomUtil'
import { DivIcon } from '../layer/marker/DivIcon'
import { Marker } from '../layer/marker/Marker'
import { PhotonGeocoder } from '../services/providers/Photon'
import { GeocoderSession, hasSuggest } from '../services/session'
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
  declare _results: GeocodingResult[]
  /** Suggestions listed, from a provider with `suggest`. */
  declare _suggestions: GeocodingSuggestion[]
  declare _session?: GeocoderSession
  /** The provider's data credit shown in the map's attribution. */
  declare _credit?: string
  declare _selected: number
  declare _timer?: ReturnType<typeof setTimeout>
  declare _abort?: AbortController
  declare _marker?: Marker
  declare _expanded?: boolean

  onAdd(_map: any): HTMLElement {
    const options = this.options as GeocoderControlOptions
    this._results = []
    this._suggestions = []
    this._selected = -1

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

    // Without these the map steals the drag, the wheel, and the double-click
    // from an input sitting on top of it.
    DomEvent.disableClickPropagation(container)
    DomEvent.disableScrollPropagation(container)
    DomEvent.on(input, 'input', this._onInput, this)
    DomEvent.on(input, 'keydown', this._onKeyDown, this)

    this._setExpanded(!options.collapsed)
    return container
  }

  onRemove(map: any): void {
    dropProviderCredit(map, this._credit)
    this._credit = undefined
    this._cancelPending()
    this._marker?.remove()
    this._marker = undefined
  }

  /** Fill the box and search, as though the text had been typed. */
  setQuery(query: string): this {
    if (this._input)
      this._input.value = query
    this._search(query)
    return this
  }

  /** Empty the box, drop the results, and remove the result marker. */
  clear(): this {
    this._cancelPending()
    this._session?.end()
    if (this._input)
      this._input.value = ''
    this._results = []
    this._suggestions = []
    this._selected = -1
    this._renderList()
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

  /** The session the suggestions and the retrieve that ends them share. */
  _sessionFor(): GeocoderSession {
    const options = this.options as GeocoderControlOptions
    this._session ??= new GeocoderSession({ idleTimeout: options.sessionTimeout })
    return this._session
  }

  /** How many rows are listed. */
  _count(): number {
    return this._suggestions.length || this._results.length
  }

  _typeahead(): boolean {
    const options = this.options as GeocoderControlOptions
    return options.searchAsYouType ?? this._provider().autocomplete !== false
  }

  _onInput(): void {
    if (this._typeahead()) {
      this._search(this._input?.value ?? '')
      return
    }
    // Searched on Enter: what's listed is for a query that's now changed.
    this._cancelPending()
    this._results = []
    this._suggestions = []
    this._selected = -1
    this._renderList()
  }

  _search(query: string): void {
    const options = this.options as GeocoderControlOptions
    const trimmed = query.trim()

    this._cancelPending()

    if (trimmed.length < (options.minLength ?? 3)) {
      this._results = []
      this._suggestions = []
      this._selected = -1
      this._renderList()
      return
    }

    const run = (): void => this._request(trimmed)
    const wait = options.debounce ?? 300
    if (wait > 0)
      this._timer = setTimeout(run, wait)
    else
      run()
  }

  _request(query: string): void {
    const options = this.options as GeocoderControlOptions
    const provider = this._provider()
    const controller = typeof AbortController === 'function' ? new AbortController() : undefined

    this._abort = controller
    this._container?.classList.add(`${CLASS}-busy`)

    const opts = {
      limit: options.limit ?? 5,
      language: options.language,
      countries: options.countries,
      bbox: options.bbox,
      proximity: options.proximity === false ? undefined : this._map?.getCenter?.(),
      signal: controller?.signal,
    }
    const failed = (error: any): void => {
      if (this._abort !== controller || error?.name === 'AbortError')
        return
      this._container?.classList.remove(`${CLASS}-busy`)
      this._results = []
      this._suggestions = []
      this._renderList()
      this._map?.fire?.('geocodeerror', { query, error })
    }

    if (hasSuggest(provider)) {
      provider.suggest(query, { ...opts, sessionToken: this._sessionFor().token() })
        .then((suggestions) => {
          if (this._abort !== controller)
            return
          this._container?.classList.remove(`${CLASS}-busy`)
          this._suggestions = suggestions ?? []
          this._results = []
          this._selected = -1
          this._credit = showProviderCredit(this._map, provider, this._credit)
          this._renderList()
          // `results` keeps its shape for listeners written before
          // suggestions: those that say where they are, as results.
          const results = this._suggestions
            .filter(s => s.center)
            .map(s => ({ text: suggestionLabel(s), center: s.center!, placeType: s.placeType, properties: s.properties }))
          this._map?.fire?.('geocoderesults', { query, results, suggestions: this._suggestions })
        })
        .catch(failed)
      return
    }

    provider.search(query, opts)
      .then((results) => {
        // A response from a superseded request must not repopulate the list.
        if (this._abort !== controller)
          return
        this._container?.classList.remove(`${CLASS}-busy`)
        this._results = results ?? []
        this._suggestions = []
        this._selected = -1
        this._credit = showProviderCredit(this._map, provider, this._credit)
        this._renderList()
        this._map?.fire?.('geocoderesults', { query, results: this._results })
      })
      .catch(failed)
  }

  _renderList(): void {
    const list = this._list
    if (!list)
      return

    list.replaceChildren()
    const hasResults = this._count() > 0

    if (hasResults)
      this._container?.classList.add(`${CLASS}-open`)
    else
      this._container?.classList.remove(`${CLASS}-open`)
    this._input?.setAttribute('aria-expanded', String(hasResults))

    if (!hasResults) {
      this._input?.removeAttribute('aria-activedescendant')
      return
    }

    const rows: Array<{ text: string, secondary?: string }> = this._suggestions.length
      ? this._suggestions.map(s => ({ text: s.text, secondary: s.secondaryText }))
      : this._results.map(r => ({ text: r.text }))
    rows.forEach((row, index) => {
      const item = DomUtil.create('li', `${CLASS}-item`, list) as HTMLLIElement
      item.textContent = row.text
      if (row.secondary) {
        const secondary = DomUtil.create('span', `${CLASS}-item-secondary`, item)
        secondary.textContent = row.secondary
      }
      item.id = `${CLASS}-item-${index}`
      item.setAttribute('role', 'option')
      item.setAttribute('aria-selected', String(index === this._selected))
      if (index === this._selected)
        item.classList.add(`${CLASS}-item-active`)
      DomEvent.on(item, 'click', DomEvent.stop)
      DomEvent.on(item, 'click', () => this.select(index), this)
    })
  }

  _onKeyDown(event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowDown':
        DomEvent.stop(event as any)
        this._move(1)
        break
      case 'ArrowUp':
        DomEvent.stop(event as any)
        this._move(-1)
        break
      case 'Enter':
        DomEvent.stop(event as any)
        // Enter with nothing highlighted takes the top hit, which is what a
        // search box is expected to do. Searched on Enter, the first Enter
        // asks, and the next one takes a result.
        if (this._count())
          this.select(this._selected >= 0 ? this._selected : 0)
        else if (!this._typeahead() && (this._input?.value ?? '').trim())
          this._request((this._input?.value ?? '').trim())
        break
      case 'Escape':
        DomEvent.stop(event as any)
        this.clear()
        break
    }
  }

  _move(delta: number): void {
    const count = this._count()
    if (!count)
      return
    this._selected = (this._selected + delta + count) % count
    this._renderList()
    this._input?.setAttribute('aria-activedescendant', `${CLASS}-item-${this._selected}`)
  }

  /**
   * Choose a result by index, as though it had been clicked. A suggestion is
   * retrieved first, and the map moves when its full result arrives.
   */
  select(index: number): this {
    const suggestion = this._suggestions[index]
    if (suggestion) {
      this._retrieve(suggestion)
      return this
    }
    const result = this._results[index]
    if (result)
      this._choose(result)
    return this
  }

  /** Fetch a chosen suggestion's full result, ending its session. */
  _retrieve(suggestion: GeocodingSuggestion): void {
    const provider = this._provider()
    if (!hasSuggest(provider) || !this._map)
      return
    const options = this.options as GeocoderControlOptions
    const query = (this._input?.value ?? '').trim()
    const sessionToken = this._sessionFor().token()
    // The session ends with this retrieve, whatever it answers.
    this._session?.end()
    this._cancelPending()
    const controller = typeof AbortController === 'function' ? new AbortController() : undefined
    this._abort = controller
    this._container?.classList.add(`${CLASS}-busy`)
    provider.retrieve(suggestion.id, { language: options.language, sessionToken, signal: controller?.signal })
      .then((result) => {
        if (this._abort !== controller)
          return
        this._container?.classList.remove(`${CLASS}-busy`)
        this._abort = undefined
        if (!result) {
          this._map?.fire?.('geocodeerror', { query, error: new Error(`${provider.name} has no result for ${suggestion.text}`) })
          return
        }
        this._choose(result)
      })
      .catch((error: any) => {
        if (this._abort !== controller || error?.name === 'AbortError')
          return
        this._container?.classList.remove(`${CLASS}-busy`)
        this._abort = undefined
        this._map?.fire?.('geocodeerror', { query, error })
      })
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
      map.fitBounds([[south, west], [north, east]])
    }
    else {
      const zoom = options.zoom ?? 14
      if (options.flyTo !== false && typeof map.flyTo === 'function')
        map.flyTo(center, zoom)
      else
        map.setView(center, zoom)
    }

    if (options.marker !== false) {
      if (this._marker)
        this._marker.setLatLng(center)
      else
        this._marker = new Marker(center, { icon: new DivIcon({ className: `${CLASS}-marker`, iconSize: [14, 14], iconAnchor: [7, 7] }) }).addTo(map)
    }

    if (this._input)
      this._input.value = result.text

    this._results = []
    this._suggestions = []
    this._selected = -1
    this._renderList()

    map.fire?.('geocodeselect', { result })
  }

  _cancelPending(): void {
    if (this._timer !== undefined) {
      clearTimeout(this._timer)
      this._timer = undefined
    }
    this._abort?.abort()
    this._abort = undefined
    this._container?.classList.remove(`${CLASS}-busy`)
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
