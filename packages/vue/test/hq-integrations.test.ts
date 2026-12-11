import { expect, test } from 'bun:test'
import { createApp, h, nextTick } from 'vue'
import { Map } from '../src'

test('config integrations receive the initial load through Vue and Nuxt', async () => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  let map: any
  const sent: any[] = []
  const integrations = {
    analyticshq: { site: 'test-site', url: 'https://example.test' },
    fetch: async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response() },
  }
  const app = createApp({ render: () => h(Map, { center: [0, 0], zoom: 2, integrations, onLoadMap: (m: any) => { map = m } }) })
  try {
    app.mount(host)
    await nextTick()
    await map.flushTelemetry()
    expect(sent.some(e => e.e === 'map.load' && e.s === 'test-site')).toBe(true)
  }
  finally { app.unmount(); host.remove() }
})
