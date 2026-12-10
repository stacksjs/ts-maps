/**
 * The homepage's map: a tour of what ts-maps draws, on Wildloop's own planet
 * tiles (see basemap.ts).
 *
 * One map, on the globe projection the whole time: it is a sphere when zoomed
 * out and fades into the flat map by zoom 6, so flying from a scene to the
 * next goes out to space and back. The tour moves on by itself until the
 * reader touches the map or picks a scene; the theme button swaps the light
 * and dark styles over the same tiles.
 *
 * `?theme=light|dark` picks the starting theme, `?scene=<id>` the first scene,
 * and `?autoplay=0` keeps the tour still.
 */

import type { Map as TsMap } from '../../packages/ts-maps/src/core-map'
import { control, landmark, Map, trees } from '../../packages/ts-maps/src/core-map'
import { transamerica } from '../../docs/examples/data/transamerica'
import { loadBasemap } from './basemap'

type Theme = 'light' | 'dark'

interface Scene {
  id: string
  label: string
  title: string
  body: string
  code: string
  center: [number, number]
  zoom: number
  pitch: number
  bearing: number
  terrain?: boolean
  spin?: boolean
}

const SCENES: Scene[] = [
  {
    id: 'globe',
    label: 'Globe',
    title: 'The whole planet, as a globe',
    body: 'A WebGL sphere textured with the same vector tiles as the flat map, with an atmosphere at its edge. Zoom in and it unrolls into the flat map.',
    code: `new Map('map', { projection: 'globe' })`,
    center: [30, -30],
    zoom: 2.35,
    pitch: 0,
    bearing: 0,
    spin: true,
  },
  {
    id: 'city',
    label: '3D city',
    title: 'Every building, extruded',
    body: 'Midtown Manhattan tilted to 62°, buildings lit and roofed, labels placed without colliding and kept upright as the camera turns.',
    code: `map.flyTo([40.754, -73.984], 15.8, { pitch: 62, bearing: -32 })`,
    center: [40.7536, -73.9832],
    zoom: 15.8,
    pitch: 62,
    bearing: -32,
  },
  {
    id: 'landmarks',
    label: 'Landmarks',
    title: 'glTF landmarks and trees',
    body: 'The Transamerica Pyramid as a real 3D model in place of its box, and trees planted through the parks, drawn in the same pass as the buildings.',
    code: `landmark({ model, position }).addTo(map)\ntrees().addTo(map)`,
    center: [37.7944, -122.4014],
    zoom: 16.6,
    pitch: 64,
    bearing: -24,
  },
  {
    id: 'terrain',
    label: 'Terrain',
    title: 'Mountains, from real elevation',
    body: 'The Matterhorn raised from open elevation tiles, with hillshading on its slopes and labels standing on the ground.',
    code: `map.setTerrain({ source: 'dem', exaggeration: 1.2 })`,
    center: [45.992, 7.69],
    zoom: 13.2,
    pitch: 68,
    bearing: 235,
    terrain: true,
  },
  {
    id: 'paris',
    label: 'Labels',
    title: 'Crisp, collision-aware labels',
    body: 'Streets, places and points of interest, placed so nothing overlaps and decoded on worker threads, upright at any zoom, bearing or tilt.',
    code: `styles.dark({ url: 'https://tiles.wildloop.org/tiles.json' })`,
    center: [48.8560, 2.3430],
    zoom: 15.7,
    pitch: 58,
    bearing: 24,
  },
]

const DEM_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
const TOUR_STEP_MS = 11000
const SPIN_DEG_PER_SEC = 4

const THEME_KEY = 'ts-maps-showcase-theme'
const params = new URLSearchParams(location.search)
const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
function readSavedTheme(): Theme | null {
  try {
    const v = sessionStorage.getItem(THEME_KEY)
    return v === 'light' || v === 'dark' ? v : null
  }
  catch {
    return null
  }
}
function saveTheme(next: Theme): void {
  try {
    sessionStorage.setItem(THEME_KEY, next)
  }
  catch {
    // Ignore storage errors in restricted/private contexts.
  }
}
const paramTheme = params.get('theme')
let theme: Theme = paramTheme === 'light' || paramTheme === 'dark' ? paramTheme : (readSavedTheme() ?? 'dark')
let index = Math.max(0, SCENES.findIndex(s => s.id === params.get('scene')))
let touring = params.get('autoplay') !== '0' && !reduceMotion

const first = SCENES[index]!
const map: TsMap = new Map('map', {
  center: first.center,
  zoom: first.zoom,
  pitch: first.pitch,
  bearing: first.bearing,
  minZoom: 1,
  maxZoom: 19,
  theme,
  zoomControl: false,
  projection: 'globe',
} as ConstructorParameters<typeof Map>[1])

