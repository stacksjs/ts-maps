import type { GeocoderOptions, GeocoderProvider, GeocoderRetrieveOptions, GeocoderSuggestOptions, GeocodingResult, GeocodingSuggestion } from '../src/core-map/services/types'
import { afterEach, describe, expect, test } from 'bun:test'
import { resolve } from 'node:path'
import { AddressAutocomplete, AddressAutocompleteController, addressFields, fillAddress } from '../src/core-map/autocomplete'
import { GeocoderSession } from '../src/core-map/services'

const US: GeocodingResult = {
  text: '1600 Pennsylvania Avenue NW, Washington, DC 20500',
  center: { lat: 38.8977, lng: -77.0365 },
  placeType: 'address',
  properties: { housenumber: '1600', street: 'Pennsylvania Avenue NW', city: 'Washington', state: 'DC', postcode: '20500', country_code: 'us' },
}

const DE: GeocodingResult = {
  text: 'Hauptstraße 12, 10827 Berlin',
  center: { lat: 52.4895, lng: 13.3545 },
  placeType: 'address',
  properties: { house_number: '12', road: 'Hauptstraße', city: 'Berlin', state: 'Berlin', postcode: '10827', country_code: 'de' },
}

/** A provider whose calls a test answers by hand, in any order. */
class ManualProvider implements GeocoderProvider {
  name = 'manual'
  searches: Array<{ query: string, opts?: GeocoderOptions, resolve: (r: GeocodingResult[]) => void, reject: (e: unknown) => void }> = []
  search(query: string, opts?: GeocoderOptions): Promise<GeocodingResult[]> {
    return new Promise((resolve, reject) => this.searches.push({ query, opts, resolve, reject }))
  }

  async reverse(): Promise<GeocodingResult[]> {
    return []
  }
}

class SuggestProvider implements GeocoderProvider {
  name = 'suggesting'
  suggests: Array<{ query: string, opts?: GeocoderSuggestOptions }> = []
  retrieves: Array<{ id: string, opts?: GeocoderRetrieveOptions }> = []
  async search(): Promise<GeocodingResult[]> {
    return []
  }

  async reverse(): Promise<GeocodingResult[]> {
    return []
  }

  async suggest(query: string, opts?: GeocoderSuggestOptions): Promise<GeocodingSuggestion[]> {
    this.suggests.push({ query, opts })
    if (query.includes('none'))
      return []
    return [
      { id: 'us', text: '1600 Pennsylvania Avenue NW', secondaryText: 'Washington, DC', placeType: 'address' },
      { id: 'de', text: 'Hauptstraße 12', secondaryText: '10827 Berlin', placeType: 'address' },
      { id: 'city', text: 'Washington', secondaryText: 'United States', placeType: 'place' },
    ]
  }

  async retrieve(id: string, opts?: GeocoderRetrieveOptions): Promise<GeocodingResult | null> {
    this.retrieves.push({ id, opts })
    return id === 'us' ? US : id === 'de' ? DE : null
  }
}

const flush = (ms = 0): Promise<void> => new Promise(r => setTimeout(r, ms))

afterEach(() => {
  document.body.innerHTML = ''
})

