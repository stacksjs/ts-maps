import type { ReactElement } from 'react'
import type { AddressAutocompleteControllerOptions, AddressAutocompleteState, AddressFields } from 'ts-maps/autocomplete'
import { createElement, useEffect, useRef, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { ADDRESS_AUTOCOMPLETE_EVENTS, AddressAutocompleteController, addressFields } from 'ts-maps/autocomplete'

/* eslint-disable no-unused-vars */
export interface AddressAutocompleteProps {
  provider: AddressAutocompleteControllerOptions['provider']
  /** The text in the field; a new value replaces it without searching. */
  value?: string
  limit?: number
  debounce?: number
  minLength?: number
  proximity?: AddressAutocompleteControllerOptions['proximity']
  language?: string
  countries?: string[]
  bbox?: [number, number, number, number]
  types?: AddressAutocompleteControllerOptions['types']
  placeholder?: string
  disabled?: boolean
  /** The field's `nativeID`. */
  name?: string
  /**
   * There are no sibling form fields to write into natively: this is handed
   * the chosen address's parts (`line1`, `line2`, `city`, `region`,
   * `postalCode`, `country`) to put in your own state.
   */
  autofill?: (fields: AddressFields) => void
  noResultsText?: string
  errorText?: string
  /** Suggestions arrived: `{ query, suggestions }`. */
  onResults?: (e: any) => void
  /** An address was chosen: `{ result, suggestion }`. */
  onSelect?: (e: any) => void
  onClear?: (e: any) => void
  /** The provider failed: `{ query, error }`. */
  onError?: (e: any) => void
  /** Styles for the container, the field, a row and the status line. */
  style?: unknown
  inputStyle?: unknown
  rowStyle?: unknown
  statusStyle?: unknown
}
/* eslint-enable no-unused-vars */

const CONTROLLER_KEYS = ['provider', 'limit', 'debounce', 'minLength', 'proximity', 'language', 'countries', 'bbox', 'types'] as const

function controllerOptions(props: AddressAutocompleteProps): AddressAutocompleteControllerOptions {
  const out: Record<string, unknown> = {}
  for (const key of CONTROLLER_KEYS) {
    if (props[key] !== undefined)
      out[key] = props[key]
  }
  return out as unknown as AddressAutocompleteControllerOptions
}

/**
 * Native address autocomplete: a `TextInput` and a list, on the same
 * headless controller as every other binding, with no WebView. Typing,
 * debouncing, aborting and sessions are the controller's.
 *
 * ```tsx
 * <AddressAutocomplete provider={geocoder} autofill={fields => setAddress(fields)} onSelect={({ result }) => setPin(result.center)} />
 * ```
 */
export function AddressAutocomplete(props: AddressAutocompleteProps): ReactElement {
  const latest = useRef(props)
  latest.current = props
  const controllerRef = useRef<AddressAutocompleteController | null>(null)
  controllerRef.current ??= new AddressAutocompleteController(controllerOptions(props))
  const controller = controllerRef.current
  const [state, setState] = useState<AddressAutocompleteState>(controller.state)
  const [text, setText] = useState(props.value ?? '')
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    const stops = [
      controller.subscribe(setState),
      ...(Object.keys(ADDRESS_AUTOCOMPLETE_EVENTS) as Array<keyof typeof ADDRESS_AUTOCOMPLETE_EVENTS>).map(type =>
        controller.on(type, (e: any) => {
          if (type === 'results')
            setStatus(e.suggestions.length ? null : (latest.current.noResultsText ?? 'No results'))
          else if (type === 'error')
            setStatus(latest.current.errorText ?? 'Search is unavailable')
          else if (type === 'select') {
            setText(e.result.text)
            setStatus(null)
            latest.current.autofill?.(addressFields(e.result))
          }
          ;(latest.current as any)[ADDRESS_AUTOCOMPLETE_EVENTS[type]]?.(e)
        })),
    ]
    return () => {
      stops.forEach(stop => stop())
      controller.cancel()
    }
  }, [controller])

  useEffect(() => () => controller.destroy(), [controller])

  // Every option is followed from the next request on.
  useEffect(() => {
    controller.setOptions(controllerOptions(props))
  })

  // A new value replaces the text without searching.
  useEffect(() => {
    if (props.value !== undefined)
      setText(props.value)
  }, [props.value])

  const onChangeText = (next: string): void => {
    setText(next)
    if (!next)
      controller.clear()
    else
      controller.setQuery(next)
  }

  return createElement(View, { style: props.style as any }, [
    createElement(TextInput as any, {
      key: 'input',
      value: text,
      onChangeText,
      placeholder: props.placeholder,
      editable: !props.disabled,
      nativeID: props.name,
      autoCorrect: false,
      autoComplete: 'street-address',
      accessibilityRole: 'search',
      style: props.inputStyle,
    }),
    ...state.suggestions.map((s, index) => createElement(Pressable as any, {
      key: `row-${s.id}-${index}`,
      accessibilityRole: 'button',
      accessibilityState: { selected: index === state.highlighted },
      onPress: () => void controller.select(index),
      style: props.rowStyle,
    }, [
      createElement(Text, { key: 'text' }, s.text),
      s.secondaryText ? createElement(Text, { key: 'secondary' }, s.secondaryText) : null,
    ])),
    status ? createElement(Text, { key: 'status', accessibilityLiveRegion: 'polite', style: props.statusStyle as any }, status) : null,
  ])
}
