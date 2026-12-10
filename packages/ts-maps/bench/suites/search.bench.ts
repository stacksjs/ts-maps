import type { BenchmarkResult } from '../runner'
import { matchScore } from '../../src/core-map/offline/search'
import { normalizePlaceText } from '../../src/gazetteer/gazetteer'
import { runBenchmark } from '../runner'

const ASCII_CLEAN = [
  'san francisco',
  'new york city',
  'london',
  '1600 pennsylvania ave nw',
  'baker street',
  'amsterdam',
]

const ASCII_MIXED = [
  'San Francisco, CA',
  '1600 Pennsylvania Ave. NW, Washington, DC 20500',
  'St. John\'s Wood, London',
  'New-York / Manhattan',
  '  Rue de la Paix, 75002 Paris  ',
  'Mount Rainier National Park',
]

const UNICODE_NAMES = [
  'München',
  'Zürich',
  'São Paulo',
  'Champs-Élysées, Paris',
  'Łódź, Polska',
  'København',
]

export function runSearchSuite(): BenchmarkResult[] {
  const results: BenchmarkResult[] = []

  results.push(runBenchmark(
    'search.normalizePlaceText-ascii-clean',
    () => ASCII_CLEAN,
    (inputs) => {
      for (let i = 0; i < inputs.length; i++)
        normalizePlaceText(inputs[i]!)
    },
    { warmup: 20, iterations: 50_000, budgetMs: 300 },
  ))

  results.push(runBenchmark(
    'search.normalizePlaceText-ascii-mixed',
    () => ASCII_MIXED,
    (inputs) => {
      for (let i = 0; i < inputs.length; i++)
        normalizePlaceText(inputs[i]!)
    },
    { warmup: 20, iterations: 50_000, budgetMs: 300 },
  ))

  results.push(runBenchmark(
    'search.normalizePlaceText-unicode',
    () => UNICODE_NAMES,
    (inputs) => {
      for (let i = 0; i < inputs.length; i++)
        normalizePlaceText(inputs[i]!)
    },
    { warmup: 20, iterations: 20_000, budgetMs: 300 },
  ))

  results.push(runBenchmark(
    'search.offline-matchScore-200',
    () => {
      const names = Array.from({ length: 200 }, (_, i) => [
        'Blue Bottle Coffee',
        'Central Park Conservatory',
        'Pennsylvania Avenue',
        'Westminster Abbey',
        'Café de Flore',
        'Grand Central Terminal',
        'Baker Street Station',
        'St. James Park',
      ][i % 8]!)
      return names
    },
    (names) => {
      for (let i = 0; i < names.length; i++)
        matchScore(names[i]!, 'central park')
    },
    { warmup: 10, iterations: 3_000, budgetMs: 300 },
  ))

  return results
}
