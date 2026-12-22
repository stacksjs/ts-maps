// The headless half of address autocomplete: what is typed, what is
// suggested, which is highlighted and which was chosen, with no DOM. The
// geocoder control, the DOM `AddressAutocomplete` and every framework binding
// drive this one controller, so typeahead behaves the same everywhere,
// React Native's native component included.
//
// It debounces, waits for `minLength`, aborts the request a new keystroke
// supersedes and drops any answer that arrives for a query already moved
// past. A provider with `suggest`/`retrieve` is asked for suggestions under
// one session token and the chosen one is retrieved; any other is asked to
// `search`, and its results are suggestions that need no retrieve.

import type { GeocoderOptions, GeocoderProvider, GeocodingResult, GeocodingSuggestion, LatLngLike } from '../services/types'
import { GeocoderSession, hasSuggest } from '../services/session'

/** A suggestion as listed: from `suggest`, or a `search` result standing in for one (`result` set). */
export interface AutocompleteSuggestion extends GeocodingSuggestion {
  /** The full result, when the suggestion came from `search` and needs no retrieve. */
  result?: GeocodingResult
}

export interface AddressAutocompleteState {
  query: string
  suggestions: AutocompleteSuggestion[]
  /** Index of the highlighted suggestion, or -1. */
  highlighted: number
  loading: boolean
  error: unknown
  /** The last result chosen, in full. */
  selected: GeocodingResult | null
}

export interface AddressAutocompleteEvents {
  results: { query: string, suggestions: AutocompleteSuggestion[] }
  select: { result: GeocodingResult, suggestion: AutocompleteSuggestion }
  clear: Record<string, never>
  error: { query: string, error: unknown }
}

export type AddressAutocompleteEvent = keyof AddressAutocompleteEvents

/** Every event, with the callback-prop name bindings give it. */
export const ADDRESS_AUTOCOMPLETE_EVENTS: {
  readonly results: 'onResults'
  readonly select: 'onSelect'
  readonly clear: 'onClear'
  readonly error: 'onError'
} = {
  results: 'onResults',
  select: 'onSelect',
  clear: 'onClear',
  error: 'onError',
}

export interface AddressAutocompleteControllerOptions {
  /** The geocoder asked. Required: there is no keyless default suited to every form. */
  provider: GeocoderProvider
  /** Suggestions to ask for and list. Default 5. */
  limit?: number
  /** Milliseconds of quiet before a request goes out. Default 200; 0 asks at once. */
  debounce?: number
  /** Shortest query worth sending. Default 3. */
  minLength?: number
  /** Bias towards here, or a function asked at each request (the middle of a map). */
  proximity?: LatLngLike | (() => LatLngLike | undefined)
  language?: string
  countries?: string[]
  bbox?: [number, number, number, number]
  /** Only these kinds of place are listed. Default all. */
  types?: Array<NonNullable<GeocodingResult['placeType']>>
  /**
   * Ask while typing (default), or only on `submit()`: for a provider whose
   * policy forbids search as you type.
   */
  typeahead?: boolean
  /** Milliseconds without typing after which the session token is renewed. Default 120000. */
  sessionTimeout?: number
}

type Listener<E extends AddressAutocompleteEvent> = (payload: AddressAutocompleteEvents[E]) => void

/** A search result as a suggestion: its label as is, the result kept for the choosing. */
function fromResult(result: GeocodingResult, index: number): AutocompleteSuggestion {
  const id = result.properties?.id
  return {
    id: typeof id === 'string' || typeof id === 'number' ? String(id) : `result:${index}`,
    text: result.text,
    placeType: result.placeType,
    center: result.center,
    properties: result.properties,
    result,
  }
}

/** The longest `Retry-After` worth waiting for: past this the person has typed on or given up. */
const MAX_RETRY_WAIT_MS = 2000

/** How long to wait before asking again, for an error that names a short wait (a busy or rate-limited provider). */
function retryWait(error: any): number | undefined {
  const wait = error?.retryAfter
  return typeof wait === 'number' && wait >= 0 && wait <= MAX_RETRY_WAIT_MS ? wait : undefined
}

