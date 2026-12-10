// A self-hosted place search: GeoNames populated places in SQLite with an
// FTS5 index, ranked in process. It answers "San Diego", "san die",
// "Portland, ME", "München" and "Munich" without a network call, a key or a
// rate limit, and hands back the same GeocodingResult shape as every other
// ts-maps geocoder.

import type { GeocoderOptions, GeocoderProvider, GeocodingResult, LatLngLike } from '../core-map/services/types'
import type { GeoNamesSources } from './geonames'
import { Database } from 'bun:sqlite'
import { existsSync, renameSync, rmSync } from 'node:fs'
import { parseGeoNamesAdmin1, parseGeoNamesCountries } from './geonames'

export interface BuildGazetteerOptions {
  /** Leave out places smaller than this. Default 0: keep the whole dump. */
  minPopulation?: number
}

export interface GazetteerSearchOptions extends GeocoderOptions {
  // `limit`, `proximity`, `countries` and `bbox` are honoured; `language` is
  // not — every alternate name is searchable, and labels use the local name.
}

export interface GazetteerPlaceProperties {
  id: number
  name: string
  region: string | null
  regionCode: string | null
  country: string
  countryName: string | null
  population: number
  timezone: string | null
  /** Distance from `proximity` or the reverse-geocoded point, in km. */
  distanceKm?: number
}

interface PlaceRow {
  id: number
  name: string
  ascii: string
  canonical_name?: string | null
  canonical_ascii?: string | null
  region: string | null
  region_code: string | null
  country: string
  country_name: string | null
  lat: number
  lng: number
  population: number
  timezone: string | null
}

const SCHEMA_VERSION = '2'

