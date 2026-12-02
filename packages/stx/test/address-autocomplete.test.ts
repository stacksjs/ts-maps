import { describe, expect, test } from 'bun:test'
import { AddressAutocomplete } from 'ts-maps/autocomplete'
import { MapsHQGeocoder, PhotonGeocoder } from 'ts-maps/services'
import { expectEvents, expectForwarded, parityProps } from '../../ts-maps/test/helpers/autocomplete-parity'
import { addressAutocompleteOptionsFrom, mountAddressAutocompletes } from '../src'

describe('<AddressAutocomplete>', () => {
  test('the component declares every prop of the contract', async () => {
    const source = await Bun.file(new URL('../src/AddressAutocomplete.stx', import.meta.url)).text()
    for (const prop of ['provider', 'value', 'limit', 'debounce', 'minLength', 'proximity', 'language', 'countries', 'bbox', 'types', 'placeholder', 'disabled', 'name', 'autofill', 'noResultsText', 'errorText'])
      expect(source).toContain(`${prop}: $props.${prop}`)
  })

  test('a named provider is made from its spec, Photon by default', () => {
    expect(addressAutocompleteOptionsFrom({}).provider).toBeInstanceOf(PhotonGeocoder)
    expect(addressAutocompleteOptionsFrom({ provider: { provider: 'mapshq', apiKey: 'k' } }).provider).toBeInstanceOf(MapsHQGeocoder)
  })

  test('attaches every input, outside any map, forwards every prop and bubbles every event', async () => {
    const page = document.createElement('div')
    const props = parityProps()
    const data = { ...props }
    delete (data as any).provider
    page.innerHTML = `<input data-ts-address-autocomplete data-options='${JSON.stringify(data)}'><input data-ts-address-autocomplete data-options='{"provider":"photon"}'>`
    document.body.appendChild(page)
    const heard: Record<string, any[]> = { results: [], select: [], clear: [], error: [] }
    for (const type of Object.keys(heard))
      page.addEventListener(`autocomplete:${type}`, e => heard[type]!.push((e as CustomEvent).detail))
    let ready = 0
    page.addEventListener('autocomplete:ready', () => ready++)
    const stop = mountAddressAutocompletes(page)
    expect(ready).toBe(2)
    expect(mountAddressAutocompletes(page)).toBeInstanceOf(Function)
    expect(ready).toBe(2)

    const input = page.querySelector('input')!
    const instance = AddressAutocomplete.for(input)!
    instance.setOptions({ provider: props.provider as any })
    const expected = { ...props, autofill: instance.options.autofill, proximity: instance.options.proximity, countries: instance.options.countries, bbox: instance.options.bbox, types: instance.options.types }
    expectForwarded(input, expected)
    expect(instance.options.countries).toEqual(props.countries as string[])
    await expectEvents(instance, heard as any)

    stop()
    expect(AddressAutocomplete.for(input)).toBeUndefined()
    page.remove()
  })
})