control.navigation().addTo(map)
control.search({ position: 'topleft' } as Parameters<typeof control.search>[0]).addTo(map)

landmark({ model: transamerica(), position: [37.79520, -122.40280], minZoom: 13.8 }).addTo(map)
trees({ maxPerTile: 900, spacing: 11, minZoom: 14.5 }).addTo(map)

// --- Sky, fog and the basemap, per theme -----------------------------------

function atmosphere(): void {
  if (theme === 'dark') {
    map.setSky({ 'sky-color': '#0b1026', 'horizon-color': '#4a5d9a' })
    map.setFog({ 'color': '#2a3a6e', 'space-color': '#070b1c', 'horizon-blend': 0.14 })
  }
  else {
    map.setSky({ 'sky-color': '#8ec5ff', 'horizon-color': '#fde7c4' })
    map.setFog({ 'color': '#ffffff', 'space-color': '#dbe7f3', 'horizon-blend': 0.16 })
  }
}

/** The DEM source and hillshade, again after every style swap: setStyle replaces both. */
function addTerrain(): void {
  if (!map.getSource('dem')) {
    map.addSource('dem', { type: 'raster-dem', tiles: [DEM_TILES], tileSize: 256, maxzoom: 13, encoding: 'terrarium' })
  }
  if (!map.getStyleLayer?.('hillshade')) {
    try {
      map.addStyleLayer({ id: 'hillshade', type: 'hillshade', source: 'dem', paint: theme === 'dark'
        ? { 'hillshade-exaggeration': 0.42, 'hillshade-shadow-color': '#0b132b', 'hillshade-highlight-color': '#9fb6eb', 'hillshade-accent-color': '#1e2c54' }
        : { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': '#2b3d5c', 'hillshade-highlight-color': '#fff9ef' } }, 'water')
    }
    catch {
      map.addStyleLayer({ id: 'hillshade', type: 'hillshade', source: 'dem' })
    }
  }
  map.setTerrain({ source: 'dem', exaggeration: 1.2 })
}

// Terrain only once the camera has arrived: raised during a flight across a
// continent, it would fetch elevation for every place the flight passes over.
let arrived = true

function syncTerrain(): void {
  if (SCENES[index]!.terrain && arrived)
    addTerrain()
  else if (map.getTerrain())
    map.setTerrain(null)
}

map.on('style.load', syncTerrain)

async function applyTheme(): Promise<void> {
  document.documentElement.dataset.theme = theme
  saveTheme(theme)
  map.setTheme(theme)
  atmosphere()
  await loadBasemap(map, theme)
}

// --- The tour ----------------------------------------------------------------

const card = document.getElementById('scene-card') as HTMLElement
const tabs = document.getElementById('scene-tabs') as HTMLElement
const progress = document.getElementById('tour-progress') as HTMLElement
const playButton = document.getElementById('tour-toggle') as HTMLButtonElement
const themeButton = document.getElementById('theme-toggle') as HTMLButtonElement

for (const [i, scene] of SCENES.entries()) {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = scene.label
  button.title = `${scene.label} (${i + 1})`
  button.dataset.index = String(i)
  button.addEventListener('click', () => {
    setTouring(false)
    go(i)
  })
  tabs.appendChild(button)
}
themeButton.title = 'Switch light and dark (T)'

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

const JS_KEYWORDS = new Set([
  'new', 'const', 'let', 'var', 'import', 'from', 'export', 'return',
  'await', 'async', 'function', 'if', 'else', 'true', 'false', 'null', 'undefined',
])

/**
 * Lightweight zero-dependency O(n) TypeScript/JavaScript syntax highlighter for
 * the showcase code snippets. Escapes every token before wrapping in spans.
 */
function highlightCode(source: string): string {
  const len = source.length
  let i = 0
  let out = ''
  const wrap = (cls: string, text: string): string => `<span class="${cls}">${escapeHtml(text)}</span>`
  const isDigit = (c: number): boolean => c >= 48 && c <= 57
  const isIdentStart = (c: number): boolean =>
    (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36
  const isIdent = (c: number): boolean => isIdentStart(c) || isDigit(c)

  while (i < len) {
    const ch = source[i]!
    const code = source.charCodeAt(i)

    // Line comment
    if (ch === '/' && source[i + 1] === '/') {
      const start = i
      while (i < len && source[i] !== '\n') i++
      out += wrap('tok-comment', source.slice(start, i))
      continue
    }

    // Block comment
    if (ch === '/' && source[i + 1] === '*') {
      const start = i
      i += 2
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i++
      i = Math.min(len, i + 2)
      out += wrap('tok-comment', source.slice(start, i))
      continue
    }

    // Single, double, or template string
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch
      const start = i++
      while (i < len) {
        if (source[i] === '\\') {
          i += 2
          continue
        }
        if (source[i] === quote) {
          i++
          break
        }
        i++
      }
      out += wrap('tok-string', source.slice(start, i))
      continue
    }

    // Number (including negative numbers)
    if (isDigit(code) || (ch === '-' && i + 1 < len && isDigit(source.charCodeAt(i + 1)))) {
      const start = i++
      while (i < len && isDigit(source.charCodeAt(i))) i++
      if (source[i] === '.' && i + 1 < len && isDigit(source.charCodeAt(i + 1))) {
        i++
        while (i < len && isDigit(source.charCodeAt(i))) i++
      }
      out += wrap('tok-number', source.slice(start, i))
      continue
    }

    // Identifier, keyword, property key, constructor, or function/method call
    if (isIdentStart(code)) {
      const start = i++
      while (i < len && isIdent(source.charCodeAt(i))) i++
      const tok = source.slice(start, i)
      let cls = ''
      if (JS_KEYWORDS.has(tok)) {
        cls = 'tok-keyword'
      }
      else {
        let j = i
        while (j < len && (source[j] === ' ' || source[j] === '\t')) j++
        const next = source[j]
        if (next === '(')
          cls = code >= 65 && code <= 90 ? 'tok-type' : 'tok-fn'
        else if (next === ':')
          cls = 'tok-prop'
        else if (code >= 65 && code <= 90)
          cls = 'tok-type'
      }
      out += cls ? wrap(cls, tok) : escapeHtml(tok)
      continue
    }

    // Punctuation
    if ('{}()[].:,;'.includes(ch)) {
      out += wrap('tok-punct', ch)
      i++
      continue
    }

    out += escapeHtml(ch)
    i++
  }

  return out
}

const COPY_ICON = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V3.5a1.5 1.5 0 0 0-1.5-1.5H3.5A1.5 1.5 0 0 0 2 3.5V9a1.5 1.5 0 0 0 1.5 1.5h2"/></svg>`
const CHECK_ICON = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5"/></svg>`

function renderCard(scene: Scene): void {
  card.classList.remove('show')
  // Restart the fade-in on every scene.
  void card.offsetWidth
  card.innerHTML = `
    <div class="eyebrow">${escapeHtml(scene.label)}</div>
    <h2>${escapeHtml(scene.title)}</h2>
    <p>${escapeHtml(scene.body)}</p>
    <pre><code>${highlightCode(scene.code)}</code><button class="copy-code" type="button" aria-label="Copy code" title="Copy code">${COPY_ICON}</button></pre>`
  const copyBtn = card.querySelector<HTMLButtonElement>('.copy-code')
  copyBtn?.addEventListener('click', () => {
    navigator.clipboard?.writeText(scene.code).catch(() => {})
    copyBtn.classList.add('copied')
    copyBtn.innerHTML = CHECK_ICON
    copyBtn.title = 'Copied'
    setTimeout(() => {
      copyBtn.classList.remove('copied')
      copyBtn.innerHTML = COPY_ICON
      copyBtn.title = 'Copy code'
    }, 1400)
  })
  card.classList.add('show')
  for (const button of tabs.querySelectorAll<HTMLButtonElement>('button'))
    button.classList.toggle('active', Number(button.dataset.index) === index)
}

let flights = 0
let stepTimer: ReturnType<typeof setTimeout> | undefined
let stepStarted = 0

function scheduleNext(): void {
  clearTimeout(stepTimer)
  progress.style.transition = 'none'
  progress.style.width = '0%'
  if (!touring)
    return
  stepStarted = performance.now()
  void progress.offsetWidth
  progress.style.transition = `width ${TOUR_STEP_MS}ms linear`
  progress.style.width = '100%'
  stepTimer = setTimeout(() => go((index + 1) % SCENES.length), TOUR_STEP_MS)
}

function go(i: number): void {
  index = i
  const scene = SCENES[i]!
  renderCard(scene)
  arrived = false
  syncTerrain()
  const flight = ++flights
  map.once('moveend', () => {
    if (flight !== flights)
      return
    arrived = true
    syncTerrain()
  })
  const far = map.getZoom() > 8 && scene.zoom > 8
  map.flyTo(scene.center, scene.zoom, {
    pitch: scene.pitch,
    bearing: scene.bearing,
    duration: reduceMotion ? 1 : far ? 3800 : 2800,
    essential: !reduceMotion,
  })
  scheduleNext()
}

function setTouring(on: boolean): void {
  touring = on
  playButton.classList.toggle('playing', on)
  playButton.setAttribute('aria-label', on ? 'Pause the tour' : 'Play the tour')
  playButton.title = on ? 'Pause the tour (Space)' : 'Play the tour (Space)'
  if (on)
    go((index + 1) % SCENES.length)
  else
    scheduleNext()
}

playButton.addEventListener('click', () => setTouring(!touring))
themeButton.addEventListener('click', () => {
  theme = theme === 'dark' ? 'light' : 'dark'
  void applyTheme()
})

// Keyboard shortcuts when not typing in search: 1–5 pick a scene, [ / ] step
// scenes, Space toggles the tour, and T swaps light/dark theme.
window.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement | null
  if (event.metaKey || event.ctrlKey || event.altKey)
    return
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable))
    return
  if (event.key >= '1' && event.key <= String(SCENES.length)) {
    event.preventDefault()
    setTouring(false)
    go(Number(event.key) - 1)
  }
  else if (event.key === '[') {
    event.preventDefault()
    setTouring(false)
    go((index - 1 + SCENES.length) % SCENES.length)
  }
  else if (event.key === ']') {
    event.preventDefault()
    setTouring(false)
    go((index + 1) % SCENES.length)
  }
  else if (event.key === ' ' && !target?.closest('button')) {
    event.preventDefault()
    setTouring(!touring)
  }
  else if (event.key === 't' || event.key === 'T') {
    event.preventDefault()
    theme = theme === 'dark' ? 'light' : 'dark'
    void applyTheme()
  }
  else if (event.key === 'r' || event.key === 'R') {
    event.preventDefault()
    go(index)
  }
})