const SCHEMA_TABLES = [
  `CREATE TABLE IF NOT EXISTS gazetteer_places (
    rank INTEGER PRIMARY KEY,
    id INTEGER NOT NULL,
    name TEXT NOT NULL,
    ascii TEXT NOT NULL,
    canonical_name TEXT NOT NULL,
    canonical_ascii TEXT NOT NULL,
    region TEXT,
    region_code TEXT,
    country TEXT NOT NULL,
    country_name TEXT,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    lat_cell INTEGER NOT NULL,
    lng_cell INTEGER NOT NULL,
    population INTEGER NOT NULL DEFAULT 0,
    feature TEXT,
    timezone TEXT
  )`,
  // Contentless: the names live in gazetteer_places; the index only has to
  // answer MATCH with rowids. Rowids are assigned in population DESC order so
  // FTS5 yields top-population matches first without a full-result sort.
  `CREATE VIRTUAL TABLE IF NOT EXISTS gazetteer_fts USING fts5(
    name, ascii, alternates,
    content='',
    tokenize='unicode61 remove_diacritics 2',
    prefix='2 3 4'
  )`,
  `CREATE TABLE IF NOT EXISTS gazetteer_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
]

const SCHEMA_INDEXES = [
  'CREATE INDEX IF NOT EXISTS gazetteer_places_cell ON gazetteer_places (lat_cell, lng_cell)',
  'CREATE INDEX IF NOT EXISTS gazetteer_places_lat_lng ON gazetteer_places (lat, lng)',
]

/**
 * Load GeoNames into `db`, replacing any gazetteer already there. One
 * transaction: a reader sees the old data or the new, never half of it.
 *
 * Scans lines by byte/char offsets and sorts compact `(pop, start, end)` spans
 * instead of materializing a full `GeoNamesPlace[]` + `alternates: string[]`
 * array, cutting peak build RAM by ~6-8x. Assigning `rank = 1..N` in
 * `population DESC` order lets FTS5 return matches already ordered by
 * population so prefix searches early-exit at `LIMIT 300`.
 */
export function buildGazetteer(db: Database, sources: GeoNamesSources, opts: BuildGazetteerOptions = {}): { places: number } {
  const minPopulation = opts.minPopulation ?? 0
  const regions = sources.admin1 ? parseGeoNamesAdmin1(sources.admin1) : new Map<string, string>()
  const countries = sources.countries ? parseGeoNamesCountries(sources.countries) : new Map<string, string>()

  const text = sources.cities
  const spans: Array<{ pop: number, start: number, end: number }> = []
  let pos = 0
  const len = text.length
  while (pos < len) {
    let end = text.indexOf('\n', pos)
    if (end === -1)
      end = len
    const lineEnd = end > pos && text.charCodeAt(end - 1) === 13 ? end - 1 : end
    if (lineEnd > pos) {
      // Quick tab scan to extract column 14 (population) and verify >= 18 cols
      // without allocating a `split('\t')` array per line on pass 1.
      let tabs = 0
      let popStart = -1
      let popEnd = -1
      for (let i = pos; i < lineEnd; i++) {
        if (text.charCodeAt(i) === 9) {
          tabs++
          if (tabs === 14)
            popStart = i + 1
          else if (tabs === 15)
            popEnd = i
        }
      }
      if (tabs >= 17) {
        const pop = popStart >= 0 && popEnd > popStart ? (Number(text.slice(popStart, popEnd)) || 0) : 0
        if (pop >= minPopulation)
          spans.push({ pop, start: pos, end: lineEnd })
      }
    }
    pos = end + 1
  }

  // Descending population order so sequential rowids match population DESC.
  spans.sort((a, b) => b.pop - a.pop)

  let count = 0
  db.transaction(() => {
    db.run('DROP TABLE IF EXISTS gazetteer_fts')
    db.run('DROP TABLE IF EXISTS gazetteer_places')
    db.run('DROP TABLE IF EXISTS gazetteer_meta')
    for (const statement of SCHEMA_TABLES)
      db.run(statement)

    const insertPlace = db.prepare(`INSERT INTO gazetteer_places
      (rank, id, name, ascii, canonical_name, canonical_ascii, region, region_code, country, country_name, lat, lng, lat_cell, lng_cell, population, feature, timezone)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    const insertName = db.prepare('INSERT INTO gazetteer_fts (rowid, name, ascii, alternates) VALUES (?, ?, ?, ?)')

    for (let i = 0; i < spans.length; i++) {
      const span = spans[i]!
      const f = text.slice(span.start, span.end).split('\t')
      if (f.length < 18)
        continue
      const id = Number(f[0])
      const lat = Number(f[4])
      const lng = Number(f[5])
      const name = f[1]
      if (!Number.isInteger(id) || !Number.isFinite(lat) || !Number.isFinite(lng) || !name)
        continue
      const ascii = f[2] || name
      const country = (f[8] ?? '').toUpperCase()
      const admin1 = f[10] ?? ''
      const regionCode = admin1 && admin1 !== '00' ? admin1 : null
      const alternates = f[3] ? f[3].replaceAll(',', ' ') : ''
      const rank = ++count
      const canonName = canonicalName(name)
      const canonAscii = ascii === name ? canonName : canonicalName(ascii)

      insertPlace.run(
        rank,
        id,
        name,
        ascii,
        canonName,
        canonAscii,
        regionCode ? regions.get(`${country}.${regionCode}`) ?? null : null,
        regionCode,
        country,
        countries.get(country) ?? null,
        lat,
        lng,
        Math.floor(lat * 2),
        Math.floor(lng * 2),
        span.pop,
        f[7] || null,
        f[17] || null,
      )
      insertName.run(rank, name, ascii, alternates)
    }

    // Build secondary indexes after bulk insert for faster, tighter B-trees.
    for (const statement of SCHEMA_INDEXES)
      db.run(statement)

    const setMeta = db.prepare('INSERT INTO gazetteer_meta (key, value) VALUES (?, ?)')
    setMeta.run('places', String(count))
    setMeta.run('schema_version', SCHEMA_VERSION)
    setMeta.run('built_at', new Date().toISOString())
  })()
  return { places: count }
}

/**
 * Build a gazetteer into its own database file. Written beside `path` and
 * renamed into place, so a server holding the old file open keeps working
 * and a failed build leaves the previous file untouched.
 */
export function buildGazetteerFile(path: string, sources: GeoNamesSources, opts: BuildGazetteerOptions = {}): { places: number } {
  const temp = `${path}.building`
  rmSync(temp, { force: true })
  const db = new Database(temp, { create: true })
  try {
    // Disposable build file: trade crash durability during build for 2-3x
    // faster inserts and bounded memory before atomic rename.
    db.run('PRAGMA journal_mode = DELETE')
    db.run('PRAGMA synchronous = OFF')
    db.run('PRAGMA temp_store = MEMORY')
    db.run('PRAGMA cache_size = -32000')
    const result = buildGazetteer(db, sources, opts)
    db.run('VACUUM')
    db.close()
    renameSync(temp, path)
    return result
  }
  catch (error) {
    db.close()
    rmSync(temp, { force: true })
    throw error
  }
}

