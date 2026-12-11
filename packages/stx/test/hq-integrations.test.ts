import { expect, test } from 'bun:test'
import { Map } from 'ts-maps'
import { mapOptionsFrom } from '../src/runtime'

test('serialized HQ config reaches the STX map before initial load', async () => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const props = JSON.parse(JSON.stringify({ integrations: { bughq: { key: 'public-test-key' }, sampleRate: 0 } }))
  const messages: string[] = []
  // Use a local transport after deserialization; no service receives test data.
  const options = mapOptionsFrom(props)
  const map = new Map(host, { ...options, integrations: { ...props.integrations, fetch: async (_url: string, init: RequestInit) => {
    messages.push(JSON.parse(String(init.body)).message)
    return new Response()
  } } })
  try {
    expect(options.integrations).toEqual(props.integrations)
    map.fire('error', { error: new Error('STX failure') })
    await map.flushTelemetry()
    expect(messages).toEqual(['STX failure'])
    expect(mapOptionsFrom({ integrations: false }).integrations).toBe(false)
    expect(mapOptionsFrom({}).integrations).toBeUndefined()
  }
  finally { map.remove(); host.remove() }
})
