import { expect, test } from 'bun:test'
import { flushSync, mount, unmount } from 'svelte'

test('config integrations receive the initial load through Svelte', async () => {
  const Map = (await import('../src/Map.svelte')).default
  const host = document.createElement('div')
  document.body.appendChild(host)
  let map: any
  const sent: any[] = []
  const integrations = {
    analyticshq: { site: 'test-site', url: 'https://example.test' },
    fetch: async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response() },
  }
  const app = mount(Map, { target: host, props: { center: [0, 0], zoom: 2, integrations, onLoad: (m: any) => { map = m } } })
  try {
    flushSync()
    await new Promise(resolve => setTimeout(resolve, 0))
    flushSync()
    await map.flushTelemetry()
    expect(sent.some(e => e.e === 'map.load' && e.s === 'test-site')).toBe(true)
  }
  finally { await unmount(app); host.remove() }
})
