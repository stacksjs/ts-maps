# Address autocomplete

Most address typeahead lives in a form, not on a map: checkout, signup, a shipping address. `ts-maps/autocomplete` attaches to a plain `<input>`, with no map on the page and no renderer in the bundle.

```html
<form>
  <label>Street address <input id="line1" name="line1"></label>
  <label>Apartment <input id="line2" name="line2"></label>
  <label>City <input id="city" name="city"></label>
  <label>State <input id="region" name="region"></label>
  <label>ZIP <input id="zip" name="zip"></label>
  <label>Country <select id="country">…</select></label>
</form>
```

```ts
import { AddressAutocomplete } from 'ts-maps/autocomplete'
import { MapsHQGeocoder } from 'ts-maps/services'
import 'ts-maps/autocomplete.css'

const ac = new AddressAutocomplete('#line1', {
  provider: new MapsHQGeocoder({ apiKey: 'mapshq_pk_…' }),
  countries: ['US'],
  autofill: { line1: '#line1', line2: '#line2', city: '#city', region: '#region', postalCode: '#zip', country: '#country' },
})

ac.on('select', ({ result }) => console.log(result.center, result.properties?.confidence))
```

Any geocoder works. One with `suggest`/`retrieve` (MapsHQ, or a chain holding one) is asked for light suggestions under one session token and retrieves only the address chosen; any other is asked to `search`, and a result is chosen without a second request. See [suggestions and sessions](./services.md#suggestions-and-sessions).

## Options

| Option | Default | |
| --- | --- | --- |
| `provider` | required | The geocoder. |
| `limit` | `5` | Suggestions listed. |
| `debounce` | `200` | Milliseconds of quiet before asking. |
| `minLength` | `3` | Shortest query worth asking. |
| `proximity` | — | `{ lat, lng }` to bias towards, or a function asked at each request. |
| `language`, `countries`, `bbox` | — | Passed to the provider. |
| `types` | all | Only list these place types, e.g. `['address']`. |
| `placeholder` | the input's | Placeholder text. |
| `noResultsText` | `No results` | Shown when nothing matches. |
| `errorText` | `Search is unavailable` | Shown when the provider fails. An error whose `retryAfter` is two seconds or less (a busy or rate-limited provider) is asked once more first. |
| `renderSuggestion` | text and second line | `(suggestion) => string \| Node` for a row. |
| `autofill` | — | Fields to fill from the chosen address: `line1`, `line2`, `city`, `region`, `postalCode`, `country`, each an element or a selector. |
| `typeahead` | the provider's | `false` asks only on Enter, for a provider whose policy forbids search as you type. |
| `sessionTimeout` | `120000` | Milliseconds without typing after which the session token is renewed. |

`setOptions(partial)` changes them later, `select(index)`, `clear()` and `destroy()` drive it from code.

## Events

`on(event, fn)` returns the way to stop listening:

- `results`: `{ query, suggestions }` each time suggestions arrive.
- `select`: `{ result, suggestion }`, with `result` always a full `GeocodingResult`.
- `clear`: the query was cleared.
- `error`: `{ query, error }`, e.g. a `MapsHQRateLimitError`.

## Keyboard, pointer and screen readers

The input becomes an ARIA combobox (`aria-autocomplete="list"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`) over a `listbox` of `option`s, with a polite live region for "no results" and errors. Arrow keys move through the suggestions, Enter chooses one without submitting the form, Tab chooses the highlighted one and moves on, and Escape closes the list. A tap or click chooses a row; leaving the field closes the list.

## Autofill

With `autofill`, choosing an address writes its parts into the form's own fields, in the order the country writes them: `1600 Pennsylvania Avenue NW` in the United States, `Hauptstraße 12` in Germany. Each mapped field gets the matching `autocomplete` attribute (`address-line1`, `address-level2`, `postal-code`, …) so browsers and password managers know it, and fires `input` and `change`, so framework form state hears the change. A field the address has nothing for is emptied. `country` is the ISO code, which suits a `<select>` of codes. `addressFields(result)` gives the same parts for your own code.

## Styling

`ts-maps/autocomplete.css` styles the list with CSS variables and needs no map CSS: `--tsmap-ac-bg`, `--tsmap-ac-fg`, `--tsmap-ac-muted`, `--tsmap-ac-border`, `--tsmap-ac-active`, `--tsmap-ac-radius`, `--tsmap-ac-shadow`, `--tsmap-ac-font` and `--tsmap-ac-z`. It follows the system's dark mode. The list is placed under the input without wrapping it, so the form's own layout is left alone; give the input's container `position: relative` if it is not positioned already.

## Your own UI

`AddressAutocompleteController` is the same behaviour with no DOM: state `{ query, suggestions, highlighted, loading, error, selected }`, methods `setQuery`, `highlight`, `move`, `select`, `submit`, `clear` and `destroy`, and `subscribe(fn)` for every change. It debounces, waits for `minLength`, aborts a request a newer keystroke supersedes, drops answers that arrive late, and keeps the session token. The geocoder control and every framework binding's `AddressAutocomplete` run on it.

```ts
import { AddressAutocompleteController } from 'ts-maps/autocomplete'

const controller = new AddressAutocompleteController({ provider })
controller.subscribe(state => render(state.suggestions, state.highlighted))
controller.setQuery('1600 penn')
await controller.select(0) // the full GeocodingResult
```
