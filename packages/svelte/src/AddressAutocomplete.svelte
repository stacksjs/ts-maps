<script lang="ts">
  /**
   * Address autocomplete on a plain input, with no map: a checkout or
   * shipping form. A thin wrapper over `AddressAutocomplete` from
   * `ts-maps/autocomplete`.
   *
   * ```svelte
   * <AddressAutocomplete provider={geocoder} autofill={{ city: '#city' }} onSelect={({ result }) => save(result)} />
   * ```
   *
   * Every prop is followed as it changes. Events are callback props with the
   * names the other bindings use: `onResults`, `onSelect`, `onClear`,
   * `onError`. `bind:input` hands over the input element.
   */
  import type { AddressAutocompleteOptions } from 'ts-maps/autocomplete'
  import { onDestroy, onMount } from 'svelte'
  import { ADDRESS_AUTOCOMPLETE_EVENTS, AddressAutocomplete } from 'ts-maps/autocomplete'

  export let provider: AddressAutocompleteOptions['provider']
  export let value: string | undefined = undefined
  export let limit: number | undefined = undefined
  export let debounce: number | undefined = undefined
  export let minLength: number | undefined = undefined
  export let proximity: AddressAutocompleteOptions['proximity'] = undefined
  export let language: string | undefined = undefined
  export let countries: string[] | undefined = undefined
  export let bbox: [number, number, number, number] | undefined = undefined
  export let types: AddressAutocompleteOptions['types'] = undefined
  export let placeholder: string | undefined = undefined
  export let disabled: boolean | undefined = undefined
  export let name: string | undefined = undefined
  export let autofill: AddressAutocompleteOptions['autofill'] = undefined
  export let noResultsText: string | undefined = undefined
  export let errorText: string | undefined = undefined
  /** The input element, for `bind:input`. */
  export let input: HTMLInputElement | null = null

  /* eslint-disable no-unused-vars */
  export let onResults: ((e: any) => void) | undefined = undefined
  export let onSelect: ((e: any) => void) | undefined = undefined
  export let onClear: ((e: any) => void) | undefined = undefined
  export let onError: ((e: any) => void) | undefined = undefined
  /* eslint-enable no-unused-vars */

  let instance: AddressAutocomplete | null = null
  let unlisten: (() => void) | null = null

  // Read at the moment of the event, so a changed handler is honoured.
  const handler = (prop: string): ((e: any) => void) | undefined => ({
    onResults, onSelect, onClear, onError,
  } as Record<string, ((e: any) => void) | undefined>)[prop]

  const options = (): AddressAutocompleteOptions => ({ provider, value, limit, debounce, minLength, proximity, language, countries, bbox, types, placeholder, disabled, name, autofill, noResultsText, errorText })

  onMount(() => {
    if (!input) return
    instance = new AddressAutocomplete(input, options())
    unlisten = instance.listen((type, e) => handler(ADDRESS_AUTOCOMPLETE_EVENTS[type])?.(e))
  })

  // Every prop is followed; the core does nothing for one that has not changed.
  $: if (instance) instance.sync({ provider, value, limit, debounce, minLength, proximity, language, countries, bbox, types, placeholder, disabled, name, autofill, noResultsText, errorText })

  onDestroy(() => {
    unlisten?.()
    instance?.destroy()
    instance = null
  })
</script>

<input bind:this={input} type="text" />