// Pause the tour timer and globe spin while the tab is hidden so background
// tabs burn zero CPU or tile bandwidth, and resume cleanly when visible again.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearTimeout(stepTimer)
    stepTimer = undefined
    if (spinFrame) {
      cancelAnimationFrame(spinFrame)
      spinFrame = 0
    }
  }
  else {
    if (touring)
      scheduleNext()
    if (spinning && SCENES[index]!.spin)
      startSpin()
  }
})

// The reader taking the map stops the tour: they are exploring now.
const container = map.getContainer()
for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown'] as const) {
  container.addEventListener(type, (event) => {
    const target = event.target as HTMLElement | null
    if (target?.closest('.tsmap-control'))
      return
    if (touring)
      setTouring(false)
    stopSpin()
  }, { passive: true })
}

// --- A slow spin while the globe scene is idle --------------------------------

let spinning = !reduceMotion && !!first.spin
let spinFrame = 0
let lastFrame = 0
function startSpin(): void {
  if (spinFrame || !spinning || !SCENES[index]!.spin)
    return
  lastFrame = 0
  spinFrame = requestAnimationFrame(spin)
}
function stopSpin(): void {
  spinning = false
  if (spinFrame) {
    cancelAnimationFrame(spinFrame)
    spinFrame = 0
  }
}
function spin(now: number): void {
  spinFrame = 0
  const scene = SCENES[index]!
  if (!spinning || !scene.spin)
    return
  const dt = lastFrame ? Math.min(now - lastFrame, 64) / 1000 : 0
  lastFrame = now
  if (map.getZoom() < 3 && !map.isEasing() && !(map as unknown as { _animatingZoom?: boolean })._animatingZoom && now - stepStarted > 400) {
    const c = map.getCenter()
    map.setView([c.lat, c.lng + SPIN_DEG_PER_SEC * dt], map.getZoom(), { animate: false })
  }
  spinFrame = requestAnimationFrame(spin)
}
map.on('movestart', () => {
  // Re-arm the spin whenever the tour comes back to the globe.
  if (SCENES[index]!.spin && touring && !reduceMotion) {
    spinning = true
    startSpin()
  }
  else if (!SCENES[index]!.spin) {
    stopSpin()
  }
})
map.on('moveend', () => {
  if (SCENES[index]!.spin && spinning)
    startSpin()
})

void applyTheme()
renderCard(first)
playButton.classList.toggle('playing', touring)
playButton.setAttribute('aria-label', touring ? 'Pause the tour' : 'Play the tour')
playButton.title = touring ? 'Pause the tour (Space)' : 'Play the tour (Space)'
scheduleNext()
startSpin()

const scope = globalThis as unknown as { demo: unknown }
scope.demo = { map, go, scenes: SCENES }