describe('AddressAutocompleteController', () => {
  test('waits for minLength and the debounce', async () => {
    const provider = new ManualProvider()
    const c = new AddressAutocompleteController({ provider, debounce: 30, minLength: 3 })
    c.setQuery('ab')
    await flush(40)
    expect(provider.searches).toHaveLength(0)
    c.setQuery('abc')
    c.setQuery('abcd')
    await flush(10)
    expect(provider.searches).toHaveLength(0)
    await flush(40)
    expect(provider.searches.map(s => s.query)).toEqual(['abcd'])
  })

  test('aborts a superseded request and drops its late answer', async () => {
    const provider = new ManualProvider()
    const c = new AddressAutocompleteController({ provider, debounce: 0 })
    const heard: string[] = []
    c.on('results', ({ query }) => heard.push(query))
    c.setQuery('venice')
    c.setQuery('venice beach')
    expect(provider.searches[0]!.opts?.signal?.aborted).toBe(true)
    provider.searches[1]!.resolve([US])
    await flush()
    provider.searches[0]!.resolve([DE, US])
    await flush()
    expect(heard).toEqual(['venice beach'])
    expect(c.state.suggestions.map(s => s.text)).toEqual([US.text])
  })

  test('a search result is chosen at once, needing no retrieve', async () => {
    const provider = new ManualProvider()
    const c = new AddressAutocompleteController({ provider, debounce: 0 })
    let chosen: GeocodingResult | undefined
    c.on('select', ({ result }) => { chosen = result })
    c.setQuery('penn')
    provider.searches[0]!.resolve([US, DE])
    await flush()
    c.move(1)
    c.move(1)
    expect(c.state.highlighted).toBe(1)
    void c.select()
    expect(chosen).toBe(DE)
    expect(c.state.selected).toBe(DE)
    expect(c.state.suggestions).toEqual([])
  })

  test('suggest, then retrieve once, under one session token that then rotates', async () => {
    const provider = new SuggestProvider()
    let now = 0
    const c = new AddressAutocompleteController({ provider, debounce: 0 })
    c.session = new GeocoderSession({ idleTimeout: 1000, now: () => now })
    c.setQuery('1600')
    await flush()
    c.setQuery('1600 penn')
    await flush()
    const token = provider.suggests[0]!.opts?.sessionToken
    expect(provider.suggests[1]!.opts?.sessionToken).toBe(token)
    expect(await c.select(0)).toEqual(US)
    expect(provider.retrieves).toEqual([{ id: 'us', opts: { language: undefined, sessionToken: token, signal: expect.anything() } }])

    c.setQuery('hauptstr')
    await flush()
    const second = provider.suggests[2]!.opts?.sessionToken
    expect(second).not.toBe(token)
    c.clear()
    c.setQuery('hauptstr 1')
    await flush()
    const third = provider.suggests[3]!.opts?.sessionToken
    expect(third).not.toBe(second)
    now += 1001
    c.setQuery('hauptstr 12')
    await flush()
    expect(provider.suggests[4]!.opts?.sessionToken).not.toBe(third)
  })

  test('types filters what is listed', async () => {
    const c = new AddressAutocompleteController({ provider: new SuggestProvider(), debounce: 0, types: ['place'] })
    c.setQuery('washington')
    await flush()
    expect(c.state.suggestions.map(s => s.id)).toEqual(['city'])
  })

  test('with typeahead off, only submit asks', async () => {
    const provider = new ManualProvider()
    const c = new AddressAutocompleteController({ provider, debounce: 0, typeahead: false })
    c.setQuery('venice')
    expect(provider.searches).toHaveLength(0)
    c.submit()
    expect(provider.searches.map(s => s.query)).toEqual(['venice'])
  })

  test('asks once more after a short Retry-After, and only then fails', async () => {
    const provider = new ManualProvider()
    const c = new AddressAutocompleteController({ provider, debounce: 0 })
    const errors: unknown[] = []
    c.on('error', e => errors.push(e.error))
    const busy = (retryAfter: number): Error => Object.assign(new Error('busy'), { retryAfter })

    c.setQuery('venice')
    provider.searches[0]!.reject(busy(10))
    await flush()
    expect(errors).toEqual([])
    expect(c.state.loading).toBe(true)
    await flush(30)
    expect(provider.searches.map(s => s.query)).toEqual(['venice', 'venice'])
    provider.searches[1]!.resolve([US])
    await flush()
    expect(c.state).toMatchObject({ loading: false, error: null })
    expect(c.state.suggestions).toHaveLength(1)

    // Busy twice, or for long: said at once.
    c.setQuery('verona')
    provider.searches[2]!.reject(busy(10))
    await flush(30)
    provider.searches[3]!.reject(busy(10))
    await flush(30)
    expect(errors).toHaveLength(1)
    c.setQuery('vicenza')
    provider.searches[4]!.reject(busy(60_000))
    await flush()
    expect(errors).toHaveLength(2)
    expect(provider.searches).toHaveLength(5)
  })

  test('typing on, or clearing, drops the retry', async () => {
    const provider = new ManualProvider()
    const c = new AddressAutocompleteController({ provider, debounce: 0 })
    c.setQuery('ven')
    provider.searches[0]!.reject(Object.assign(new Error('busy'), { retryAfter: 20 }))
    await flush()
    c.setQuery('veni')
    await flush(40)
    expect(provider.searches.map(s => s.query)).toEqual(['ven', 'veni'])
    provider.searches[1]!.reject(Object.assign(new Error('busy'), { retryAfter: 20 }))
    await flush()
    c.clear()
    await flush(40)
    expect(provider.searches).toHaveLength(2)
    expect(c.state.loading).toBe(false)
  })

  test('a failure is an error event and an empty list', async () => {
    const provider = new ManualProvider()
    const c = new AddressAutocompleteController({ provider, debounce: 0 })
    let failure: any
    c.on('error', (e) => { failure = e })
    c.setQuery('venice')
    provider.searches[0]!.reject(new Error('down'))
    await flush()
    expect(failure).toMatchObject({ query: 'venice', error: new Error('down') })
    expect(c.state.error).toBeInstanceOf(Error)
  })

  test('destroy cancels pending work and goes quiet', async () => {
    const provider = new ManualProvider()
    const c = new AddressAutocompleteController({ provider, debounce: 0 })
    let calls = 0
    c.subscribe(() => calls++)
    c.setQuery('venice')
    c.destroy()
    expect(provider.searches[0]!.opts?.signal?.aborted).toBe(true)
    const before = calls
    provider.searches[0]!.resolve([US])
    await flush()
    c.setQuery('again')
    expect(calls).toBe(before)
    expect(provider.searches).toHaveLength(1)
  })
})

