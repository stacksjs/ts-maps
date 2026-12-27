import { describe, expect, test } from 'bun:test'
import { labelKeys } from '../src/core-map/offline/plan'
import { styles } from '../src/core-map'
import { validateStyle } from '../src/core-map/style-spec'
import { evaluate } from '../src/core-map/style-spec/expressions'

const say = (field: unknown, properties: Record<string, unknown>): string => String(evaluate(field, { zoom: 5, feature: { type: 1, properties } }))
const field = (style: any, id: string): unknown => style.layers.find((l: any) => l.id === id).layout['text-field']

const GERMANY = { 'name': 'Deutschland', 'name:latin': 'Deutschland', 'name:en': 'Germany', 'name_en': 'Germany', 'name_de': 'Deutschland' }
const ATHENS = { 'name': 'Αθήνα', 'name:latin': 'Athína', 'name:en': 'Athens', 'name_de': 'Athen' }
const ERMOU = { 'name': 'Ερμού', 'name:latin': 'Ermoú' }

describe('the name on a label', () => {
  test('is the local one, and the first of several', () => {
    const label = styles.labelName()
    expect(say(label, GERMANY)).toBe('Deutschland')
    expect(say(label, { name: 'América do Sul;América del Sur' })).toBe('América do Sul')
    expect(say(label, {})).toBe('')
  })

  test('is in the language asked for, else in letters its readers know, else the local one', () => {
    expect(say(styles.labelName('en'), GERMANY)).toBe('Germany')
    expect(say(styles.labelName('de'), ATHENS)).toBe('Athen')
    expect(say(styles.labelName('de-AT'), ATHENS)).toBe('Athen')
    expect(say(styles.labelName('en'), ERMOU)).toBe('Ermoú')
    expect(say(styles.labelName('el'), ERMOU)).toBe('Ερμού')
    expect(say(styles.labelName('fr'), { name: 'Ulm' })).toBe('Ulm')
    expect(() => styles.labelName('German')).toThrow('Not a language')
  })

  test('is so in every label of every built-in style', () => {
    const url = 'https://tiles.example.com/tiles.json'
    for (const style of [styles.light({ url, language: 'en' }), styles.dark({ url, language: 'en' }), styles.delivery({ url, language: 'en' }), styles.transit({ url, language: 'en' }), styles.theme('nord', { url, language: 'en' }), styles.mapshq({ language: 'en' })]) {
      const labels = style.layers.filter((l: any) => l.layout?.['text-field'] !== undefined) as any[]
      expect(labels.length).toBeGreaterThan(4)
      for (const label of labels)
        expect(say(label.layout['text-field'], GERMANY).toLowerCase()).toBe('germany')
      expect(validateStyle(style as any)).toEqual([])
    }
    expect(styles.light({ url }).layers.map(l => l.id)).toEqual(styles.light({ url, language: 'en' }).layers.map(l => l.id))
  })

  test('is what an offline download looks for', () => {
    expect(labelKeys(styles.mapshq({ language: 'de' }).layers as any[])).toEqual(['name:de', 'name_de', 'name:latin', 'name'])
  })
})

describe('styles.withLanguage', () => {
  test('puts a style built elsewhere in a language, and leaves its other labels', () => {
    const style = {
      version: 8,
      sources: {},
      layers: [
        { id: 'a', type: 'symbol', layout: { 'text-field': '{name:latin}' } },
        { id: 'b', type: 'symbol', layout: { 'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']] } },
        { id: 'c', type: 'symbol', layout: { 'text-field': ['format', ['get', 'name'], { 'font-scale': 1 }, '\n', {}, ['get', 'ref'], {}] } },
        { id: 'd', type: 'symbol', layout: { 'text-field': ['get', 'housenumber'] } },
        { id: 'e', type: 'line', paint: {} },
      ],
    } as any
    const german = styles.withLanguage(style, 'de')
    expect(say(field(german, 'a'), ATHENS)).toBe('Athen')
    expect(say(field(german, 'b'), ATHENS)).toBe('Athen')
    expect((field(german, 'c') as unknown[])[1]).toEqual(styles.labelName('de'))
    expect((field(german, 'c') as unknown[])[5]).toEqual(['get', 'ref'])
    expect(field(german, 'd')).toEqual(['get', 'housenumber'])
    expect(german.layers[4]).toBe(style.layers[4])
    expect(field(style, 'a')).toBe('{name:latin}')
  })

  test('changes the language of one that has one, without piling up', () => {
    const english = styles.mapshq({ language: 'en' })
    expect(styles.withLanguage(english, 'de')).toEqual(styles.mapshq({ language: 'de' }))
    expect(styles.withLanguage(styles.mapshq(), 'de')).toEqual(styles.mapshq({ language: 'de' }))
  })
})
