/**
 * Benchmark entry point. Registers very-happy-dom (for the map suite),
 * runs each suite sequentially, prints a summary table, and writes
 * a JSON report.
 *
 * Run with: `bun run bench` (from the ts-maps package), or
 * `bun bench/suites/index.ts` directly.
 *
 * `no-console` is disabled throughout — a CLI entry point is the one
 * place in this codebase where `console.log` is the point.
 */

import { GlobalRegistrator } from 'very-happy-dom'

// Register the DOM shim before any `src/core-map/map` modules evaluate —
// the Map module indirectly touches globals on load.
GlobalRegistrator.register()

// Imports below rely on the DOM being registered — keep them after the
// `GlobalRegistrator.register()` call above.
/* eslint-disable import/first */
import type { BenchmarkResult } from '../runner'
import { collectMeta, formatTable, writeReport } from '../report'
import { runComputeSuite } from './compute.bench'
import { runExpressionsSuite } from './expressions.bench'
import { runExtrusionSuite } from './extrusion.bench'
import { runGeometrySuite } from './geometry.bench'
import { runMapSuite } from './map.bench'
import { runMvtSuite } from './mvt.bench'
import { runPbfSuite } from './pbf.bench'
import { runPipelineSuite } from './pipeline.bench'
import { runRenderingSuite } from './rendering.bench'
import { runRuntimeSuite } from './runtime.bench'
import { runSearchSuite } from './search.bench'
import { runSpatialSuite } from './spatial.bench'
import { runSymbolsSuite } from './symbols.bench'
/* eslint-enable import/first */

async function main(): Promise<void> {
  const wallStart = performance.now()
  const all: BenchmarkResult[] = []
  const argv = process.argv.slice(2)
  const suiteIdx = argv.indexOf('--suite')
  const onlySuite = suiteIdx >= 0 ? argv[suiteIdx + 1]?.toLowerCase() : undefined

  const suites: Array<{ name: string, run: () => BenchmarkResult[] | Promise<BenchmarkResult[]> }> = [
    { name: 'geometry', run: runGeometrySuite },
    { name: 'map', run: runMapSuite },
    { name: 'pbf', run: runPbfSuite },
    { name: 'extrusion', run: runExtrusionSuite },
    { name: 'expressions', run: runExpressionsSuite },
    { name: 'symbols', run: runSymbolsSuite },
    { name: 'spatial', run: runSpatialSuite },
    { name: 'mvt', run: runMvtSuite },
    { name: 'search', run: runSearchSuite },
    { name: 'rendering', run: runRenderingSuite },
    { name: 'compute', run: runComputeSuite },
    { name: 'pipeline', run: runPipelineSuite },
    { name: 'runtime', run: runRuntimeSuite },
  ]
  const selected = onlySuite ? suites.filter(s => s.name === onlySuite) : suites

  /* eslint-disable no-console */
  console.log('ts-maps benchmarks\n')

  for (let i = 0; i < selected.length; i++) {
    const s = selected[i]!
    console.log(`[${i + 1}/${selected.length}] ${s.name}`)
    all.push(...await s.run())
  }

  const wallEnd = performance.now()
  const wallMs = wallEnd - wallStart

  const meta = collectMeta()
  const report = { meta, results: all }
  const { reportPath, latestPath } = writeReport(report)

  console.log(`\n${formatTable(all)}`)
  console.log('')
  console.log(`Host   : ${meta.cpuModel} (${meta.cpuCount} cores, ${meta.totalMemGb} GB)`)
  console.log(`Runtime: bun ${meta.bunVersion ?? '?'} / node ${meta.nodeVersion ?? '?'} on ${meta.platform}/${meta.arch}`)
  if (meta.commitSha)
    console.log(`Commit : ${meta.commitSha}`)
  console.log(`Wall   : ${(wallMs / 1000).toFixed(2)}s`)
  console.log('')
  console.log(`Report : ${reportPath}`)
  console.log(`Latest : ${latestPath}`)
  /* eslint-enable no-console */
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
