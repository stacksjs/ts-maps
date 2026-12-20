/**
 * Zero-tile, SSR-safe SVG World Map renderer for dashboards, fleet topology,
 * bucket residency, and CDN edge visualization.
 */

export interface SvgMapMarker {
  id: string
  label: string
  sublabel?: string
  lat: number
  lon: number
  color?: string
  radius?: number
  pulse?: boolean
  count?: number
  provider?: string
  status?: 'healthy' | 'degraded' | 'offline' | 'info'
}

export interface SvgMapArc {
  id?: string
  from: { lat: number, lon: number }
  to: { lat: number, lon: number }
  color?: string
  label?: string
  dashed?: boolean
  opacity?: number
}

export interface SvgWorldMapOptions {
  width?: number
  height?: number
  markers?: readonly SvgMapMarker[]
  arcs?: readonly SvgMapArc[]
  landFill?: string
  landStroke?: string
  oceanFill?: string
  gridColor?: string
  showGrid?: boolean
  showLabels?: boolean
  title?: string
  /** Map projection: 'equirectangular' (default) or 'natural-earth' (curved pseudocylindrical). */
  projection?: 'equirectangular' | 'natural-earth'
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}

/**
 * Project WGS84 latitude/longitude onto a 1000x500 world SVG canvas
 * using a clean Robinson-inspired clamped equirectangular projection
 * (lat range -58..82 so Antarctica dead-space doesn't dwarf continents).
 */
export function projectLatLon(
  lat: number,
  lon: number,
  width = 1000,
  height = 500,
  projection: 'equirectangular' | 'natural-earth' = 'equirectangular',
): { x: number, y: number } {
  const clampedLat = Math.max(-58, Math.min(82, lat))
  const clampedLon = Math.max(-180, Math.min(180, lon))
  if (projection === 'natural-earth') {
    const rad = Math.PI / 180
    const phi = clampedLat * rad
    const lam = clampedLon * rad
    const phi2 = phi * phi
    const phi4 = phi2 * phi2
    const nx = lam * (0.8707 + phi2 * (-0.131979 + phi2 * (-0.013791 + phi4 * phi2 * (0.003971 + phi2 * -0.001529))))
    const ny = phi * (1.007226 + phi2 * (0.015085 + phi4 * (-0.044475 + phi2 * (0.028874 + phi2 * -0.005916))))
    const maxX = 0.8707 * Math.PI
    const yNorth = 1.35147 // y(82 deg)
    const ySouth = -0.99642 // y(-58 deg)
    const padX = width * 0.02
    const padY = height * 0.03
    const usableW = width - padX * 2
    const usableH = height - padY * 2
    const x = padX + ((nx + maxX) / (2 * maxX)) * usableW
    const y = padY + ((yNorth - ny) / (yNorth - ySouth)) * usableH
    return { x: round(x), y: round(y) }
  }
  const x = ((clampedLon + 180) / 360) * width
  const y = ((82 - clampedLat) / 140) * height
  return { x: round(x), y: round(y) }
}

/**
 * Simplified low-poly world landmasses in [lon, lat] rings (North America, Greenland,
 * South America, Europe, UK/Ireland, Africa, Madagascar, Asia, Japan, Indonesia,
 * Australia, New Zealand). Compact, zero network tiles, crisp at any DPI.
 */