function form(): { input: HTMLInputElement, el: HTMLFormElement } {
  const el = document.createElement('form')
  el.innerHTML = `
    <input id="line1" name="line1">
    <input id="line2" name="line2">
    <input id="city" name="city">
    <input id="region" name="region">
    <input id="zip" name="zip">
    <select id="country"><option value=""></option><option value="US">US</option><option value="DE">DE</option></select>`
  document.body.appendChild(el)
  return { input: el.querySelector<HTMLInputElement>('#line1')!, el }
}

function typeInto(input: HTMLInputElement, text: string): void {
  // Typing happens in a focused field; an answer for a field left is not shown.
  input.focus()
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function press(input: HTMLInputElement, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  input.dispatchEvent(event)
  return event
}

describe('AddressAutocomplete on a page with no map', () => {
  test('lists suggestions as a combobox, and keyboard alone chooses one', async () => {
    const { input } = form()
    const ac = new AddressAutocomplete(input, { provider: new SuggestProvider(), debounce: 0, placeholder: 'Street address' })
    const selected: GeocodingResult[] = []
    ac.on('select', ({ result }) => selected.push(result))
    expect(input.getAttribute('role')).toBe('combobox')
    expect(input.getAttribute('aria-autocomplete')).toBe('list')
    expect(input.placeholder).toBe('Street address')
    expect(document.querySelector('.tsmap-map, canvas')).toBeNull()

    typeInto(input, '1600 penn')
    await flush()
    const options = ac.list.querySelectorAll('[role="option"]')
    expect(options).toHaveLength(3)
    expect(options[0]!.textContent).toBe('1600 Pennsylvania AvenueWashington, DC'.replace('Avenue', 'Avenue NW'))
    expect(ac.list.hidden).toBe(false)
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(input.getAttribute('aria-controls')).toBe(ac.list.id)

    press(input, 'ArrowDown')
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0]!.id.replace(/\d+$/, '0'))
    press(input, 'ArrowDown')
    press(input, 'ArrowUp')
    const enter = press(input, 'Enter')
    expect(enter.defaultPrevented).toBe(true)
    await flush()
    expect(selected).toEqual([US])
    expect(input.value).toBe(US.text)
    expect(ac.list.hidden).toBe(true)
  })

  test('Escape closes the list; Tab takes the highlighted one', async () => {
    const { input } = form()
    const ac = new AddressAutocomplete(input, { provider: new SuggestProvider(), debounce: 0 })
    const selected: GeocodingResult[] = []
    ac.on('select', ({ result }) => selected.push(result))
    typeInto(input, 'hauptstr')
    await flush()
    expect(press(input, 'Escape').defaultPrevented).toBe(true)
    expect(ac.list.hidden).toBe(true)
    press(input, 'ArrowDown')
    press(input, 'ArrowDown')
    const tab = press(input, 'Tab')
    expect(tab.defaultPrevented).toBe(false)
    await flush()
    expect(selected).toEqual([DE])
  })

  test('a row is chosen by pointer without the input losing focus first', async () => {
    const { input } = form()
    const ac = new AddressAutocomplete(input, { provider: new SuggestProvider(), debounce: 0 })
    let chosen: GeocodingResult | undefined
    ac.on('select', ({ result }) => { chosen = result })
    typeInto(input, '1600 penn')
    await flush()
    const row = ac.list.querySelectorAll<HTMLElement>('[role="option"]')[1]!
    const down = new Event('pointerdown', { bubbles: true, cancelable: true })
    row.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    row.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flush()
    expect(chosen).toEqual(DE)
  })

  test('an answer that lands after the field was left is not shown', async () => {
    const { input, el } = form()
    const ac = new AddressAutocomplete(input, { provider: new SuggestProvider(), debounce: 0 })
    typeInto(input, '1600 penn')
    el.querySelector<HTMLInputElement>('#city')!.focus()
    await flush()
    expect(ac.list.hidden).toBe(true)
    input.focus()
    input.dispatchEvent(new Event('focus'))
    expect(ac.list.hidden).toBe(false)
  })

  test('says when nothing is found, and when the service fails', async () => {
    const { input } = form()
    const ac = new AddressAutocomplete(input, { provider: new SuggestProvider(), debounce: 0, noResultsText: 'Nothing found' })
    typeInto(input, 'none here')
    await flush()
    expect(ac.status.hidden).toBe(false)
    expect(ac.status.textContent).toBe('Nothing found')

    const failing = new ManualProvider()
    ac.setOptions({ provider: failing, errorText: 'Try later' })
    typeInto(input, 'venice')
    failing.searches[0]!.reject(new Error('down'))
    await flush()
    expect(ac.status.textContent).toBe('Try later')
  })

  test('autofills the form, marking its fields for the browser', async () => {
    const { input, el } = form()
    const ac = new AddressAutocomplete(input, {
      provider: new SuggestProvider(),
      debounce: 0,
      autofill: { line1: input, line2: '#line2', city: '#city', region: '#region', postalCode: '#zip', country: '#country' },
    })
    const changed: string[] = []
    el.addEventListener('change', e => changed.push((e.target as HTMLElement).id))
    expect(el.querySelector('#zip')!.getAttribute('autocomplete')).toBe('postal-code')
    expect(el.querySelector('#city')!.getAttribute('autocomplete')).toBe('address-level2')

    typeInto(input, 'hauptstr')
    await flush()
    await ac.select(1)
    expect(input.value).toBe('Hauptstraße 12')
    expect(el.querySelector<HTMLInputElement>('#city')!.value).toBe('Berlin')
    expect(el.querySelector<HTMLInputElement>('#zip')!.value).toBe('10827')
    expect(el.querySelector<HTMLSelectElement>('#country')!.value).toBe('DE')
    expect(changed).toContain('zip')
    // Filling the input it is attached to does not start another search.
    await flush()
    expect(ac.list.hidden).toBe(true)
    ac.destroy()
    expect(input.getAttribute('role')).toBeNull()
    expect(el.querySelector('.tsmap-ac-list')).toBeNull()
  })
})

