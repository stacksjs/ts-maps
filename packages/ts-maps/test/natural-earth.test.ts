import { describe, expect, it } from 'bun:test'
import {
  createGraticuleGeoJSON,
  createWorldSphereGeoJSON,
  LatLngBounds,
  NaturalEarthCRS,
  Projection,
  Tooltip,
  TsMap,
} from '../src/index'

describe('NaturalEarth projection and CRS', () => {
  it('round-trips project and unproject across global coordinates', () => {
    const samples: Array<[number, number]> = [
      [0, 0],
      [37.7749, -122.4194],
      [51.5074, -0.1278],
      [-33.8688, 151.2093],
      [78.2232, 15.6267],
      [-54.8019, -68.303],
      [89.5, 179.5],
      [-89.5, -179.5],
    ]
    for (const [lat, lng] of samples) {
      const p = Projection.NaturalEarth.project([lat, lng])
      const back = Projection.NaturalEarth.unproject(p)
      expect(Math.abs(back.lat - lat)).toBeLessThan(1e-7)
      expect(Math.abs(back.lng - lng)).toBeLessThan(1e-7)
    }
  })

  it('tapers longitude width toward high latitudes while keeping equator widest', () => {
    const eq = Projection.NaturalEarth.project([0, 180])
    const mid = Projection.NaturalEarth.project([45, 180])
    const high = Projection.NaturalEarth.project([80, 180])
    expect(eq.x).toBeGreaterThan(mid.x)
    expect(mid.x).toBeGreaterThan(high.x)
    expect(high.x).toBeGreaterThan(0)
  })

  it('round-trips CRS latLngToPoint and pointToLatLng at multiple zooms', () => {
    for (const zoom of [0, 1, 2.5, 4]) {
      const pt = NaturalEarthCRS.latLngToPoint({ lat: 48.8566, lng: 2.3522 } as any, zoom)
      const back = NaturalEarthCRS.pointToLatLng(pt, zoom)
      expect(Math.abs(back.lat - 48.8566)).toBeLessThan(1e-6)
      expect(Math.abs(back.lng - 2.3522)).toBeLessThan(1e-6)
    }
  })

  it('accounts for equatorial width in Map._projectBounds for pseudocylindrical CRS', () => {
    const container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 420, configurable: true })
    const map = new TsMap(container, {
      crs: NaturalEarthCRS,
      zoomControl: false,
      attributionControl: false,
      zoomSnap: 0.25,
    })
    map.setView([12, 0], 1, { animate: false })

    const worldBounds = new LatLngBounds([-58, -180], [84, 180])
    const projBounds = map._projectBounds(worldBounds, 1)
    expect(projBounds).toBeDefined()

    const zoom = map.getBoundsZoom(worldBounds)
    const eqWest = map.project([0, -180], zoom)
    const eqEast = map.project([0, 180], zoom)
    // Equator span must fit cleanly within the 800px viewport.
    expect(eqEast.x - eqWest.x).toBeLessThanOrEqual(800.5)
    map.remove()
  })
})

describe('createWorldSphereGeoJSON and createGraticuleGeoJSON', () => {
  it('builds a closed world sphere polygon with valid longitude and latitude bounds', () => {
    const sphere = createWorldSphereGeoJSON({ minLat: -60, maxLat: 84, step: 6 })
    expect(sphere.type).toBe('Feature')
    expect(sphere.geometry.type).toBe('Polygon')
    const ring = sphere.geometry.coordinates[0]
    expect(ring.length).toBeGreaterThan(20)
    expect(ring[0]).toEqual(ring[ring.length - 1])
    for (const [lon, lat] of ring) {
      expect(lon).toBeGreaterThanOrEqual(-180)
      expect(lon).toBeLessThanOrEqual(180)
      expect(lat).toBeGreaterThanOrEqual(-60)
      expect(lat).toBeLessThanOrEqual(84)
    }
  })

  it('builds smooth sampled parallels and meridians', () => {
    const graticule = createGraticuleGeoJSON({
      latitudes: [-30, 0, 30, 60],
      longitudes: [-120, 0, 120],
      step: 10,
    })
    expect(graticule.type).toBe('FeatureCollection')
    expect(graticule.features.length).toBe(7)
    const equator = graticule.features.find(f => f.properties.kind === 'parallel' && f.properties.value === 0)
    expect(equator).toBeDefined()
    expect(equator!.geometry.coordinates.length).toBeGreaterThan(30)
  })
})

describe('Tooltip viewport clamping', () => {
  it('clamps tooltips inside the visible map frame near top and bottom borders', () => {
    const container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 600, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 300, configurable: true })
    const map = new TsMap(container, {
      crs: NaturalEarthCRS,
      zoomControl: false,
      attributionControl: false,
    })
    map.setView([10, 0], 1, { animate: false })

    const tip = new Tooltip({ direction: 'right' })
    tip.setContent('Iceland')
    tip.setLatLng([82, -18])
    tip.openOn(map)

    const el = (tip as any)._container as HTMLElement
    Object.defineProperty(el, 'offsetWidth', { value: 140, configurable: true })
    Object.defineProperty(el, 'offsetHeight', { value: 44, configurable: true })

    // Force a point right at the top border of the container.
    const topPos = map.containerPointToLayerPoint([30, 2])
    ;(tip as any)._setPosition(topPos)

    const topMatch = el.style.transform.match(/translate3d\(([-\d.]+)px,\s*([-\d.]+)px/)
    expect(topMatch).not.toBeNull()
    const layerY = Number(topMatch![2])
    const containerPt = map._uprightPointToContainerPoint({ x: Number(topMatch![1]), y: layerY } as any)
    expect(containerPt.y).toBeGreaterThanOrEqual(7.5)
    map.remove()
  })
})
