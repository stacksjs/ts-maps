// Address autocomplete on a plain `<input>`, with no map: a checkout,
// signup or shipping form. The behaviour is the headless controller's; this
// is its listbox, keyboard and pointer handling, and the optional autofill of
// the form's other address fields.

import type { GeocodingResult } from '../services/types'
import type { AutofillMapping } from './autofill'
import type { AddressAutocompleteControllerOptions, AddressAutocompleteEvent, AddressAutocompleteEvents, AddressAutocompleteState, AutocompleteSuggestion } from './controller'
import { fillAddress, markAutofillFields } from './autofill'
import { AddressAutocompleteController } from './controller'

export interface AddressAutocompleteOptions extends AddressAutocompleteControllerOptions {
  /** Placeholder for the input. Left as it is when not given. */
  placeholder?: string
  /** Shown when a query finds nothing. Default "No results". */
  noResultsText?: string
  /** Shown when the provider fails. Default "Search is unavailable". */
  errorText?: string
  /** A suggestion's row: text (escaped for you) or a node. Default its text and, smaller, its second line. */
  renderSuggestion?: (suggestion: AutocompleteSuggestion) => string | Node
  /** Fields of the form to fill from the chosen address, by element or selector. */
  autofill?: AutofillMapping
}

const CLASS = 'tsmap-ac'

/** Inputs given an autocomplete, for ids no two share. */
let instances = 0

/**
 * Attach address autocomplete to an existing input:
 *
 * ```ts
 * const ac = new AddressAutocomplete('#address', { provider, autofill: { city: '#city', postalCode: '#zip' } })
 * ac.on('select', ({ result }) => console.log(result.center))
 * ```
 */
export class AddressAutocomplete {
  readonly input: HTMLInputElement
  readonly controller: AddressAutocompleteController
  readonly list: HTMLUListElement
  readonly status: HTMLElement
  options: AddressAutocompleteOptions
  private id: string
  private open = false
  private filling = false
  private stops: Array<() => void> = []