describe('addressFields', () => {
  test('writes a US address number first', () => {
    expect(addressFields(US)).toEqual({ line1: '1600 Pennsylvania Avenue NW', line2: '', city: 'Washington', region: 'DC', postalCode: '20500', country: 'US' })
  })

  test('writes a German address number last', () => {
    expect(addressFields(DE)).toEqual({ line1: 'Hauptstraße 12', line2: '', city: 'Berlin', region: 'Berlin', postalCode: '10827', country: 'DE' })
  })

  test('fillAddress empties a field the result has nothing for', () => {
    const { el } = form()
    el.querySelector<HTMLInputElement>('#line2')!.value = 'Apt 4'
    fillAddress(US, { line2: '#line2', postalCode: '#zip' }, el)
    expect(el.querySelector<HTMLInputElement>('#line2')!.value).toBe('')
    expect(el.querySelector<HTMLInputElement>('#zip')!.value).toBe('20500')
  })
})

describe('ts-maps/autocomplete', () => {
  test('is a published subpath with its own styles', async () => {
    const manifest = await Bun.file(resolve(import.meta.dir, '../package.json')).json() as { exports: Record<string, any> }
    expect(manifest.exports['./autocomplete']?.bun).toBe('./src/core-map/autocomplete/index.ts')
    expect(await Bun.file(resolve(import.meta.dir, '..', manifest.exports['./autocomplete.css'])).exists()).toBe(true)
  })

  test('does not bundle the renderer', async () => {
    const result = await Bun.build({ entrypoints: [resolve(import.meta.dir, '../src/core-map/autocomplete/index.ts')], target: 'browser', format: 'esm' })
    expect(result.success).toBe(true)
    const code = await result.outputs[0]!.text()
    expect(code).not.toContain('getContext(')
    expect(code).not.toContain('WebGL')
    expect(code.length).toBeLessThan(40_000)
  })
})