export class AddressAutocompleteController {
  options: AddressAutocompleteControllerOptions
  state: AddressAutocompleteState = { query: '', suggestions: [], highlighted: -1, loading: false, error: null, selected: null }
  /** The session suggestions and the retrieve that ends them share. */
  session: GeocoderSession
  private subscribers = new Set<(state: AddressAutocompleteState) => void>()
  private listeners: Partial<Record<AddressAutocompleteEvent, Set<(payload: any) => void>>> = {}
  private timer?: ReturnType<typeof setTimeout>
  private abort?: AbortController
  /** Identifies the request whose answer may land; a newer one replaces it. */
  private ticket?: object
  private destroyed = false

  constructor(options: AddressAutocompleteControllerOptions) {
    if (!options?.provider)
      throw new Error('AddressAutocompleteController needs a provider')
    this.options = { ...options }
    this.session = new GeocoderSession({ idleTimeout: options.sessionTimeout })
  }

  /** Change options from the next request on. A new provider starts a new session. */
  setOptions(options: Partial<AddressAutocompleteControllerOptions>): this {
    if (options.provider && options.provider !== this.options.provider)
      this.session.end()
    if (options.sessionTimeout !== undefined)
      this.session.idleTimeout = options.sessionTimeout
    this.options = { ...this.options, ...options, provider: options.provider ?? this.options.provider }
    return this
  }

  /** Hear every change of state. Called at once with the current state; returns the way to stop. */
  subscribe(fn: (state: AddressAutocompleteState) => void): () => void {
    this.subscribers.add(fn)
    fn(this.state)
    return () => {
      this.subscribers.delete(fn)
    }
  }

  /** Hear an event. Returns the way to stop. */
  on<E extends AddressAutocompleteEvent>(event: E, fn: Listener<E>): () => void {
    const set = (this.listeners[event] ??= new Set())
    set.add(fn)
    return () => {
      set.delete(fn)
    }
  }

  /** Whether the provider is asked while typing. */
  get typeahead(): boolean {
    return this.options.typeahead ?? this.options.provider.autocomplete !== false
  }

  /** The text typed: suggests for it after the debounce, or clears the list when typeahead is off. */
  setQuery(query: string): void {
    if (this.destroyed)
      return
    this.cancel()
    const trimmed = query.trim()
    if (!this.typeahead || trimmed.length < (this.options.minLength ?? 3)) {
      this.set({ query, suggestions: [], highlighted: -1, loading: false, error: null })
      return
    }
    this.set({ query })
    const wait = this.options.debounce ?? 200
    if (wait > 0)
      this.timer = setTimeout(() => this.request(trimmed), wait)
    else
      this.request(trimmed)
  }

  /** Ask now for the query typed, whatever the debounce or typeahead: Enter in a box searched on Enter. */
  submit(query: string = this.state.query): void {
    if (this.destroyed)
      return
    this.cancel()
    const trimmed = query.trim()
    if (!trimmed)
      return
    this.state.query = query
    this.request(trimmed)
  }

  /** Highlight a suggestion by index, -1 for none. */
  highlight(index: number): void {
    const count = this.state.suggestions.length
    this.set({ highlighted: count ? Math.max(-1, Math.min(count - 1, index)) : -1 })
  }

  /** Move the highlight by `delta`, wrapping around. */
  move(delta: number): void {
    const count = this.state.suggestions.length
    if (!count)
      return
    const from = this.state.highlighted < 0 && delta < 0 ? 0 : this.state.highlighted
    this.set({ highlighted: (from + delta + count) % count })
  }

  /**
   * Choose a suggestion, the highlighted one by default (else the first).
   * A search result is chosen at once, before this returns; a suggestion is
   * retrieved first, ending its session. Resolves with the full result, or
   * null when there is none.
   */
  select(index: number = this.state.highlighted >= 0 ? this.state.highlighted : 0): Promise<GeocodingResult | null> {
    const suggestion = this.state.suggestions[index]
    if (!suggestion || this.destroyed)
      return Promise.resolve(null)
    if (suggestion.result) {
      this.choose(suggestion.result, suggestion)
      return Promise.resolve(suggestion.result)
    }
    const provider = this.options.provider
    if (!hasSuggest(provider))
      return Promise.resolve(null)
    const query = this.state.query.trim()
    const sessionToken = this.session.token()
    // The session ends with this retrieve, whatever it answers.
    this.session.end()
    this.cancel()
    const controller = typeof AbortController === 'function' ? new AbortController() : undefined
    const ticket = {}
    this.abort = controller
    this.ticket = ticket
    this.set({ loading: true })
    return provider.retrieve(suggestion.id, { language: this.options.language, sessionToken, signal: controller?.signal })
      .then((result) => {
        if (this.ticket !== ticket)
          return null
        this.ticket = undefined
        this.abort = undefined
        if (!result) {
          this.fail(query, new Error(`${provider.name} has no result for ${suggestion.text}`), false)
          return null
        }
        this.choose(result, suggestion)
        return result
      }, (error: any) => {
        if (this.ticket !== ticket || error?.name === 'AbortError')
          return null
        this.ticket = undefined
        this.abort = undefined
        this.fail(query, error, false)
        return null
      })
  }