  constructor(input: HTMLInputElement | string, options: AddressAutocompleteOptions) {
    const el = typeof input === 'string' ? document.querySelector<HTMLInputElement>(input) : input
    if (!el)
      throw new Error(`AddressAutocomplete: no input ${String(input)}`)
    this.input = el
    this.options = { ...options }
    this.controller = new AddressAutocompleteController(options)
    this.id = `${CLASS}-${++instances}`

    el.setAttribute('role', 'combobox')
    el.setAttribute('aria-autocomplete', 'list')
    el.setAttribute('aria-expanded', 'false')
    el.setAttribute('aria-controls', `${this.id}-list`)
    el.setAttribute('autocomplete', 'off')
    el.classList.add(`${CLASS}-input`)
    if (options.placeholder !== undefined)
      el.placeholder = options.placeholder

    const list = document.createElement('ul')
    list.id = `${this.id}-list`
    list.className = `${CLASS}-list`
    list.setAttribute('role', 'listbox')
    list.hidden = true
    // Positioned under the input without wrapping it, so the form's own
    // layout and CSS are left alone.
    list.style.position = 'absolute'
    this.list = list

    const status = document.createElement('div')
    status.className = `${CLASS}-status`
    status.setAttribute('role', 'status')
    status.setAttribute('aria-live', 'polite')
    status.hidden = true
    status.style.position = 'absolute'
    this.status = status

    el.after(list, status)
    if (options.autofill)
      markAutofillFields(options.autofill, el.form ?? document)

    const listen = <K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, fn: (e: HTMLElementEventMap[K]) => void): void => {
      target.addEventListener(type, fn as EventListener)
      this.stops.push(() => target.removeEventListener(type, fn as EventListener))
    }
    listen(el, 'input', () => {
      if (!this.filling)
        this.controller.setQuery(el.value)
    })
    listen(el, 'keydown', e => this.onKey(e))
    listen(el, 'blur', () => this.close())
    listen(el, 'focus', () => {
      if (this.controller.state.suggestions.length)
        this.show()
    })
    // Pressing a row must not blur the input first, or the list would close
    // before the click lands.
    listen(list, 'pointerdown', e => e.preventDefault())
    listen(list, 'mousedown', e => e.preventDefault())
    listen(list, 'click', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-index]')
      if (row)
        void this.select(Number(row.dataset.index))
    })

    this.stops.push(this.controller.subscribe(state => this.render(state)))
    this.stops.push(this.controller.on('results', ({ suggestions }) => {
      // An answer that lands after the field was left is kept, not shown.
      const active = el.ownerDocument.activeElement
      if (active && active !== el && active !== el.ownerDocument.body)
        return
      if (suggestions.length)
        this.show()
      else
        this.say(this.options.noResultsText ?? 'No results')
    }))
    this.stops.push(this.controller.on('error', () => this.say(this.options.errorText ?? 'Search is unavailable')))
    this.stops.push(this.controller.on('select', ({ result }) => this.apply(result)))
  }

  /** Hear `results`, `select`, `clear` or `error`. Returns the way to stop. */
  on<E extends AddressAutocompleteEvent>(event: E, fn: (payload: AddressAutocompleteEvents[E]) => void): () => void {
    return this.controller.on(event, fn)
  }

  /** Change options from the next request on. */
  setOptions(options: Partial<AddressAutocompleteOptions>): this {
    this.options = { ...this.options, ...options }
    this.controller.setOptions(options)
    if (options.placeholder !== undefined)
      this.input.placeholder = options.placeholder
    if (options.autofill)
      markAutofillFields(options.autofill, this.input.form ?? document)
    return this
  }

  /** Choose a suggestion by index, the highlighted one by default. */
  select(index?: number): Promise<GeocodingResult | null> {
    return this.controller.select(index)
  }

  /** Empty the input and the list. */
  clear(): void {
    this.input.value = ''
    this.controller.clear()
    this.close()
  }

  /** Take everything back out: listeners, the list, the controller. */
  destroy(): void {
    for (const stop of this.stops.splice(0))
      stop()
    this.controller.destroy()
    this.list.remove()
    this.status.remove()
    for (const attr of ['role', 'aria-autocomplete', 'aria-expanded', 'aria-controls', 'aria-activedescendant'])
      this.input.removeAttribute(attr)
    this.input.classList.remove(`${CLASS}-input`)
  }

  private onKey(e: KeyboardEvent): void {
    const state = this.controller.state
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        if (!state.suggestions.length)
          return
        e.preventDefault()
        this.show()
        this.controller.move(e.key === 'ArrowDown' ? 1 : -1)
        break
      case 'Enter':
        if (this.open && state.suggestions.length) {
          // Choosing, not submitting the form.
          e.preventDefault()
          void this.select()
        }
        else if (!this.controller.typeahead && this.input.value.trim()) {
          e.preventDefault()
          this.controller.submit(this.input.value)
        }
        break
      case 'Tab':
        // Tab takes the highlighted suggestion and moves on, as a native list does.
        if (this.open && state.highlighted >= 0)
          void this.select(state.highlighted)
        this.close()
        break
      case 'Escape':
        if (this.open || !this.status.hidden) {
          e.preventDefault()
          this.close()
        }
        break
    }
  }

  private apply(result: GeocodingResult): void {
    const autofill = this.options.autofill
    this.filling = true
    try {
      const fields = autofill ? fillAddress(result, autofill, this.input.form ?? document) : undefined
      // The input shows the street line when it is the form's first address
      // line, and the whole label otherwise.
      const isLine1 = autofill?.line1 === this.input || (typeof autofill?.line1 === 'string' && this.input.matches(autofill.line1))
      this.input.value = isLine1 && fields ? fields.line1 : result.text
    }
    finally {
      this.filling = false
    }
    this.close()
  }

  private render(state: AddressAutocompleteState): void {
    const list = this.list
    list.replaceChildren()
    this.input.classList.toggle(`${CLASS}-loading`, state.loading)
    state.suggestions.forEach((suggestion, index) => {
      const row = document.createElement('li')
      row.id = `${this.id}-option-${index}`
      row.className = `${CLASS}-option`
      row.dataset.index = String(index)
      row.setAttribute('role', 'option')
      row.setAttribute('aria-selected', String(index === state.highlighted))
      if (index === state.highlighted)
        row.classList.add(`${CLASS}-active`)
      const content = this.options.renderSuggestion?.(suggestion)
      if (content instanceof Node) {
        row.append(content)
      }
      else if (typeof content === 'string') {
        row.textContent = content
      }
      else {
        const main = document.createElement('span')
        main.className = `${CLASS}-text`
        main.textContent = suggestion.text
        row.append(main)
        if (suggestion.secondaryText) {
          const secondary = document.createElement('span')
          secondary.className = `${CLASS}-secondary`
          secondary.textContent = suggestion.secondaryText
          row.append(secondary)
        }
      }
      list.append(row)
    })
    if (state.highlighted >= 0)
      this.input.setAttribute('aria-activedescendant', `${this.id}-option-${state.highlighted}`)
    else
      this.input.removeAttribute('aria-activedescendant')
    if (!state.suggestions.length)
      this.hideList()
  }

  private place(el: HTMLElement): void {
    el.style.top = `${this.input.offsetTop + this.input.offsetHeight}px`
    el.style.left = `${this.input.offsetLeft}px`
    el.style.minWidth = `${this.input.offsetWidth}px`
  }

  private show(): void {
    if (!this.controller.state.suggestions.length)
      return
    this.status.hidden = true
    this.place(this.list)
    this.list.hidden = false
    this.open = true
    this.input.setAttribute('aria-expanded', 'true')
  }

  private say(text: string): void {
    this.hideList()
    this.status.textContent = text
    this.place(this.status)
    this.status.hidden = false
  }

  private hideList(): void {
    this.list.hidden = true
    this.open = false
    this.input.setAttribute('aria-expanded', 'false')
  }

  private close(): void {
    // A retrieve in flight is left to land: Tab and a click both close the
    // list before the chosen suggestion's full result arrives.
    this.hideList()
    this.status.hidden = true
  }
}
