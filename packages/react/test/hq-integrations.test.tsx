import { expect, test } from 'bun:test'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { Map } from '../src'

test('config integrations receive the initial load through React', async () => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  let map: any
  try {
    const sent: any[] = []
    const integrations = {
      analyticshq: { site: 'test-site', url: 'https://example.test' },
      fetch: async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response() },
    }
    act(() => root.render(createElement(Map, { center: [0, 0], zoom: 2, integrations, onLoad: m => { map = m } })))
    await map.flushTelemetry()
    expect(sent.some(e => e.e === 'map.load' && e.s === 'test-site')).toBe(true)
  }
  finally { act(() => root.unmount()); host.remove() }
})
