import { expect, test } from 'bun:test'
import { render } from 'solid-js/web'
import { Map } from '../src'

test('config integrations receive the initial load through Solid', async () => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  let map: any
  const sent: any[] = []
  const integrations = {
    analyticshq: { site: 'test-site', url: 'https://example.test' },
    fetch: async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response() },
  }
  const dispose = render(() => <Map center={[0, 0]} zoom={2} integrations={integrations} onLoad={m => { map = m }} />, host)
  try {
    await new Promise(resolve => setTimeout(resolve, 0))
    await map.flushTelemetry()
    expect(sent.some(e => e.e === 'map.load' && e.s === 'test-site')).toBe(true)
  }
  finally { dispose(); host.remove() }
})
