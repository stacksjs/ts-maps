// ts-maps/autocomplete — address autocomplete with no map: a headless
// controller for any UI, and a DOM implementation for a plain <input>.
// Pulls in no renderer. Styles: `ts-maps/autocomplete.css`.

export { ADDRESS_AUTOCOMPLETE_PROPS, AddressAutocomplete } from './AddressAutocomplete'
export type { AddressAutocompleteOptions, AddressAutocompleteProp } from './AddressAutocomplete'
export { addressFields, AUTOFILL_TOKENS, fillAddress, markAutofillFields } from './autofill'
export type { AddressField, AddressFields, AutofillMapping } from './autofill'
export { ADDRESS_AUTOCOMPLETE_EVENTS, AddressAutocompleteController } from './controller'
export type {
  AddressAutocompleteControllerOptions,
  AddressAutocompleteEvent,
  AddressAutocompleteEvents,
  AddressAutocompleteState,
  AutocompleteSuggestion,
} from './controller'
