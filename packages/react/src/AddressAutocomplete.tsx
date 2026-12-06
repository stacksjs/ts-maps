import type { CSSProperties, ForwardedRef, ReactElement } from 'react'
import type { AddressAutocompleteOptions } from 'ts-maps/autocomplete'
import { createElement, forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { ADDRESS_AUTOCOMPLETE_EVENTS, AddressAutocomplete as AddressAutocompleteInstance } from 'ts-maps/autocomplete'

/* eslint-disable no-unused-vars */
export interface AddressAutocompleteEventProps {
  /** Suggestions arrived: `{ query, suggestions }`. */
  onResults?: (e: any) => void
  /** An address was chosen: `{ result, suggestion }`, `result` a full `GeocodingResult`. */
  onSelect?: (e: any) => void
  /** The query was cleared. */
  onClear?: (e: any) => void
  /** The provider failed: `{ query, error }`. */
  onError?: (e: any) => void
}
/* eslint-enable no-unused-vars */

export interface AddressAutocompleteProps extends AddressAutocompleteEventProps {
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
  /** A class and styles for the input. */
  className?: string
  style?: CSSProperties
  id?: string
}

const OPTION_KEYS = ['provider', 'value', 'limit', 'debounce', 'minLength', 'proximity', 'language', 'countries', 'bbox', 'types', 'placeholder', 'disabled', 'name', 'autofill', 'noResultsText', 'errorText'] as const

function optionsOf(props: AddressAutocompleteProps): AddressAutocompleteOptions {
  const out: Record<string, unknown> = {}
  for (const key of OPTION_KEYS)
    out[key] = props[key]
  return out as unknown as AddressAutocompleteOptions
}

function AddressAutocompleteImpl(props: AddressAutocompleteProps, ref: ForwardedRef<HTMLInputElement | null>): ReactElement {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const instance = useRef<AddressAutocompleteInstance | null>(null)
  const latest = useRef(props)
  latest.current = props
  useImperativeHandle(ref, () => inputRef.current as HTMLInputElement, [])

  const mountedRef = useRef(false)

  useEffect(() => {
    if (!inputRef.current)
      return
    const ac = new AddressAutocompleteInstance(inputRef.current, optionsOf(latest.current))
    const stop = ac.listen((type, e) => (latest.current as any)[ADDRESS_AUTOCOMPLETE_EVENTS[type]]?.(e))
    instance.current = ac
    mountedRef.current = true
    return () => {
      stop()
      ac.destroy()
      instance.current = null
      mountedRef.current = false
    }
  }, [])

  // Sync only when autocomplete option props actually change (skipping
  // renders caused solely by parent state or inline event callbacks).
  useEffect(() => {
    if (!mountedRef.current)
      return
    instance.current?.sync(optionsOf(props))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    props.provider,
    props.value,
    props.limit,
    props.debounce,
    props.minLength,
    props.proximity,
    props.language,
    props.countries,
    props.bbox,
    props.types,
    props.placeholder,
    props.disabled,
    props.name,
    props.autofill,
    props.noResultsText,
    props.errorText,
  ])

  return createElement('input', { ref: inputRef, type: 'text', id: props.id, className: props.className, style: props.style })
}

/**
 * Address autocomplete on a plain input, with no map: a checkout or
 * shipping form. A thin wrapper over `AddressAutocomplete` from
 * `ts-maps/autocomplete`; the ref is the input.
 *
 * ```tsx
 * <AddressAutocomplete provider={geocoder} autofill={{ city: '#city', postalCode: '#zip' }} onSelect={({ result }) => save(result)} />
 * ```
 */
export const AddressAutocomplete: ReturnType<typeof forwardRef<HTMLInputElement | null, AddressAutocompleteProps>> = forwardRef(AddressAutocompleteImpl)
