import { afterEach, describe, expect, test } from 'bun:test'
import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { expectEvents, expectForwarded, parityCallbacks, parityProps } from '../../ts-maps/test/helpers/autocomplete-parity'
import { AddressAutocomplete } from '../src'

const roots: Array<{ root: ReturnType<typeof createRoot>, host: HTMLElement }> = []
afterEach(() => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
})

describe('@ts-maps/react AddressAutocomplete', () => {
  test('forwards every prop, emits every event, and needs no map', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    roots.push({ root, host })
    const props = parityProps()
    const { calls, handlers } = parityCallbacks('on')
    const ref = createRef<HTMLInputElement>()
    act(() => root.render(createElement(AddressAutocomplete as any, { ...props, ...handlers, ref })))
    expect(ref.current?.tagName).toBe('INPUT')
    const instance = expectForwarded(host.querySelector('input'), props)
    expect(host.querySelector('.tsmap-map')).toBeNull()

    const next = { ...props, placeholder: 'Ship to', limit: 2, value: 'Hauptstr' }
    act(() => root.render(createElement(AddressAutocomplete as any, { ...next, ...handlers, ref })))
    expectForwarded(host.querySelector('input'), next)

    await act(async () => expectEvents(instance, calls))
  })
})
