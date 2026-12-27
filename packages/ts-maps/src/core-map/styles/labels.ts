// What a label says: which of a feature's names, and in which language.

import type { ExpressionSpecification, Style as StyleSpec } from '../style-spec/types'

/** Languages not written in Latin letters: to them a transliteration is no help. */
const OTHER_SCRIPTS = new Set(['am', 'ar', 'be', 'bg', 'bn', 'el', 'fa', 'he', 'hi', 'hy', 'ja', 'ka', 'kk', 'km', 'kn', 'ko', 'ky', 'lo', 'mk', 'ml', 'mn', 'mr', 'my', 'ne', 'pa', 'ru', 'sr', 'ta', 'te', 'th', 'uk', 'ur', 'yi', 'zh'])

/** The properties an OpenMapTiles source keeps names under. */
const NAME_KEY = /^name(?:[:_][a-z\d-]+)?$/i

/** Where to look for a name in a language, best first: `name:de`, `name_de`, `name:latin`, `name`. */
function nameKeys(language: string): string[] {
  const tag = language.trim().replace(/_/g, '-')
  const base = tag.split('-')[0]!.toLowerCase()
  if (!/^[a-z]{2,3}$/.test(base))
    throw new Error(`Not a language: ${JSON.stringify(language)}`)
  return [...new Set([
    `name:${tag}`,
    `name:${base}`,
    `name_${base}`,
    ...(OTHER_SCRIPTS.has(base) ? [] : ['name:latin']),
    'name',
  ])]
}

/**
 * The `text-field` for a feature's name. In a `language`, its name there, else
 * its name in Latin letters where the language uses them, else the local one.
 * OpenStreetMap keeps several names in one value ("América do Sul;América del
 * Sur"): a label shows the first.
 */
export function labelName(language?: string): ExpressionSpecification {
  const keys = language ? nameKeys(language) : ['name']
  return [
    'let',
    'name',
    ['coalesce', ...keys.map(key => ['get', key]), ''],
    ['case', ['in', ';', ['var', 'name']], ['slice', ['var', 'name'], 0, ['index-of', ';', ['var', 'name']]], ['var', 'name']],
  ]
}

const isName = (value: unknown): boolean => Array.isArray(value) && value[0] === 'get' && value.length === 2 && typeof value[1] === 'string' && NAME_KEY.test(value[1])

/** A `text-field` with every way of saying "the name" replaced by `label`. */
function rename(value: unknown, label: ExpressionSpecification): unknown {
  if (typeof value === 'string')
    return /^\{name(?:[:_][a-z\d-]+)?\}$/i.test(value) ? label : value
  if (!Array.isArray(value) || value[0] === 'literal')
    return value
  if (isName(value))
    return label
  // Names in order of preference, as this file and most styles write them.
  if (value[0] === 'coalesce' && value.slice(1).some(isName) && value.slice(1).every(v => isName(v) || v === ''))
    return label
  if (value[0] === 'let' && value[1] === 'name' && value.length === 4 && JSON.stringify(value[3]) === JSON.stringify(label[3]))
    return label
  return value.map((v, i) => i === 0 ? v : rename(v, label))
}

/**
 * A copy of a style with its labels in a language, for one that was not built
 * here: a hosted style, or one from an editor.
 *
 * ```ts
 * map.setStyle(styles.withLanguage(await (await fetch(url)).json(), 'de'))
 * ```
 *
 * Only labels that show a name change; a road's number or a house's stays.
 */
export function withLanguage(style: StyleSpec, language: string): StyleSpec {
  const label = labelName(language)
  return {
    ...style,
    layers: style.layers.map((layer) => {
      const field = (layer as { layout?: Record<string, unknown> }).layout?.['text-field']
      return field === undefined
        ? layer
        : { ...layer, layout: { ...layer.layout, 'text-field': rename(field, label) } } as typeof layer
    }),
  }
}
