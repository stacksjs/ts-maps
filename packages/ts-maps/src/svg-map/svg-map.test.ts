import { describe, expect, it } from 'bun:test'
import { projectLatLon, renderSvgWorldMap } from './index'

describe('ts-maps SSR SVG world map', () => {
  it('projects WGS84 coordinates into bounded SVG coordinates', () => {
    const ashburn = projectLatLon(39.0438, -77.4874, 1000, 500)
    const frankfurt = projectLatLon(50.1109, 8.6821, 1000, 500)
    expect(ashburn.x).toBeGreaterThan(200)
    expect(ashburn.x).toBeLessThan(350)
    expect(frankfurt.x).toBeGreaterThan(500)
    expect(frankfurt.y).toBeLessThan(ashburn.y)
  })

  it('renders markers, geodesic arcs, and continents without external tiles', () => {
    const svg = renderSvgWorldMap({
      title: 'Multi-Cloud Fleet',
      markers: [
        { id: 'aws-us-east-1', label: 'us-east-1', lat: 39.04, lon: -77.48, color: '#f59e0b', count: 14, provider: 'aws' },
        { id: 'hetzner-fsn1', label: 'fsn1', lat: 50.47, lon: 12.37, color: '#ef4444', count: 8, provider: 'hetzner' },
      ],
      arcs: [
        { id: 'repl', from: { lat: 39.04, lon: -77.48 }, to: { lat: 50.47, lon: 12.37 }, label: 'Replication', dashed: true },
      ],
    })
    expect(svg).toContain('<svg')
    expect(svg).toContain('data-marker-id="aws-us-east-1"')
    expect(svg).toContain('data-marker-id="hetzner-fsn1"')
    expect(svg).toContain('data-arc-id="repl"')
    expect(svg).toContain('class="ts-maps-land"')
  })

  it('supports natural-earth projection with curved ocean sphere and graticules', () => {
    const svg = renderSvgWorldMap({
      projection: 'natural-earth',
      oceanFill: '#0b1016',
      markers: [
        { id: 'sg', label: 'Singapore', lat: 1.35, lon: 103.82 },
      ],
    })
    expect(svg).toContain('class="ts-maps-sphere"')
    expect(svg).toContain('data-marker-id="sg"')
    const eqEdge = projectLatLon(0, 180, 1000, 500, 'natural-earth')
    const polarEdge = projectLatLon(80, 180, 1000, 500, 'natural-earth')
    expect(eqEdge.x).toBeGreaterThan(polarEdge.x)
  })
})
