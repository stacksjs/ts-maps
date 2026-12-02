import type { AddressAutocompleteOptions } from 'ts-maps/autocomplete'
import type { PropType } from 'vue'
import { ADDRESS_AUTOCOMPLETE_EVENTS, AddressAutocomplete as AddressAutocompleteInstance } from 'ts-maps/autocomplete'
import { defineComponent, h, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'

/**
 * Address autocomplete on a plain input, with no map: a checkout or
 * shipping form. A thin wrapper over `AddressAutocomplete` from
 * `ts-maps/autocomplete`.
 *
 * ```vue
 * <TsAddressAutocomplete v-model="line1" :provider="geocoder" :autofill="{ city: '#city' }" @select="({ result }) => save(result)" />
 * ```
 *
 * Events carry the core names: `results`, `select`, `clear`, `error`.
 * `v-model` is the input's text (`value` works too).
 */
export const AddressAutocomplete = defineComponent({
  name: 'TsAddressAutocomplete',
  props: {
    provider: { type: Object as PropType<AddressAutocompleteOptions['provider']>, required: true },
    value: { type: String, default: undefined },
    modelValue: { type: String, default: undefined },
    limit: { type: Number, default: undefined },
    debounce: { type: Number, default: undefined },
    minLength: { type: Number, default: undefined },
    proximity: { type: [Object, Function] as PropType<AddressAutocompleteOptions['proximity']>, default: undefined },
    language: { type: String, default: undefined },
    countries: { type: Array as PropType<string[]>, default: undefined },
    bbox: { type: Array as unknown as PropType<[number, number, number, number]>, default: undefined },
    types: { type: Array as PropType<AddressAutocompleteOptions['types']>, default: undefined },
    placeholder: { type: String, default: undefined },
    disabled: { type: Boolean, default: undefined },
    name: { type: String, default: undefined },
    autofill: { type: Object as PropType<AddressAutocompleteOptions['autofill']>, default: undefined },
    noResultsText: { type: String, default: undefined },
    errorText: { type: String, default: undefined },
  },
  emits: [...Object.keys(ADDRESS_AUTOCOMPLETE_EVENTS), 'update:modelValue'],
  setup(props, { emit, expose }) {
    const inputRef = shallowRef<HTMLInputElement | null>(null)
    let instance: AddressAutocompleteInstance | null = null
    let unlisten: (() => void) | null = null
    const options = (): AddressAutocompleteOptions => ({
      provider: props.provider,
      value: props.value ?? props.modelValue,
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
    const onInput = (): void => emit('update:modelValue', inputRef.value?.value ?? '')

    onMounted(() => {
      if (!inputRef.value)
        return
      instance = new AddressAutocompleteInstance(inputRef.value, options())
      unlisten = instance.listen((type, e) => {
        emit(type, e)
        if (type === 'select' || type === 'clear')
          onInput()
      })
    })
    watch(options, next => instance?.sync(next))
    onBeforeUnmount(() => {
      unlisten?.()
      instance?.destroy()
      instance = null
    })
    expose({ input: inputRef })
    return () => h('input', { ref: inputRef, type: 'text', onInput })
  },
})
