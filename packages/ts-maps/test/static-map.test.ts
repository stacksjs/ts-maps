import type { Style as StyleSpecification } from '../src/core-map/style-spec/types'
import { describe, expect, test } from 'bun:test'
import { mercatorX, mercatorY, renderStaticMap, staticMapPoint, staticMapSvg, staticMapView, staticMapZoom } from '../src/core-map/static'
import { encodeTile } from './helpers/mvt'

// One z0 tile covering the world, drawn 512px square: style zoom 0.
const world = { left: 0, top: 0, scale: 512 }

const tile = encodeTile({
  water: [
    { type: 3, props: { class: 'ocean' }, lines: [[[0, 0], [2048, 0], [2048, 4096], [0, 4096], [0, 0]]] },
    { type: 3, props: { class: 'lake' }, lines: [[[3000, 3000], [3500, 3000], [3500, 3500], [3000, 3000]]] },
  ],
  transportation: [
    { type: 2, props: { class: 'primary' }, lines: [[[2200, 100], [2200, 4000]]] },
  ],
  place: [
    { type: 1, props: { class: 'town', name: 'Del Mar' }, lines: [[[3000, 1000]]] },
    { type: 1, props: { class: 'town', name: 'Hidden' }, lines: [[[3000, 1004]]] },
  ],
})

function style(): StyleSpecification {
  return {
    version: 8,
    sources: { basemap: { type: 'vector', tiles: ['https://tiles.test/{z}/{x}/{y}.pbf'], maxzoom: 14, attribution: '&copy; <a href="https://osm.org">OpenStreetMap</a>' } },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#0b1220' } },
      { id: 'water', type: 'fill', source: 'basemap', 'source-layer': 'water', filter: ['==', ['get', 'class'], 'ocean'], paint: { 'fill-color': '#0b1a2b' } },
      { id: 'road', type: 'line', source: 'basemap', 'source-layer': 'transportation', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#3d4c63', 'line-width': ['interpolate', ['linear'], ['zoom'], 0, 3, 10, 13] } },
      { id: 'place', type: 'symbol', source: 'basemap', 'source-layer': 'place', layout: { 'text-field': ['get', 'name'], 'text-size': 14, 'text-font': ['Geist Semibold'], 'text-padding': 4 }, paint: { 'text-color': '#cbd5e1', 'text-halo-color': '#0b1220', 'text-halo-width': 1.5 } },
    ],
  } as unknown as StyleSpecification
}

const fetchTile = async (url: string) => {
  expect(url).toBe('https://tiles.test/0/0/0.pbf')
  return new Response(tile as BodyInit)
}