const PLACE_MARKS_RE = /\p{M}+/gu
const PLACE_NON_ALNUM_RE = /[^\p{L}\p{N}]+/gu

// Lookup table for ASCII 0..127: folded byte (a-z / 0-9), or 0 for any separator.
const PLACE_ASCII_FOLD = new Uint8Array(128)
for (let c = 48; c <= 57; c++) PLACE_ASCII_FOLD[c] = c
for (let c = 65; c <= 90; c++) PLACE_ASCII_FOLD[c] = c + 32
for (let c = 97; c <= 122; c++) PLACE_ASCII_FOLD[c] = c

let placeAsciiBuf = typeof Buffer !== 'undefined' ? Buffer.allocUnsafe(256) : null
const placeCodeScratch: number[] = []

function decodeAsciiFold(pos: number, buf: Uint8Array | null): string {
  if (pos === 0)
    return ''
  if (buf !== null)
    return (buf as Buffer).toString('latin1', 0, pos)
  const out = String.fromCharCode(...placeCodeScratch)
  placeCodeScratch.length = 0
  return out
}

/** Lowercase, strip accents, and reduce everything else to single spaces. */
export function normalizePlaceText(text: string): string {
  const len = text.length
  if (len === 0)
    return ''

  // Single-pass pure-ASCII fast path: returns `text` unchanged when already
  // normalized, or folds ASCII into a flat byte buffer with zero intermediate strings.
  let prevSpace = true
  let dirtyAt = -1
  for (let i = 0; i < len; i++) {
    const c = text.charCodeAt(i)
    if (c >= 0x80) {
      dirtyAt = -2
      break
    }
    if ((c >= 97 && c <= 122) || (c >= 48 && c <= 57)) {
      prevSpace = false
    }
    else if (c === 32 && !prevSpace) {
      prevSpace = true
    }
    else {
      dirtyAt = i
      break
    }
  }
  if (dirtyAt === -1)
    return prevSpace ? text.slice(0, len - 1) : text

  if (dirtyAt >= 0) {
    let isAscii = true
    let space = prevSpace
    if (placeAsciiBuf !== null) {
      if (len > placeAsciiBuf.length)
        placeAsciiBuf = Buffer.allocUnsafe(Math.max(len, placeAsciiBuf.length * 2))
      const buf = placeAsciiBuf
      let pos = dirtyAt
      for (let j = 0; j < dirtyAt; j++)
        buf[j] = text.charCodeAt(j)
      for (let i = dirtyAt; i < len; i++) {
        const c = text.charCodeAt(i)
        if (c >= 0x80) {
          isAscii = false
          break
        }
        const mapped = PLACE_ASCII_FOLD[c]!
        if (mapped !== 0) {
          buf[pos++] = mapped
          space = false
        }
        else if (!space) {
          buf[pos++] = 32
          space = true
        }
      }
      if (isAscii) {
        if (space && pos > 0)
          pos--
        return decodeAsciiFold(pos, buf)
      }
    }
    else {
      placeCodeScratch.length = 0
      for (let j = 0; j < dirtyAt; j++)
        placeCodeScratch.push(text.charCodeAt(j))
      for (let i = dirtyAt; i < len; i++) {
        const c = text.charCodeAt(i)
        if (c >= 0x80) {
          isAscii = false
          break
        }
        const mapped = PLACE_ASCII_FOLD[c]!
        if (mapped !== 0) {
          placeCodeScratch.push(mapped)
          space = false
        }
        else if (!space) {
          placeCodeScratch.push(32)
          space = true
        }
      }
      if (isAscii) {
        if (space && placeCodeScratch.length > 0)
          placeCodeScratch.pop()
        return decodeAsciiFold(placeCodeScratch.length, null)
      }
      placeCodeScratch.length = 0
    }
  }

  return text
    .normalize('NFKD')
    .replace(PLACE_MARKS_RE, '')
    .toLowerCase()
    .replace(PLACE_NON_ALNUM_RE, ' ')
    .trim()
}

