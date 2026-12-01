import { describe, expect, test } from 'bun:test'
import { flushSync, mount, unmount } from 'svelte'

const settle = async (): Promise<void> => {
  flushSync()
  await new Promise(r => setTimeout(r, 0))
  flushSync()
}

describe('@ts-maps/svelte transformRequest and requestHeaders', () => {
  test('reach the map, and are followed as they change', async () => {
    const WithRequests = (await import('./fixtures/WithRequests.svelte')).default
    const el = document.createElement('div')
    document.body.appendChild(el)
    let map: any
    const first = (url: string): any => ({ url, headers: { 'X-Key': '1' } })
    const second = (url: string): any => ({ url, headers: { 'X-Key': '2' } })
    const app = mount(WithRequests, { target: el, props: { onLoad: (m: any) => { map = m }, transformRequest: first, requestHeaders: { 'https://a.test/': { 'X-A': 'a' } } } }) as any
    await settle()
    expect(map.options.transformRequest).toBe(first)
    expect(map._transformRequest('https://a.test/t', 'Tile')).toEqual({ url: 'https://a.test/t', headers: { 'X-A': 'a', 'X-Key': '1' } })
    app.set({ transformRequest: second, requestHeaders: { 'https://a.test/': { 'X-A': 'b' } } })
    await settle()
    expect(map._transformRequest('https://a.test/t', 'Tile')).toEqual({ url: 'https://a.test/t', headers: { 'X-A': 'b', 'X-Key': '2' } })
    app.set({})
    await settle()
    expect(map._transformRequest).toBeUndefined()
    unmount(app)
    flushSync()
    el.remove()
  })
})
