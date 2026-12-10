import type { BenchmarkResult } from '../runner'
import { compile, formatColor, parseColor } from '../../src/core-map/style-spec/expressions'
import { runBenchmark } from '../runner'

const SAMPLE_COLORS = [
  '#2563eb',
  '#f8fafc',
  '#1e293b',
  '#ef4444cc',
  '#abc',
  'rgba(15, 23, 42, 0.85)',
  'rgb(255, 128, 64)',
  'hsl(210, 80%, 55%)',
  'steelblue',
  'transparent',
]

export function runExpressionsSuite(): BenchmarkResult[] {
  const results: BenchmarkResult[] = []

  // Color parsing (cold / uncached-style variety + cached warm)
  results.push(runBenchmark(
    'expressions.parseColor-10',
    () => SAMPLE_COLORS,
    (colors) => {
      for (let i = 0; i < colors.length; i++)
        parseColor(colors[i]!)
    },
    { warmup: 20, iterations: 50_000, budgetMs: 300 },
  ))

  results.push(runBenchmark(
    'expressions.formatColor-10',
    () => SAMPLE_COLORS.map(c => parseColor(c)!),
    (rgbas) => {
      for (let i = 0; i < rgbas.length; i++)
        formatColor(rgbas[i]!)
    },
    { warmup: 20, iterations: 50_000, budgetMs: 300 },
  ))

  // Exponential zoom interpolation (roads width curve)
  results.push(runBenchmark(
    'expressions.interpolate-exp-number',
    () => {
      const expr = compile([
        'interpolate',
        ['exponential', 1.5],
        ['zoom'],
        5,
        0.5,
        10,
        2.5,
        14,
        8,
        18,
        24,
      ], 'number')
      const ctxs = [6.2, 9.4, 12.1, 15.8, 17.3].map(zoom => ({ zoom }))
      return { expr, ctxs }
    },
    ({ expr, ctxs }) => {
      for (let i = 0; i < ctxs.length; i++)
        expr.evaluate(ctxs[i]!)
    },
    { warmup: 20, iterations: 50_000, budgetMs: 300 },
  ))

  // Linear color ramp interpolation (landcover / road color across zooms)
  results.push(runBenchmark(
    'expressions.interpolate-color-ramp',
    () => {
      const expr = compile([
        'interpolate',
        ['linear'],
        ['zoom'],
        4,
        '#dbeafe',
        10,
        '#60a5fa',
        14,
        '#2563eb',
        18,
        '#1e3a8a',
      ], 'color')
      const ctxs = [5.5, 8.2, 11.7, 15.1, 16.9].map(zoom => ({ zoom }))
      return { expr, ctxs }
    },
    ({ expr, ctxs }) => {
      for (let i = 0; i < ctxs.length; i++)
        expr.evaluate(ctxs[i]!)
    },
    { warmup: 20, iterations: 40_000, budgetMs: 300 },
  ))

  // Feature-driven match + step expression (typical road styling)
  results.push(runBenchmark(
    'expressions.match-and-step',
    () => {
      const expr = compile([
        'match',
        ['get', 'class'],
        'motorway',
        ['step', ['zoom'], 1.5, 10, 3, 14, 7],
        'trunk',
        ['step', ['zoom'], 1.2, 10, 2.5, 14, 6],
        'primary',
        ['step', ['zoom'], 1.0, 12, 2.2, 15, 5],
        'secondary',
        ['step', ['zoom'], 0.8, 12, 1.8, 15, 4],
        0.5,
      ], 'number')
      const classes = ['motorway', 'trunk', 'primary', 'secondary', 'residential', 'service']
      const ctxs = classes.map((c, idx) => ({ zoom: 9 + idx * 1.5, feature: { type: 2 as const, properties: { class: c } } }))
      return { expr, ctxs }
    },
    ({ expr, ctxs }) => {
      for (let i = 0; i < ctxs.length; i++)
        expr.evaluate(ctxs[i]!)
    },
    { warmup: 20, iterations: 40_000, budgetMs: 300 },
  ))

  return results
}
