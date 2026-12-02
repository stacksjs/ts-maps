import { describe, expect, test } from 'bun:test'
import { flushSync, mount, unmount } from 'svelte'
import { expectEvents, expectForwarded, parityCallbacks, parityProps } from '../../ts-maps/test/helpers/autocomplete-parity'

const settle = async (): Promise<void> => {
  flushSync()
  await new Promise(r => setTimeout(r, 0))
  flushSync()
}

describe('@ts-maps/svelte AddressAutocomplete', () => {
  test('forwards every prop, emits every event, and needs no map', async () => {
    const { AddressAutocomplete } = await import('../src')
    expect(AddressAutocomplete).toBeDefined()
    const Fixture = (await import('./fixtures/WithAddressAutocomplete.svelte')).default
    const el = document.createElement('div')
    document.body.appendChild(el)
    const props = parityProps()
    const { calls, handlers } = parityCallbacks('on')
    const app = mount(Fixture, { target: el, props: { props: { ...props, ...handlers } } }) as any
    await settle()
    const instance = expectForwarded(el.querySelector('input'), props)

    const next = { ...props, placeholder: 'Ship to', limit: 2, value: 'Hauptstr' }
    app.set({ ...next, ...handlers })
    await settle()
    expectForwarded(el.querySelector('input'), next)

    await expectEvents(instance, calls)
    unmount(app)
    flushSync()
    el.remove()
  })
})
