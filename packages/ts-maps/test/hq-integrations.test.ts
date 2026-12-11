import { afterEach, describe, expect, test } from 'bun:test'
import { defineMapConfig, Layer, Map, tileLayer } from '../src'

const maps: Map[] = []
afterEach(() => { for (const map of maps.splice(0)) map.remove() })

describe('HQ integrations', () => {
  test('configuration captures map errors using the BugHQ wire contract', async () => {
    const requests: Array<{ url: string, body: any }> = []
    const container = document.createElement('div')
    document.body.appendChild(container)
    const map = new Map(container, defineMapConfig({
      integrations: {
        bughq: { key: 'public-test-key' },
        fetch: async (url, init) => {
          requests.push({ url: String(url), body: JSON.parse(String(init?.body)) })
          return new Response(null, { status: 204 })
        },
      },
    }))
    maps.push(map)
    map.fire('error', { error: new TypeError('Tile decoder failed') })
    await map.flushTelemetry()
    expect(requests).toHaveLength(1)
    expect(requests[0].url).toBe('https://bughq.org/errors')
    expect(requests[0].body).toMatchObject({ key: 'public-test-key', type: 'TypeError', message: 'Tile decoder failed', level: 'error' })
  })

  test('initial load reaches analytics and logs without exporting map coordinates or page secrets', async () => {
    const requests: Array<{ url: string, init: RequestInit, body: any }> = []
    const container = document.createElement('div')
    document.body.appendChild(container)
    const map = new Map(container, defineMapConfig({
      center: [14.5995, 120.9842], zoom: 9,
      integrations: {
        analyticshq: { site: 'test-site', url: 'https://example.test/private?token=secret#address' },
        loghq: { key: 'log-key', host: 'https://logs.example.test' },
        environment: 'test', release: 'test-release',
        fetch: async (url, init) => {
          requests.push({ url: String(url), init: init!, body: JSON.parse(String(init?.body)) })
          return new Response(null, { status: 204 })
        },
      },
    }))
    maps.push(map)
    await map.flushTelemetry()
    const analytics = requests.find(r => r.body.e === 'map.load')!
    expect(analytics.body).toMatchObject({ s: 'test-site', u: 'https://example.test', r: '', environment: 'test' })
    expect(analytics.body.p.duration_ms).toBeGreaterThanOrEqual(0)
    const log = requests.find(r => r.url === 'https://logs.example.test/logs')!
    expect(log.init.headers).toMatchObject({ 'X-LogHQ-Key': 'log-key' })
    expect(log.body.logs[0]).toMatchObject({ channel: 'ts-maps', environment: 'test', release: 'test-release' })
    expect(JSON.stringify(requests)).not.toMatch(/14\.5995|120\.9842|secret|private|address/)
    expect(requests.every(r => r.init.credentials === 'omit')).toBe(true)
  })

  test('layer failures are redacted and detached on layer and map removal', async () => {
    const bodies: any[] = []
    const container = document.createElement('div')
    document.body.appendChild(container)
    const map = new Map(container, { integrations: {
      bughq: { key: 'key' },
      fetch: async (_url: string, init: RequestInit) => { bodies.push(JSON.parse(String(init?.body))); return new Response() },
    } })
    const layer = tileLayer('https://tiles.example.test/{z}/{x}/{y}')
    // No setView: attach a layer without requesting real tiles.
    map.addLayer(layer)
    layer.fire('tileerror', { error: new Error('Failed https://tiles.example.test/0/0/0?key=secret#token'), coords: [12, 34] })
    await map.flushTelemetry()
    expect(bodies).toHaveLength(1)
    expect(JSON.stringify(bodies)).not.toMatch(/secret|token|coords/)
    map.removeLayer(layer)
    layer.fire('tileerror', { error: new Error('detached') })
    map.remove()
    map.fire('error', { error: new Error('removed') })
    await map.flushTelemetry()
    expect(bodies).toHaveLength(1)
  })

  test('captures errors during layer setup without duplicates and detaches on removal', async () => {
    const messages: string[] = []
    class FailingLayer extends Layer {
      beforeAdd(): void { this.fire('error', { error: new Error('before add') }) }
      onAdd(): void { this.fire('tileerror', { error: new Error('on add') }) }
    }
    const container = document.createElement('div')
    document.body.appendChild(container)
    const map = new Map(container, { center: [0, 0], zoom: 2, integrations: {
      bughq: { key: 'key' },
      fetch: async (_url: string, init: RequestInit) => { messages.push(JSON.parse(String(init.body)).message); return new Response() },
    } })
    maps.push(map)
    const layer = new FailingLayer().addTo(map)
    map.addLayer(layer)
    await map.flushTelemetry()
    expect(messages).toEqual(['before add', 'on add'])
    map.removeLayer(layer)
    layer.fire('error', { error: new Error('removed') })
    await map.flushTelemetry()
    expect(messages).toEqual(['before add', 'on add'])
  })

  test('sampling zero retains errors, bounded queues drop old events, and transport failure is isolated', async () => {
    const messages: string[] = []
    const container = document.createElement('div')
    document.body.appendChild(container)
    const map = new Map(container, { integrations: {
      bughq: { key: 'key' }, analyticshq: { site: 'site' }, sampleRate: 0, maxQueue: 2,
      fetch: async (_url: string, init: RequestInit) => { messages.push(JSON.parse(String(init?.body)).message); throw new Error('offline') },
    } })
    maps.push(map)
    map.fire('style.load')
    for (let n = 0; n < 3; n++) map.fire('error', { error: new Error(`failure ${n}`) })
    await map.flushTelemetry()
    expect(messages).toEqual(['failure 1', 'failure 2'])
  })

  test('disabled integrations install no telemetry, and a host can suppress every event', async () => {
    let calls = 0
    for (const integrations of [false, { bughq: { key: 'key' }, beforeSend: () => null, fetch: async () => { calls++; return new Response() } }] as const) {
      const container = document.createElement('div')
      document.body.appendChild(container)
      const map = new Map(container, { integrations })
      maps.push(map)
      map.fire('error', { error: new Error('private') })
      await map.flushTelemetry()
    }
    expect(calls).toBe(0)
  })
})