const CONTINENT_POLYGONS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // North America
  [[-168, 66], [-162, 70], [-140, 70], [-125, 71], [-95, 72], [-80, 64], [-64, 60], [-55, 52], [-66, 44], [-75, 35], [-81, 25], [-83, 30], [-97, 26], [-97, 19], [-88, 16], [-83, 10], [-78, 8], [-85, 11], [-92, 15], [-105, 20], [-112, 29], [-117, 32], [-124, 41], [-125, 49], [-136, 58], [-152, 60], [-164, 55]],
  // Greenland
  [[-52, 60], [-42, 60], [-22, 70], [-18, 80], [-42, 82], [-62, 78], [-56, 68]],
  // South America
  [[-78, 9], [-62, 10], [-50, 0], [-35, -6], [-38, -14], [-41, -22], [-53, -34], [-65, -43], [-68, -55], [-74, -52], [-72, -38], [-71, -18], [-81, -5], [-79, 2]],
  // Europe + Scandinavia
  [[-9, 37], [3, 37], [8, 44], [15, 38], [23, 38], [28, 41], [32, 46], [40, 48], [48, 56], [42, 66], [30, 70], [18, 69], [6, 61], [8, 55], [4, 52], [-4, 48], [-9, 43]],
  // UK & Ireland
  [[-6, 50], [2, 51], [-2, 58], [-6, 57], [-10, 52]],
  // Africa
  [[-17, 15], [-13, 28], [-5, 36], [10, 37], [25, 32], [33, 31], [43, 12], [51, 11], [41, -2], [40, -15], [33, -26], [20, -35], [15, -26], [12, -12], [9, 4], [-8, 5], [-16, 11]],
  // Madagascar
  [[44, -25], [49, -12], [50, -16], [47, -25]],
  // Asia
  [[27, 41], [36, 36], [43, 13], [59, 22], [67, 25], [77, 8], [88, 22], [98, 16], [103, 1], [109, 12], [114, 22], [122, 31], [120, 40], [129, 36], [135, 44], [142, 54], [160, 60], [176, 66], [140, 73], [105, 76], [70, 72], [55, 68], [45, 58], [40, 48]],
  // Japan
  [[130, 31], [136, 34], [141, 38], [145, 44], [140, 42], [136, 37], [130, 33]],
  // Indonesia / SE Asia islands
  [[96, 5], [105, -6], [116, -8], [119, -5], [106, -3], [98, 2]],
  [[110, 2], [118, 5], [117, -3], [111, -3]],
  // Australia
  [[114, -22], [129, -14], [142, -11], [153, -26], [150, -37], [138, -35], [124, -33], [115, -34]],
  // New Zealand
  [[167, -46], [174, -41], [178, -37], [174, -36], [172, -43]],
]

function continentPaths(width: number, height: number, projection: 'equirectangular' | 'natural-earth'): string[] {
  return CONTINENT_POLYGONS.map((ring) => {
    const coords = ring.map(([lon, lat]) => {
      const p = projectLatLon(lat, lon, width, height, projection)
      return `${p.x},${p.y}`
    })
    return `M${coords.join(' L')} Z`
  })
}

function naturalEarthSpherePath(width: number, height: number): string {
  const pts: string[] = []
  for (let lon = -180; lon <= 180; lon += 12) {
    const p = projectLatLon(82, lon, width, height, 'natural-earth')
    pts.push(`${p.x},${p.y}`)
  }
  for (let lat = 78; lat >= -58; lat -= 4) {
    const p = projectLatLon(lat, 180, width, height, 'natural-earth')
    pts.push(`${p.x},${p.y}`)
  }
  for (let lon = 168; lon >= -180; lon -= 12) {
    const p = projectLatLon(-58, lon, width, height, 'natural-earth')
    pts.push(`${p.x},${p.y}`)
  }
  for (let lat = -54; lat <= 82; lat += 4) {
    const p = projectLatLon(lat, -180, width, height, 'natural-earth')
    pts.push(`${p.x},${p.y}`)
  }
  return `M${pts.join(' L')} Z`
}

