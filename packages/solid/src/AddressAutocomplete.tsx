import type { JSX } from 'solid-js'
import type { AddressAutocompleteOptions } from 'ts-maps/autocomplete'
import { createEffect, onCleanup, onMount } from 'solid-js'
import { ADDRESS_AUTOCOMPLETE_EVENTS, AddressAutocomplete as AddressAutocompleteInstance } from 'ts-maps/autocomplete'

/* eslint-disable no-unused-vars */
export interface AddressAutocompleteProps {
  provider: AddressAutocompleteOptions['provider']
  /** The text in the input; a new value replaces it without searching. */
  value?: string
  limit?: number
  debounce?: number
  minLength?: number
  proximity?: AddressAutocompleteOptions['proximity']
  language?: string
  countries?: string[]
  bbox?: [number, number, number, number]
  types?: AddressAutocompleteOptions['types']
  placeholder?: string
  disabled?: boolean
  name?: string
  /** Fields of the form to fill from the chosen address, by element or selector. */
  autofill?: AddressAutocompleteOptions['autofill']
  noResultsText?: string
  errorText?: string
  /** Suggestions arrived: `{ query, suggestions }`. */
  onResults?: (e: any) => void
  /** An address was chosen: `{ result, suggestion }`. */
  onSelect?: (e: any) => void
  onClear?: (e: any) => void
  /** The provider failed: `{ query, error }`. */
  onError?: (e: any) => void
  /** The input element. */
  ref?: (input: HTMLInputElement) => void
}
/* eslint-enable no-unused-vars */

/**
 * Address autocomplete on a plain input, with no map: a checkout or
 * shipping form. A thin wrapper over `AddressAutocomplete` from
 * `ts-maps/autocomplete`; every prop is followed as it changes.
 *
 * ```tsx
 * <AddressAutocomplete provider={geocoder} autofill={{ city: '#city' }} onSelect={({ result }) => save(result)} />
 * ```
 */
export function AddressAutocomplete(props: AddressAutocompleteProps): JSX.Element {
  let input!: HTMLInputElement
  let instance: AddressAutocompleteInstance | null = null
  const options = (): AddressAutocompleteOptions => ({
    provider: props.provider,
    value: props.value,
    limit: props.limit,
    debounce: props.debounce,
    minLength: props.minLength,
    proximity: props.proximity,
    language: props.language,
    countries: props.countries,
    bbox: props.bbox,
    types: props.types,
    placeholder: props.placeholder,
    disabled: props.disabled,
    name: props.name,
    autofill: props.autofill,
    noResultsText: props.noResultsText,
    errorText: props.errorText,
  })

  onMount(() => {
    instance = new AddressAutocompleteInstance(input, options())
    const unlisten = instance.listen((type, e) => (props as any)[ADDRESS_AUTOCOMPLETE_EVENTS[type]]?.(e))
    onCleanup(() => {
      unlisten()
      instance?.destroy()
      instance = null
    })
  })

  // Every prop is followed; the core does nothing for one that has not changed.
  createEffect(() => {
    const next = options()
    instance?.sync(next)
  })

  return (
    <input
      ref={(el: HTMLInputElement) => {
        input = el
        props.ref?.(el)
      }}
      type="text"
    />
  )
}