/**
 * Words people shorten, both ways round: GeoNames names St. George, Utah
 * "Saint George" while a smaller Ontario town is literally "St. George", so
 * without this the abbreviation someone typed picks the wrong one.
 */
const WORD_FORMS: Record<string, string> = {
  st: 'saint',
  ste: 'sainte',
  mt: 'mount',
  ft: 'fort',
  pt: 'point',
}

const WORD_FORMS_REVERSE: Record<string, string> = {
  saint: 'st',
  sainte: 'ste',
  mount: 'mt',
  fort: 'ft',
  point: 'pt',
}

/** A normalized name with the short forms written out, for comparing. */
function canonicalName(text: string): string {
  return normalizePlaceText(text)
    .split(' ')
    .map(word => WORD_FORMS[word] ?? word)
    .join(' ')
}

/** FTS5 term for one query word, matching its short and long form alike. */
function ftsTerm(token: string, prefix: boolean): string {
  const star = prefix ? '*' : ''
  const alternative = WORD_FORMS[token] ?? WORD_FORMS_REVERSE[token]
  return alternative
    ? `("${token}"${star} OR "${alternative}"${star})`
    : `"${token}"${star}`
}

/** Short forms people type for a country, beyond its ISO code and name. */
const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'US',
  america: 'US',
  uk: 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  holland: 'NL',
}

const EARTH_RADIUS_KM = 6371

