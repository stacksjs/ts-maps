// The shared parity matrix for every binding's AddressAutocomplete: one set
// of props, given to each binding, must reach the core instance unchanged,
// and each core event must reach the binding's callback with its payload.

import type { GeocoderProvider, GeocodingResult, GeocodingSuggestion } from '../../src/core-map/services/types'
import { ADDRESS_AUTOCOMPLETE_EVENTS, ADDRESS_AUTOCOMPLETE_PROPS, AddressAutocomplete } from '../../src/core-map/autocomplete'

export const PARITY_RESULT: GeocodingResult = {
  text: '1600 Pennsylvania Avenue NW, Washington, DC 20500',
  center: { lat: 38.8977, lng: -77.0365 },
  placeType: 'address',
  properties: { housenumber: '1600', street: 'Pennsylvania Avenue NW', city: 'Washington', postcode: '20500', country_code: 'us' },
}

/** A suggest/retrieve provider answering at once; "fail" in a query makes it fail. */
export function parityProvider(): GeocoderProvider {
  return {
    name: 'parity',
    search: async () => [],
    reverse: async () => [],
    suggest: async (query: string): Promise<GeocodingSuggestion[]> => {
      if (query.includes('fail'))
        throw new Error('parity provider failed')
      return [{ id: 'p1', text: '1600 Pennsylvania Avenue NW', secondaryText: 'Washington, DC' }]
    },
    retrieve: async () => PARITY_RESULT,
  }
}

/** One value for every prop of the contract. */
export function parityProps(provider: GeocoderProvider = parityProvider()): Record<typeof ADDRESS_AUTOCOMPLETE_PROPS[number], unknown> {
  return {
    provider,
    value: '1600 Penn',
    limit: 4,
    debounce: 0,
    minLength: 2,
    proximity: { lat: 38.9, lng: -77 },
    language: 'en',
    countries: ['US'],
    bbox: [-78, 38, -76, 40],
    types: ['address'],
    placeholder: 'Street address',
    disabled: false,
    name: 'line1',
    autofill: { city: '#parity-city' },
    noResultsText: 'Nothing',
    errorText: 'Broken',
  }
}

export interface ParityCalls {
  results: any[]
  select: any[]
  clear: any[]
  error: any[]
}

/** Callbacks named as each binding names them, recording what they hear. */
export function parityCallbacks(naming: 'on' | 'emit' = 'on'): { calls: ParityCalls, handlers: Record<string, (e: any) => void> } {
  const calls: ParityCalls = { results: [], select: [], clear: [], error: [] }
  const handlers: Record<string, (e: any) => void> = {}
  for (const [event, prop] of Object.entries(ADDRESS_AUTOCOMPLETE_EVENTS))
    handlers[naming === 'on' ? prop : event] = (e: any) => calls[event as keyof ParityCalls].push(e)
  return { calls, handlers }
}

/** Throws unless every prop reached the core instance on `input`. */
export function expectForwarded(input: HTMLInputElement | null | undefined, props: Record<string, unknown>): AddressAutocomplete {
  if (!input)
    throw new Error('no input rendered')
  const instance = AddressAutocomplete.for(input)
  if (!instance)
    throw new Error('no AddressAutocomplete attached to the input')
  for (const key of ADDRESS_AUTOCOMPLETE_PROPS) {
    if (key === 'value') {
      if (input.value !== props.value)
        throw new Error(`value: input has "${input.value}", want "${String(props.value)}"`)
      continue
    }
    if (key === 'disabled' || key === 'name') {
      if ((input as any)[key] !== props[key])
        throw new Error(`${key}: input has ${String((input as any)[key])}`)
      continue
    }
    if ((instance.options as unknown as Record<string, unknown>)[key] !== props[key])
      throw new Error(`${key} did not reach the core: ${JSON.stringify((instance.options as unknown as Record<string, unknown>)[key])}`)
  }
  return instance
}

const flush = (): Promise<void> => new Promise(r => setTimeout(r, 0))

/** Drive every event through the core instance and check each callback heard it once, with its payload. */
export async function expectEvents(instance: AddressAutocomplete, calls: ParityCalls): Promise<void> {
  const input = instance.input
  input.value = '1600 penn'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await flush()
  if (calls.results.length !== 1 || calls.results[0].query !== '1600 penn' || calls.results[0].suggestions?.[0]?.id !== 'p1')
    throw new Error(`results: heard ${JSON.stringify(calls.results)}`)
  await instance.select(0)
  if (calls.select.length !== 1 || calls.select[0].result !== PARITY_RESULT)
    throw new Error(`select: heard ${JSON.stringify(calls.select)}`)
  instance.clear()
  if (calls.clear.length !== 1)
    throw new Error(`clear: heard ${calls.clear.length}`)
  input.value = 'fail now'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await flush()
  if (calls.error.length !== 1 || calls.error[0].error?.message !== 'parity provider failed')
    throw new Error(`error: heard ${JSON.stringify(calls.error)}`)
}
