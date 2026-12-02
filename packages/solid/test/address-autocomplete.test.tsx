import { describe, expect, test } from 'bun:test'
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { expectEvents, expectForwarded, parityCallbacks, parityProps } from '../../ts-maps/test/helpers/autocomplete-parity'
import { AddressAutocomplete } from '../src'

const settle = (): Promise<void> => new Promise(r => setTimeout(r, 0))

describe('@ts-maps/solid AddressAutocomplete', () => {
  test('forwards every prop, emits every event, and needs no map', async () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const [props, setProps] = createSignal<Record<string, any>>(parityProps())
    const { calls, handlers } = parityCallbacks('on')
    let ref: HTMLInputElement | undefined
    const dispose = render(() => <AddressAutocomplete {...(props() as any)} {...handlers} ref={(i: HTMLInputElement) => { ref = i }} />, el)
    await settle()
    expect(ref?.tagName).toBe('INPUT')
    expectForwarded(el.querySelector('input'), props())
    const next = { ...props(), placeholder: 'Ship to', limit: 2, value: 'Hauptstr' }
    setProps(next)
    await settle()
    const instance = expectForwarded(el.querySelector('input'), next)
    await expectEvents(instance, calls)
    dispose()
    el.remove()
  })
})