export function renderSvgWorldMap(options: SvgWorldMapOptions = {}): string {
  const width = options.width ?? 1000
  const height = options.height ?? 480
  const projection = options.projection ?? 'equirectangular'
  const landFill = options.landFill ?? 'var(--stx-surface-raised, rgba(148, 163, 184, 0.22))'
  const landStroke = options.landStroke ?? 'var(--stx-line-strong, rgba(148, 163, 184, 0.38))'
  const oceanFill = options.oceanFill ?? 'transparent'
  const gridColor = options.gridColor ?? 'currentColor'
  const title = escapeXml(options.title ?? 'Global Infrastructure Map')

  const gridLines: string[] = []
  if (options.showGrid !== false) {
    if (projection === 'natural-earth') {
      for (const lat of [-30, 0, 30, 60]) {
        const pts: string[] = []
        for (let lon = -180; lon <= 180; lon += 10) {
          const p = projectLatLon(lat, lon, width, height, projection)
          pts.push(`${p.x},${p.y}`)
        }
        gridLines.push(`<path d="M${pts.join(' L')}" fill="none" stroke="${escapeXml(gridColor)}" stroke-opacity="0.08" stroke-dasharray="3 5"/>`)
      }
      for (const lon of [-120, -60, 0, 60, 120]) {
        const pts: string[] = []
        for (let lat = -58; lat <= 82; lat += 5) {
          const p = projectLatLon(lat, lon, width, height, projection)
          pts.push(`${p.x},${p.y}`)
        }
        gridLines.push(`<path d="M${pts.join(' L')}" fill="none" stroke="${escapeXml(gridColor)}" stroke-opacity="0.08" stroke-dasharray="3 5"/>`)
      }
    }
    else {
      for (const lat of [-30, 0, 30, 60]) {
        const { y } = projectLatLon(lat, 0, width, height, projection)
        gridLines.push(`<line x1="0" x2="${width}" y1="${y}" y2="${y}" stroke="${escapeXml(gridColor)}" stroke-opacity="0.08" stroke-dasharray="3 5"/>`)
      }
      for (const lon of [-120, -60, 0, 60, 120]) {
        const { x } = projectLatLon(0, lon, width, height, projection)
        gridLines.push(`<line x1="${x}" x2="${x}" y1="0" y2="${height}" stroke="${escapeXml(gridColor)}" stroke-opacity="0.08" stroke-dasharray="3 5"/>`)
      }
    }
  }

  const landSvg = continentPaths(width, height, projection)
    .map(d => `<path d="${d}" fill="${escapeXml(landFill)}" stroke="${escapeXml(landStroke)}" stroke-width="1" stroke-linejoin="round"/>`)
    .join('')

  const arcSvg = (options.arcs || []).map((arc, idx) => {
    const p1 = projectLatLon(arc.from.lat, arc.from.lon, width, height, projection)
    const p2 = projectLatLon(arc.to.lat, arc.to.lon, width, height, projection)
    const mx = round((p1.x + p2.x) / 2)
    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y)
    const lift = Math.min(110, Math.max(24, dist * 0.28))
    const my = round(Math.min(p1.y, p2.y) - lift)
    const color = arc.color ?? 'var(--stx-accent, #0284c7)'
    return `<path data-arc-id="${escapeXml(arc.id ?? `arc-${idx}`)}" d="M${p1.x},${p1.y} Q${mx},${my} ${p2.x},${p2.y}" fill="none" stroke="${escapeXml(color)}" stroke-width="1.6" stroke-opacity="${arc.opacity ?? 0.62}"${arc.dashed ? ' stroke-dasharray="4 4"' : ''}>`
      + (arc.label ? `<title>${escapeXml(arc.label)}</title>` : '')
      + `</path>`
  }).join('')

  const markerSvg = (options.markers || []).map((m) => {
    const p = projectLatLon(m.lat, m.lon, width, height, projection)
    const color = m.color ?? (
      m.status === 'offline'
        ? '#ef4444'
        : m.status === 'degraded'
          ? '#f59e0b'
          : 'var(--stx-accent, #0284c7)'
    )
    const r = m.radius ?? (m.count && m.count > 1 ? Math.min(10, 4.5 + Math.log2(m.count) * 1.4) : 5)
    const tip = [m.label, m.sublabel].filter(Boolean).join(' - ')
    return `<g data-marker-id="${escapeXml(m.id)}" data-provider="${escapeXml(m.provider ?? '')}" style="cursor:pointer">`
      + (m.pulse !== false
        ? `<circle cx="${p.x}" cy="${p.y}" r="${round(r * 2.1)}" fill="${escapeXml(color)}" fill-opacity="0.18"/>`
        : '')
      + `<circle cx="${p.x}" cy="${p.y}" r="${round(r)}" fill="${escapeXml(color)}" stroke="var(--stx-page, #0b0d10)" stroke-width="1.5"><title>${escapeXml(tip)}</title></circle>`
      + (options.showLabels !== false
        ? `<text x="${round(p.x + r + 5)}" y="${round(p.y + 3.5)}" font-size="10.5" font-weight="600" fill="currentColor" fill-opacity="0.86">${escapeXml(m.label)}</text>`
        : '')
      + `</g>`
  }).join('')

  const oceanSvg = oceanFill !== 'transparent'
    ? (projection === 'natural-earth'
        ? `<path class="ts-maps-sphere" d="${naturalEarthSpherePath(width, height)}" fill="${escapeXml(oceanFill)}" stroke="${escapeXml(landStroke)}" stroke-opacity="0.35" stroke-width="1"/>`
        : `<rect width="${width}" height="${height}" fill="${escapeXml(oceanFill)}"/>`)
    : ''

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}" style="display:block;width:100%;height:auto">`
    + `<title>${title}</title>`
    + oceanSvg
    + gridLines.join('')
    + `<g class="ts-maps-land">${landSvg}</g>`
    + `<g class="ts-maps-arcs">${arcSvg}</g>`
    + `<g class="ts-maps-markers">${markerSvg}</g>`
    + `</svg>`
}
