import { afterEach, describe, expect, test } from 'bun:test'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { Map } from '../src'

const roots: Array<{ root: ReturnType<typeof createRoot>, host: HTMLElement }> = []
afterEach(() => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
})

function mount(): (props: Record<string, unknown>) => void {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  return props => act(() => {
    root.render(createElement(Map, { center: [0, 0], zoom: 2, containerStyle: { width: '300px', height: '300px' }, ...props }))
  })
}

describe('@ts-maps/react transformRequest and requestHeaders', () => {
  test('reach the map, and are followed as they change', () => {
    const render = mount()
    let map: any
    const onLoad = (m: unknown): void => { map = m }
    const first = (url: string): any => ({ url, headers: { 'X-Key': '1' } })
    const second = (url: string): any => ({ url, headers: { 'X-Key': '2' } })
    render({ onLoad, transformRequest: first, requestHeaders: { 'https://a.test/': { 'X-A': 'a' } } })
    expect(map.options.transformRequest).toBe(first)
    expect(map._transformRequest('https://a.test/t', 'Tile')).toEqual({ url: 'https://a.test/t', headers: { 'X-A': 'a', 'X-Key': '1' } })
    render({ onLoad, transformRequest: second, requestHeaders: { 'https://a.test/': { 'X-A': 'b' } } })
    expect(map._transformRequest('https://a.test/t', 'Tile')).toEqual({ url: 'https://a.test/t', headers: { 'X-A': 'b', 'X-Key': '2' } })
    render({ onLoad })
    expect(map._transformRequest).toBeUndefined()
  })
})