describe('renderStaticMap', () => {
  test('lets exporters outline placed labels without losing placement or style', async () => {
    const labels: Array<import('../src/core-map/static').StaticMapLabel> = []
    const map = await renderStaticMap({ style: style(), width: 512, height: 512, view: world, fetch: fetchTile,
      renderLabel(label) { labels.push(label); return `<g aria-label="${label.text}"><path d="M1 1L2 2"/></g>` } })
    expect(labels).toHaveLength(1)
    expect(labels[0]).toMatchObject({ text: 'Del Mar', x: 375, y: 125, size: 14, anchor: 'middle', weight: 600, color: '#cbd5e1', haloWidth: 1.5 })
    expect(map.markup).toContain('aria-label="Del Mar"')
    expect(map.markup).not.toContain('<text')
  })

  test('draws the style in order as vector SVG', async () => {
    const map = await renderStaticMap({ style: style(), width: 512, height: 512, view: world, fetch: fetchTile })
    expect(map.tiles).toBe(1)
    expect(map.zoom).toBe(0)
    expect(map.attribution).toBe('© OpenStreetMap')

    const { markup } = map
    expect(markup).toStartWith('<defs><clipPath')
    expect(markup).toContain('<rect width="512" height="512" fill="#0b1220"/>')
    // The ocean passes the filter; the lake does not.
    expect(markup).toContain('fill="#0b1a2b" d="M0 0L256 0L256 512L0 512L0 0Z"')
    expect(markup).not.toContain('M375 375')
    // The line width is the style's own zoom ramp, evaluated at zoom 0.
    expect(markup).toContain('stroke="#3d4c63" stroke-width="3" stroke-linecap="round"')
    // Labels: the weight comes out of the font name, and of two labels in the
    // same spot only the first is kept.
    expect(markup).toContain('>Del Mar</text>')
    expect(markup).toContain('font-weight="600"')
    expect(markup).toContain('paint-order="stroke"')
    expect(markup).not.toContain('>Hidden<')
    expect(markup.indexOf('fill="#0b1220"')).toBeLessThan(markup.indexOf('fill="#0b1a2b"'))
    expect(markup.indexOf('stroke="#3d4c63"')).toBeLessThan(markup.indexOf('>Del Mar<'))

    const svg = staticMapSvg(map, 512, 512)
    expect(svg).toStartWith('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"')
  })

  test('moves a label off a route it would sit under, and names route places first', async () => {
    // Del Mar's point is at (375, 125). A route straight through it.
    const route: Array<[number, number]> = [[375, 20], [375, 230]]
    const map = await renderStaticMap({ style: style(), width: 512, height: 512, view: world, fetch: fetchTile, avoid: [route] })
    const match = map.markup.match(/<text x="([\d.]+)" y="([\d.]+)" text-anchor="(\w+)"[^>]*>Del Mar<\/text>/)
    expect(match).not.toBeNull()
    expect(match![3]).not.toBe('middle')
  })

  test('keeps labels out of reserved areas', async () => {
    const map = await renderStaticMap({ style: style(), width: 512, height: 512, view: world, fetch: fetchTile, reserve: [[300, 80, 460, 170]] })
    expect(map.markup).not.toContain('>Del Mar<')
  })

  test('leaves out points nobody could tell apart, and shapes outside the drawing', async () => {
    // A straight road that wobbles by a tenth of a pixel, one real corner, a
    // pond smaller than a dot, and a lake in the far half of the tile.
    const wobble = Array.from({ length: 60 }, (_, i): [number, number] => [400 + i % 2, 200 + i * 20])
    const busy = encodeTile({
      water: [
        { type: 3, props: { class: 'ocean' }, lines: [[[1000, 1000], [1001, 1000], [1001, 1001], [1000, 1000]]] },
        { type: 3, props: { class: 'ocean' }, lines: [[[3000, 3000], [3500, 3000], [3500, 3500], [3000, 3000]]] },
      ],
      transportation: [{ type: 2, props: { class: 'primary' }, lines: [[...wobble, [1200, 1400]]] }],
    })
    const draw = (tolerance?: number) => renderStaticMap({ style: style(), width: 256, height: 256, view: { left: 0, top: 0, scale: 512 }, tolerance, fetch: async () => new Response(busy as BodyInit) })
    const road = (markup: string): number => (/stroke="#3d4c63"[^>]* d="([^"]*)"/.exec(markup)?.[1]?.match(/[ML]/g) ?? []).length

    const drawn = await draw()
    expect(road(drawn.markup)).toBe(3)
    // Neither the pond nor the lake: the first has no inside left, the second never shows.
    expect(drawn.markup).not.toContain('fill="#0b1a2b"')

    const exact = await draw(0)
    expect(road(exact.markup)).toBe(61)
    expect(exact.markup).toContain('fill="#0b1a2b"')
    expect(exact.markup).not.toContain('M375 375')
  })

  test('draws areas and markers where they are, and keeps labels clear of them', async () => {
    // Del Mar's label sits at (375, 125).
    const view = world
    const at = (x: number, y: number) => ({ lng: x / 512 * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 512))) * 180 / Math.PI })
    expect(staticMapPoint(view, at(375, 125)).map(Math.round)).toEqual([375, 125])

    const map = await renderStaticMap({
      style: style(),
      width: 512,
      height: 512,
      view,
      fetch: fetchTile,
      areas: [{ ...at(100, 256), radius: 1_000_000, color: '#123456', title: 'Around here' }],
      markers: [
        { ...at(375, 140), title: 'A <farm> & its "shop"', color: '#abcdef' },
        { ...at(60, 60), variant: 'dot' },
      ],
    })
    expect(map.markup).not.toContain('>Del Mar<')
    expect(map.markup).toContain('translate(375 140)')
    expect(map.markup).toContain('<title>A &lt;farm&gt; &amp; its &quot;shop&quot;</title>')
    expect(map.markup).toContain('<g aria-hidden="true"><g transform="translate(60 60)"><circle r="7"')
    // At the equator the world is 40,075 km around, drawn 512 pixels wide.
    expect(map.markup).toContain('<circle cx="100" cy="256" r="12.8" fill="#123456"')
    // Areas lie under the markers, and the pin further south covers the other.
    expect(map.markup.indexOf('Around here')).toBeLessThan(map.markup.indexOf('translate(60 60)'))
    expect(map.markup.indexOf('translate(60 60)')).toBeLessThan(map.markup.indexOf('translate(375 140)'))
  })

  test('grows an area on the ground with the latitude', async () => {
    const radiusAt = async (lat: number) => Number(/ r="([\d.]+)"/.exec((await renderStaticMap({ style: { version: 8, sources: {}, layers: [] } as unknown as StyleSpecification, width: 100, height: 100, view: world, areas: [{ lat, lng: 0, radius: 2_000_000 }] })).markup)?.[1])
    expect(await radiusAt(60)).toBeCloseTo(2 * await radiusAt(0), 0)
  })

  test('leaves labels out when asked', async () => {
    const map = await renderStaticMap({ style: style(), width: 512, height: 512, view: world, fetch: fetchTile, labels: false })
    expect(map.markup).not.toContain('<text')
  })

  test('resolves a TileJSON source and survives a failed tile', async () => {
    const spec = style()
    spec.sources.basemap = { type: 'vector', url: 'https://tiles.test/tiles.json' } as never
    const map = await renderStaticMap({
      style: spec,
      width: 512,
      height: 512,
      view: world,
      fetch: async url => url.endsWith('tiles.json')
        ? Response.json({ tiles: ['https://tiles.test/{z}/{x}/{y}.pbf'], maxzoom: 14, attribution: 'OpenFreeMap' })
        : new Response('gone', { status: 404 }),
    })
    expect(map.tiles).toBe(0)
    expect(map.attribution).toBe('OpenFreeMap')
    expect(map.markup).toContain('fill="#0b1220"')
  })

  test('fits points into a view, north up', () => {
    const points = [{ lat: 32.94, lng: -117.26 }, { lat: 32.76, lng: -117.25 }]
    const view = staticMapView(points, 464, 486, 60)!
    const px = (p: { lat: number, lng: number }) => [(mercatorX(p.lng) - view.left) * view.scale, (mercatorY(p.lat) - view.top) * view.scale]
    const [north, south] = points.map(px)
    expect(north![1]).toBeCloseTo(60, 0)
    expect(south![1]).toBeCloseTo(486 - 60, 0)
    expect(north![1]).toBeLessThan(south![1])
    expect(staticMapZoom(view)).toBeGreaterThan(9)
    expect(staticMapView([], 100, 100)).toBeNull()
  })
})
