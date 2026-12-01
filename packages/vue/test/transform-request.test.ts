import { describe, expect, test } from 'bun:test'
import { createApp, h, nextTick, shallowRef } from 'vue'
import { Map } from '../src'

const settle = async (): Promise<void> => {
  await nextTick()
  await new Promise(r => setTimeout(r, 0))
  await nextTick()
}

describe('@ts-maps/vue transformRequest and requestHeaders', () => {
  test('reach the map, and are followed as they change', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    let map: any
    const first = (url: string): any => ({ url, headers: { 'X-Key': '1' } })
    const second = (url: string): any => ({ url, headers: { 'X-Key': '2' } })
    const transform = shallowRef<any>(first)
    const headers = shallowRef<any>({ 'https://a.test/': { 'X-A': 'a' } })
    const app = createApp({
      render: () => h(Map as any, { center: [0, 0], zoom: 2, transformRequest: transform.value, requestHeaders: headers.value, onLoadMap: (m: any) => { map = m } }),
    })
    app.mount(host)
    await settle()
    expect(map.options.transformRequest).toBe(first)
    expect(map._transformRequest('https://a.test/t', 'Tile')).toEqual({ url: 'https://a.test/t', headers: { 'X-A': 'a', 'X-Key': '1' } })
    transform.value = second
    headers.value = { 'https://a.test/': { 'X-A': 'b' } }
    await settle()
    expect(map._transformRequest('https://a.test/t', 'Tile')).toEqual({ url: 'https://a.test/t', headers: { 'X-A': 'b', 'X-Key': '2' } })
    transform.value = undefined
    headers.value = undefined
    await settle()
    expect(map._transformRequest).toBeUndefined()
    app.unmount()
    host.remove()
  })
})
