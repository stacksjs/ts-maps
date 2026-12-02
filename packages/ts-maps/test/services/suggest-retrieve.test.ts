import type { GeocoderProvider, GeocoderRetrieveOptions, GeocoderSuggestOptions, GeocodingResult, GeocodingSuggestion } from '../../src/core-map/services/types'
import { afterEach, describe, expect, test } from 'bun:test'
import { control, Map } from '../../src/core-map'
import { SearchEngine } from '../../src/core-map/search'
import { createSessionToken, GeocoderChain, GeocoderSession, hasSuggest } from '../../src/core-map/services'

function makeMap(): Map {
  const container = document.createElement('div')
  container.style.width = '800px'
  container.style.height = '600px'
  document.body.appendChild(container)
  const map = new Map(container, { zoomAnimation: false })
  map.setView([0, 0], 5)
  return map
}

const FULL: GeocodingResult = {
  text: '1600 Pennsylvania Ave NW, Washington, DC',
  center: { lat: 38.8977, lng: -77.0365 },
  placeType: 'address',
  properties: { housenumber: '1600', street: 'Pennsylvania Ave NW', city: 'Washington' },
}

/** A provider with the suggest/retrieve pair that records every call. */
class SuggestingProvider implements GeocoderProvider {
  name = 'suggesting'
  searches: string[] = []
  suggests: Array<{ query: string, opts?: GeocoderSuggestOptions }> = []
  retrieves: Array<{ id: string, opts?: GeocoderRetrieveOptions }> = []

  async search(query: string): Promise<GeocodingResult[]> {
    this.searches.push(query)
    return [FULL]
  }

  async reverse(): Promise<GeocodingResult[]> {
    return []
  }

  async suggest(query: string, opts?: GeocoderSuggestOptions): Promise<GeocodingSuggestion[]> {
    this.suggests.push({ query, opts })
    return [
      { id: 'a1', text: '1600 Pennsylvania Ave NW', secondaryText: 'Washington, DC', placeType: 'address' },
      { id: 'a2', text: '1600 Penn St', secondaryText: 'Philadelphia, PA', center: { lat: 39.95, lng: -75.16 } },
    ]
  }

  async retrieve(id: string, opts?: GeocoderRetrieveOptions): Promise<GeocodingResult | null> {
    this.retrieves.push({ id, opts })
    return id === 'a1' ? FULL : null
  }
}

class PlainProvider implements GeocoderProvider {
  name = 'plain'
  calls = 0
  async search(): Promise<GeocodingResult[]> {
    this.calls++
    return [{ text: 'Plain Place, Somewhere', center: { lat: 1, lng: 2 } }]
  }

  async reverse(): Promise<GeocodingResult[]> {
    return []
  }
}

function type(geocoder: any, text: string): void {
  geocoder._input.value = text
  geocoder._input.dispatchEvent(new Event('input'))
}

const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0))

afterEach(() => {
  document.body.innerHTML = ''
})

describe('createSessionToken', () => {
  test('is random and opaque', () => {
    const tokens = new Set(Array.from({ length: 50 }, () => createSessionToken()))
    expect(tokens.size).toBe(50)
    for (const token of tokens)
      expect(token.length).toBeGreaterThanOrEqual(32)
  })
})

describe('GeocoderSession', () => {
  test('keeps one token until it ends or goes idle', () => {
    let now = 0
    const session = new GeocoderSession({ idleTimeout: 1000, now: () => now })
    const first = session.token()
    now = 900
    expect(session.token()).toBe(first)
    now = 1800 // 900 ms after the last call: still the same session
    expect(session.token()).toBe(first)
    now = 2801 // idle for longer than the timeout
    const second = session.token()
    expect(second).not.toBe(first)
    session.end()
    expect(session.active).toBeUndefined()
    expect(session.token()).not.toBe(second)
  })
})

describe('hasSuggest', () => {
  test('needs both halves of the pair', () => {
    expect(hasSuggest(new SuggestingProvider())).toBe(true)
    expect(hasSuggest(new PlainProvider())).toBe(false)
    expect(hasSuggest({ name: 'x', search: async () => [], reverse: async () => [], suggest: async () => [] })).toBe(false)
    expect(hasSuggest(null)).toBe(false)
  })
})