export function haversineKm(a: LatLngLike, b: LatLngLike): number {
  const toRad = Math.PI / 180
  const dLat = (b.lat - a.lat) * toRad
  const dLng = (b.lng - a.lng) * toRad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

export class Gazetteer implements GeocoderProvider {
  name: string = 'gazetteer'
  readonly db: Database
  private ownsDb: boolean
  private schemaV2?: boolean

  /** Open a gazetteer file read-only, or wrap a database you already hold. */
  constructor(source: string | Database) {
    if (typeof source === 'string') {
      if (!existsSync(source))
        throw new Error(`No gazetteer at ${source}; build one with buildGazetteerFile()`)
      this.db = new Database(source, { readonly: true })
      this.ownsDb = true
      // Keep user-space cache modest and let the OS page cache serve reads via
      // mmap (reclaimable under memory pressure on small servers).
      this.db.run('PRAGMA query_only = ON')
      this.db.run('PRAGMA cache_size = -16000')
      this.db.run('PRAGMA mmap_size = 268435456')
    }
    else {
      this.db = source
      this.ownsDb = false
    }
  }

  private isV2(): boolean {
    if (this.schemaV2 !== undefined)
      return this.schemaV2
    try {
      const row = this.db.query('SELECT value FROM gazetteer_meta WHERE key = \'schema_version\'').get() as { value: string } | null
      this.schemaV2 = row?.value === SCHEMA_VERSION
      return this.schemaV2
    }
    catch {
      return false
    }
  }

  /** How many places are loaded; 0 when the tables are missing. */
  get size(): number {
    try {
      const row = this.db.query('SELECT value FROM gazetteer_meta WHERE key = \'places\'').get() as { value: string } | null
      return row ? Number(row.value) : 0
    }
    catch {
      return 0
    }
  }

  async search(query: string, opts: GazetteerSearchOptions = {}): Promise<GeocodingResult[]> {
    return this.searchSync(query, opts)
  }

  /**
   * Ranked place search. The text before the first comma names the place;
   * anything after qualifies it — "Portland, ME", "Paris, France",
   * "Springfield, Illinois, USA".
   */
  searchSync(query: string, opts: GazetteerSearchOptions = {}): GeocodingResult[] {
    const limit = clampLimit(opts.limit)
    const [head, ...rest] = query.split(',')
    const typed = normalizePlaceText(head ?? '')
    const qualifiers = rest.map(normalizePlaceText).filter(Boolean)
    const tokens = typed.split(' ').filter(Boolean)
    if (!tokens.length || typed.length < 2)
      return []
    const primary = canonicalName(typed)
    const words = primary.split(' ')

    // Every word must match, the last as a prefix so typing "san die" works.
    // Cap token count so pathological long queries cannot trigger expensive
    // multi-clause FTS5 scans. Explicit AND: FTS5 has no implicit AND after a
    // parenthesised group.
    const capped = tokens.slice(0, 8)
    const match = capped
      .map((token, i) => ftsTerm(token, i === capped.length - 1))
      .join(' AND ')

    const where = ['gazetteer_fts MATCH ?']
    const params: (string | number)[] = [match]
    if (opts.countries?.length) {
      const uniqueCountries = [...new Set(opts.countries.map(c => c.toUpperCase()))].slice(0, 20)
      where.push(`p.country IN (${uniqueCountries.map(() => '?').join(', ')})`)
      params.push(...uniqueCountries)
    }
    if (opts.bbox) {
      const [w, s, e, n] = opts.bbox
      where.push('p.lat BETWEEN ? AND ?')
      params.push(s, n)
      if (w <= e) {
        where.push('p.lng BETWEEN ? AND ?')
        params.push(w, e)
      }
      else {
        where.push('(p.lng >= ? OR p.lng <= ?)')
        params.push(w, e)
      }
    }

    const v2 = this.isV2()
    const sql = v2
      ? `SELECT p.id, p.name, p.ascii, p.canonical_name, p.canonical_ascii, p.region, p.region_code, p.country, p.country_name,
          p.lat, p.lng, p.population, p.timezone
        FROM gazetteer_fts JOIN gazetteer_places p ON p.rank = gazetteer_fts.rowid
        WHERE ${where.join(' AND ')}
        LIMIT 300`
      : `SELECT p.id, p.name, p.ascii, p.region, p.region_code, p.country, p.country_name,
          p.lat, p.lng, p.population, p.timezone
        FROM gazetteer_fts JOIN gazetteer_places p ON p.id = gazetteer_fts.rowid
        WHERE ${where.join(' AND ')}
        ORDER BY p.population DESC
        LIMIT 300`

    let rows: PlaceRow[]
    try {
      // Avoid polluting Bun's statement cache for dynamic IN(...) country lists.
      if (opts.countries?.length) {
        const stmt = this.db.prepare(sql)
        try {
          rows = stmt.all(...params) as PlaceRow[]
        }
        finally {
          stmt.finalize()
        }
      }
      else {
        rows = this.db.query(sql).all(...params) as PlaceRow[]
      }
    }
    catch {
      // Missing tables (never built) or a query FTS5 rejects: no results,
      // not a 500 in the middle of someone typing.
      return []
    }

    const normCache = qualifiers.length > 0 ? new Map<string, string>() : null
    const cachedNorm = (raw: string | null): string => {
      if (!raw)
        return ''
      let hit = normCache!.get(raw)
      if (hit === undefined) {
        hit = normalizePlaceText(raw)
        normCache!.set(raw, hit)
      }
      return hit
    }

    const scored = rows.map((row) => {
      const name = row.canonical_name ?? canonicalName(row.name)
      const ascii = row.canonical_ascii ?? (row.ascii === row.name ? name : canonicalName(row.ascii))
      let score = Math.log10(row.population + 1)

      if (name === primary || ascii === primary) {
        score += 4
      }
      else if (name.startsWith(primary) || ascii.startsWith(primary)) {
        score += 2
      }
      else {
        const nameWords = name.split(' ')
        const asciiWords = ascii === name ? nameWords : ascii.split(' ')
        if (!words.every(w => wordsStartWith(nameWords, w) || wordsStartWith(asciiWords, w)))
          score -= 3 // matched only through an alternate name, some of them odd
      }

      if (qualifiers.length > 0) {
        const countryLower = row.country.toLowerCase()
        const regionCodeLower = row.region_code ? row.region_code.toLowerCase() : null
        let regionNorm: string | undefined
        let countryNorm: string | undefined
        for (let qi = 0; qi < qualifiers.length; qi++) {
          const q = qualifiers[qi]!
          let matched = q === countryLower || COUNTRY_ALIASES[q] === row.country || (regionCodeLower !== null && q === regionCodeLower)
          if (!matched) {
            if (regionNorm === undefined) {
              regionNorm = cachedNorm(row.region)
              countryNorm = cachedNorm(row.country_name)
            }
            matched = q === regionNorm || q === countryNorm
              || (q.length >= 3 && (regionNorm.startsWith(q) || countryNorm!.startsWith(q)))
          }
          score += matched ? 4 : -4
        }
      }

      let distanceKm: number | undefined
      if (opts.proximity) {
        distanceKm = haversineKm(opts.proximity, row)
        score -= Math.min(4, distanceKm / 250)
      }
      return { row, score, distanceKm }
    })

    scored.sort((a, b) => b.score - a.score || b.row.population - a.row.population)
    const top = scored.slice(0, limit)
    const best = top[0]?.score ?? 1
    return top.map(({ row, score, distanceKm }) => toResult(row, {
      relevance: best > 0 ? Math.max(0, Math.min(1, score / best)) : 0,
      distanceKm,
    }))
  }

  async reverse(center: LatLngLike, opts: GeocoderOptions = {}): Promise<GeocodingResult[]> {
    return this.reverseSync(center, opts)
  }

  /** The nearest places to a point, within 50 km. */
  reverseSync(center: LatLngLike, opts: GeocoderOptions = {}): GeocodingResult[] {
    if (!Number.isFinite(center.lat) || !Number.isFinite(center.lng))
      return []
    const limit = clampLimit(opts.limit ?? 1)
    const radiusKm = 50
    const dLat = radiusKm / 111
    const dLng = radiusKm / (111 * Math.max(0.01, Math.cos(center.lat * Math.PI / 180)))
    const minLat = center.lat - dLat
    const maxLat = center.lat + dLat
    const minLng = center.lng - dLng
    const maxLng = center.lng + dLng
    let rows: PlaceRow[]
    try {
      if (minLng < -180 || maxLng > 180) {
        const wrapWest = minLng < -180 ? minLng + 360 : minLng
        const wrapEast = maxLng > 180 ? maxLng - 360 : maxLng
        rows = this.db.query(`SELECT id, name, ascii, region, region_code, country, country_name, lat, lng, population, timezone
          FROM gazetteer_places
          WHERE lat BETWEEN ? AND ? AND (lng >= ? OR lng <= ?)`)
          .all(minLat, maxLat, wrapWest, wrapEast) as PlaceRow[]
      }
      else if (this.isV2()) {
        const minLatCell = Math.floor(minLat * 2)
        const maxLatCell = Math.floor(maxLat * 2)
        const minLngCell = Math.floor(minLng * 2)
        const maxLngCell = Math.floor(maxLng * 2)
        rows = this.db.query(`SELECT id, name, ascii, region, region_code, country, country_name, lat, lng, population, timezone
          FROM gazetteer_places
          WHERE lat_cell BETWEEN ? AND ? AND lng_cell BETWEEN ? AND ?
            AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?`)
          .all(minLatCell, maxLatCell, minLngCell, maxLngCell, minLat, maxLat, minLng, maxLng) as PlaceRow[]
      }
      else {
        rows = this.db.query(`SELECT id, name, ascii, region, region_code, country, country_name, lat, lng, population, timezone
          FROM gazetteer_places
          WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?`)
          .all(minLat, maxLat, minLng, maxLng) as PlaceRow[]
      }
    }
    catch {
      return []
    }
    return rows
      .map(row => ({ row, distanceKm: haversineKm(center, row) }))
      .filter(r => r.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, limit)
      .map(({ row, distanceKm }) => toResult(row, { distanceKm }))
  }

  close(): void {
    if (this.ownsDb)
      this.db.close()
  }
}

function clampLimit(limit: number | undefined): number {
  const n = Math.floor(Number(limit ?? 5))
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), 25) : 5
}

function wordsStartWith(words: readonly string[], token: string): boolean {
  for (let i = 0; i < words.length; i++) {
    if (words[i]!.startsWith(token))
      return true
  }
  return false
}

function toResult(row: PlaceRow, extra: { relevance?: number, distanceKm?: number }): GeocodingResult {
  const properties: GazetteerPlaceProperties = {
    id: row.id,
    name: row.name,
    region: row.region,
    regionCode: row.region_code,
    country: row.country,
    countryName: row.country_name,
    population: row.population,
    timezone: row.timezone,
  }
  if (extra.distanceKm !== undefined)
    properties.distanceKm = Math.round(extra.distanceKm * 10) / 10
  const result: GeocodingResult = {
    text: [row.name, row.region, row.country_name ?? row.country].filter(Boolean).join(', '),
    center: { lat: row.lat, lng: row.lng },
    placeType: 'place',
    properties: properties as unknown as Record<string, unknown>,
  }
  if (extra.relevance !== undefined)
    result.relevance = Math.round(extra.relevance * 1000) / 1000
  return result
}
