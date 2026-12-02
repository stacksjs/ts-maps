import { describe, expect, test } from 'bun:test'
import { createApp, h, nextTick, ref } from 'vue'
import { expectEvents, expectForwarded, parityCallbacks, parityProps } from '../../ts-maps/test/helpers/autocomplete-parity'
import { AddressAutocomplete } from '../src'

const settle = async (): Promise<void> => {
  await nextTick()
  await new Promise(r => setTimeout(r, 0))
  await nextTick()
}

describe('@ts-maps/vue TsAddressAutocomplete', () => {
  test('forwards every prop, emits every event, and needs no map', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const props = ref<Record<string, unknown>>(parityProps())
    const { calls, handlers } = parityCallbacks('on')
    const app = createApp({ render: () => h(AddressAutocomplete as any, { ...props.value, ...handlers }) })
    app.mount(host)
    await settle()
    expect(AddressAutocomplete.name).toBe('TsAddressAutocomplete')
    const instance = expectForwarded(host.querySelector('input'), props.value)

    props.value = { ...props.value, placeholder: 'Ship to', limit: 2, value: 'Hauptstr' }
    await settle()
    expectForwarded(host.querySelector('input'), props.value)

    await expectEvents(instance, calls)
    app.unmount()
    host.remove()
  })

  test('v-model is the text', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const text = ref('start')
    const props = parityProps()
    delete (props as any).value
    const app = createApp({
      render: () => h(AddressAutocomplete as any, { ...props, 'modelValue': text.value, 'onUpdate:modelValue': (v: string) => { text.value = v } }),
    })
    app.mount(host)
    await settle()
    const input = host.querySelector('input')!
    expect(input.value).toBe('start')
    input.value = 'typed'
    input.dispatchEvent(new Event('input'))
    expect(text.value).toBe('typed')
    text.value = 'set from outside'
    await settle()
    expect(input.value).toBe('set from outside')
    app.unmount()
    host.remove()
  })
})