  /** Empty the query and the list, and end the session. */
  clear(): void {
    this.cancel()
    this.session.end()
    this.set({ query: '', suggestions: [], highlighted: -1, loading: false, error: null, selected: null })
    this.emit('clear', {})
  }

  /** Drop the pending request, if any, without touching the list. */
  cancel(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    this.abort?.abort()
    this.abort = undefined
    this.ticket = undefined
    if (this.state.loading)
      this.set({ loading: false })
  }

  /** Stop: pending work is cancelled and nothing is heard from again. */
  destroy(): void {
    this.cancel()
    this.destroyed = true
    this.subscribers.clear()
    this.listeners = {}
  }

  /** The options a request is made with. */
  requestOptions(signal?: AbortSignal): GeocoderOptions {
    const { proximity } = this.options
    return {
      limit: this.options.limit ?? 5,
      language: this.options.language,
      countries: this.options.countries,
      bbox: this.options.bbox,
      types: this.options.types,
      proximity: typeof proximity === 'function' ? proximity() : proximity,
      signal,
    }
  }

  private request(query: string, retried = false): void {
    const provider = this.options.provider
    const controller = typeof AbortController === 'function' ? new AbortController() : undefined
    const ticket = {}
    this.timer = undefined
    this.abort = controller
    this.ticket = ticket
    this.set({ loading: true, error: null })
    const opts = this.requestOptions(controller?.signal)
    const failed = (error: any): void => {
      if (this.ticket !== ticket || error?.name === 'AbortError')
        return
      this.ticket = undefined
      this.abort = undefined
      // Asked once more when the provider says when; still loading, not failed.
      const wait = retried ? undefined : retryWait(error)
      if (wait !== undefined) {
        this.timer = setTimeout(() => this.request(query, true), wait)
        return
      }
      this.fail(query, error, true)
    }
    const landed = (suggestions: AutocompleteSuggestion[]): void => {
      // An answer to a superseded request must not repopulate the list.
      if (this.ticket !== ticket)
        return
      this.ticket = undefined
      this.abort = undefined
      const types = this.options.types
      const listed = types?.length ? suggestions.filter(s => !s.placeType || types.includes(s.placeType)) : suggestions
      this.set({ suggestions: listed, highlighted: -1, loading: false, error: null })
      this.emit('results', { query, suggestions: listed })
    }
    if (hasSuggest(provider)) {
      provider.suggest(query, { ...opts, sessionToken: this.session.token() })
        .then(suggestions => landed(suggestions ?? []))
        .catch(failed)
      return
    }
    provider.search(query, opts)
      .then(results => landed((results ?? []).map(fromResult)))
      .catch(failed)
  }

  private choose(result: GeocodingResult, suggestion: AutocompleteSuggestion): void {
    this.set({ query: result.text, suggestions: [], highlighted: -1, loading: false, error: null, selected: result })
    this.emit('select', { result, suggestion })
  }

  private fail(query: string, error: unknown, dropList: boolean): void {
    this.set(dropList ? { suggestions: [], highlighted: -1, loading: false, error } : { loading: false, error })
    this.emit('error', { query, error })
  }

  private set(patch: Partial<AddressAutocompleteState>): void {
    this.state = { ...this.state, ...patch }
    for (const fn of this.subscribers)
      fn(this.state)
  }

  private emit<E extends AddressAutocompleteEvent>(event: E, payload: AddressAutocompleteEvents[E]): void {
    for (const fn of this.listeners[event] ?? [])
      fn(payload)
  }
}