describe('GeocoderControl with suggest/retrieve', () => {
  test('typing calls only suggest; choosing calls retrieve once, all under one token', async () => {
    const provider = new SuggestingProvider()
    const map = makeMap()
    const geocoder: any = control.geocoder({ provider, debounce: 0, flyTo: false, marker: false }).addTo(map)
    const events: any = {}
    map.on('geocoderesults', (e: any) => { events.results = e })
    map.on('geocodeselect', (e: any) => { events.select = e })

    type(geocoder, '1600')
    await flush()
    type(geocoder, '1600 penn')
    await flush()

    expect(provider.searches.length).toBe(0)
    expect(provider.suggests.length).toBe(2)
    const token = provider.suggests[0].opts?.sessionToken
    expect(token).toBeTruthy()
    expect(provider.suggests[1].opts?.sessionToken).toBe(token)

    const items = geocoder._list.querySelectorAll('li')
    expect(items.length).toBe(2)
    expect(items[0].textContent).toContain('1600 Pennsylvania Ave NW')
    expect(items[0].textContent).toContain('Washington, DC')
    // The suggestions are reported; those with a centre also as results.
    expect(events.results.suggestions.length).toBe(2)
    expect(events.results.results.length).toBe(1)

    geocoder.select(0)
    await flush()
    expect(provider.retrieves.length).toBe(1)
    expect(provider.retrieves[0].id).toBe('a1')
    expect(provider.retrieves[0].opts?.sessionToken).toBe(token)
    expect(events.select.result).toEqual(FULL)
    expect(map.getCenter().lat).toBeCloseTo(38.8977, 3)
    expect(geocoder._input.value).toBe(FULL.text)

    // The next session has a new token.
    type(geocoder, '10 downing')
    await flush()
    expect(provider.suggests[2].opts?.sessionToken).not.toBe(token)
  })

  test('the token rotates on clear and after the idle timeout', async () => {
    const provider = new SuggestingProvider()
    const geocoder: any = control.geocoder({ provider, debounce: 0, sessionTimeout: 1000 }).addTo(makeMap())
    // A fake clock for the session alone: mocking Date.now would reach the
    // map's own animations too.
    let now = 10_000
    geocoder._controller.session = new GeocoderSession({ idleTimeout: 1000, now: () => now })
    type(geocoder, 'abcd')
    await flush()
    const first = provider.suggests[0].opts?.sessionToken
    geocoder.clear()
    type(geocoder, 'abcd')
    await flush()
    const second = provider.suggests[1].opts?.sessionToken
    expect(second).not.toBe(first)

    now += 500
    type(geocoder, 'abcde')
    await flush()
    expect(provider.suggests[2].opts?.sessionToken).toBe(second)

    now += 1001
    type(geocoder, 'abcdef')
    await flush()
    expect(provider.suggests[3].opts?.sessionToken).not.toBe(second)
  })

  test('a retrieve with no result reports an error and moves nothing', async () => {
    const provider = new SuggestingProvider()
    const map = makeMap()
    const geocoder: any = control.geocoder({ provider, debounce: 0, marker: false }).addTo(map)
    let error: any
    let selected: any
    map.on('geocodeerror', (e: any) => { error = e })
    map.on('geocodeselect', (e: any) => { selected = e })
    type(geocoder, '1600')
    await flush()
    geocoder.select(1)
    await flush()
    expect(provider.retrieves[0].id).toBe('a2')
    expect(selected).toBeUndefined()
    expect(error.error).toBeInstanceOf(Error)
  })

  test('setProvider switches the provider from the next keystroke', async () => {
    const plain = new PlainProvider()
    const suggesting = new SuggestingProvider()
    const geocoder: any = control.geocoder({ provider: plain, debounce: 0 }).addTo(makeMap())
    type(geocoder, 'abcd')
    await flush()
    geocoder.setProvider(suggesting)
    type(geocoder, 'abcde')
    await flush()
    expect(plain.calls).toBe(1)
    expect(suggesting.suggests).toHaveLength(1)
    geocoder.setProvider(null)
    expect(geocoder._provider().name).toBe('photon')
  })

  test('a provider without suggest still searches', async () => {
    const provider = new PlainProvider()
    const map = makeMap()
    const geocoder: any = control.geocoder({ provider, debounce: 0, marker: false, flyTo: false }).addTo(map)
    let selected: any
    map.on('geocodeselect', (e: any) => { selected = e })
    type(geocoder, 'plain')
    await flush()
    expect(provider.calls).toBe(1)
    geocoder.select(0)
    expect(selected.result.text).toBe('Plain Place, Somewhere')
  })
})

