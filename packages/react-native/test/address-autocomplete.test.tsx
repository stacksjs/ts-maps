import { afterEach, describe, expect, test } from 'bun:test'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { PARITY_RESULT, parityCallbacks, parityProps, parityProvider } from '../../ts-maps/test/helpers/autocomplete-parity'
import { AddressAutocomplete } from '../src'

const roots: Array<{ root: ReturnType<typeof createRoot>, host: HTMLElement }> = []
afterEach(() => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
})

const flush = (): Promise<void> => act(async () => { await new Promise(r => setTimeout(r, 0)) })

function type(input: HTMLInputElement, text: string): void {
  act(() => (input as any).changeText(text))
}

describe('@ts-maps/react-native AddressAutocomplete', () => {
  test('a TextInput and a list on the headless controller, with no WebView', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    roots.push({ root, host })
    const { calls, handlers } = parityCallbacks('on')
    const filled: any[] = []
    const props = { ...parityProps(), autofill: (fields: any) => filled.push(fields) }
    act(() => root.render(createElement(AddressAutocomplete, { ...(props as any), ...handlers })))
    expect(host.querySelector('[data-testid="webview"]')).toBeNull()
    const input = host.querySelector('input')!
    expect(input.value).toBe('1600 Penn')
    expect(input.placeholder).toBe('Street address')
    expect(input.id).toBe('line1')

    type(input, '1600 penn')
    await flush()
    expect(calls.results).toHaveLength(1)
    expect(calls.results[0].suggestions[0].id).toBe('p1')
    const rows = host.querySelectorAll('[data-rn="Pressable"]')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.textContent).toBe('1600 Pennsylvania Avenue NWWashington, DC')

    act(() => (rows[0] as HTMLElement).click())
    await flush()
    expect(calls.select[0].result).toBe(PARITY_RESULT)
    expect(input.value).toBe(PARITY_RESULT.text)
    expect(filled[0]).toMatchObject({ line1: '1600 Pennsylvania Avenue NW', city: 'Washington', postalCode: '20500', country: 'US' })

    type(input, '')
    expect(calls.clear).toHaveLength(1)

    type(input, 'fail now')
    await flush()
    expect(calls.error[0].error.message).toBe('parity provider failed')
    expect(host.textContent).toContain('Broken')

    act(() => root.render(createElement(AddressAutocomplete, { ...(props as any), ...handlers, value: 'Hauptstr', disabled: true })))
    expect(input.value).toBe('Hauptstr')
    expect(input.disabled).toBe(true)
  })

  test('says when nothing is found', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    roots.push({ root, host })
    const provider = { ...parityProvider(), suggest: async () => [] }
    act(() => root.render(createElement(AddressAutocomplete, { provider, debounce: 0, noResultsText: 'Nothing' })))
    type(host.querySelector('input')!, 'nowhere')
    await flush()
    expect(host.textContent).toContain('Nothing')
  })
})