describe('GeocoderChain suggest/retrieve', () => {
  test('has no suggest when no member does', () => {
    const chain = new GeocoderChain([new PlainProvider()])
    expect(hasSuggest(chain)).toBe(false)
  })

  test('forwards to the first member that has it, with the session token', async () => {
    const suggesting = new SuggestingProvider()
    const chain = new GeocoderChain([suggesting, new PlainProvider()])
    const suggestions = await chain.suggest!('1600', { sessionToken: 'tok' })
    expect(suggestions.map(s => s.id)).toEqual(['a1', 'a2'])
    expect(suggesting.suggests[0].opts?.sessionToken).toBe('tok')
    const result = await chain.retrieve!('a1', { sessionToken: 'tok' })
    expect(result).toEqual(FULL)
    expect(suggesting.retrieves[0].opts?.sessionToken).toBe('tok')
  })

  test('falls through to a member without suggest, whose results retrieve from memory', async () => {
    const failing = new SuggestingProvider()
    failing.suggest = async () => {
      throw new Error('down')
    }
    const plain = new PlainProvider()
    const chain = new GeocoderChain([failing, plain])
    const suggestions = await chain.suggest!('plain', { sessionToken: 'tok' })
    expect(suggestions).toHaveLength(1)
    expect(suggestions[0].text).toBe('Plain Place')
    expect(suggestions[0].secondaryText).toBe('Somewhere')
    const result = await chain.retrieve!(suggestions[0].id)
    expect(result?.text).toBe('Plain Place, Somewhere')
    expect(failing.retrieves.length).toBe(0)
  })

  test('keeps fallThroughOnEmpty', async () => {
    const empty = new SuggestingProvider()
    empty.suggest = async () => []
    const plain = new PlainProvider()
    expect(await new GeocoderChain([empty, plain]).suggest!('x')).toEqual([])
    expect(await new GeocoderChain([empty, plain], { fallThroughOnEmpty: true }).suggest!('x')).toHaveLength(1)
  })
})

describe('SearchEngine with suggest/retrieve', () => {
  const fakeMap = { getCenter: () => ({ lat: 38.9, lng: -77 }), _style: undefined }

  test('suggest uses suggest; search uses search; retrieve ends the session', async () => {
    const provider = new SuggestingProvider()
    const engine = new SearchEngine({ map: fakeMap, provider, offline: null })
    const places = await engine.suggest('1600 penn')
    expect(provider.searches.length).toBe(0)
    expect(provider.suggests.length).toBe(1)
    const token = provider.suggests[0].opts?.sessionToken
    const chosen = places.find(p => p.suggestionId === 'a1')!
    expect(chosen.address).toBe('Washington, DC')
    expect(chosen.centerUnknown).toBe(true)
    expect(chosen.distance).toBeUndefined()

    const full = await engine.retrieve(chosen)
    expect(provider.retrieves).toHaveLength(1)
    expect(provider.retrieves[0].opts?.sessionToken).toBe(token)
    expect(full?.suggestionId).toBeUndefined()
    expect(full?.center).toEqual(FULL.center)
    expect(full?.address).toBe('1600 Pennsylvania Ave NW, Washington')

    await engine.suggest('1600 penn')
    expect(provider.suggests[1].opts?.sessionToken).not.toBe(token)

    const results = await engine.search('1600 penn')
    expect(provider.searches).toEqual(['1600 penn'])
    expect(results.every(p => !p.suggestionId)).toBe(true)
  })

  test('a place that is not a suggestion comes back as it is', async () => {
    const engine = new SearchEngine({ map: fakeMap, provider: new SuggestingProvider(), offline: null })
    const place = { id: 'x', name: 'X', center: { lat: 0, lng: 0 }, kind: 'cafe', icon: 'cafe', source: 'map' as const, rank: 1 }
    expect(await engine.retrieve(place)).toBe(place)
  })

  test('the search control retrieves a chosen suggestion before showing it', async () => {
    const provider = new SuggestingProvider()
    const map = makeMap()
    const search: any = control.search({ provider, offline: null, recents: false }).addTo(map)
    const selected: any[] = []
    search.on?.('select', (e: any) => selected.push(e.place))
    const places = await search.engine.suggest('1600 penn')
    search.select(places.find((p: any) => p.suggestionId === 'a1'))
    await flush()
    await flush()
    expect(provider.retrieves).toHaveLength(1)
    expect(search.selected?.center).toEqual(FULL.center)
    expect(search.selected?.suggestionId).toBeUndefined()
  })
})
