#!/usr/bin/env bun
/* eslint-disable no-console */
/**
 * Type-checks the packed package the way a standalone strict consumer sees it:
 * `bun pm pack`, install the archive into a scratch project (normal, then
 * frozen), and run the TypeScript compiler with `strict` and
 * `skipLibCheck: false` over:
 *
 * - a positive program importing every typed export, using projection
 *   heritage (`Projection.Mercator` extends an imported `ProjectionLike`) and
 *   PMTiles async iteration (`for await` over `entries()`), which must compile
 *   with no diagnostics at all;
 * - negative programs that must fail with exactly the stated diagnostic, so a
 *   declaration that silently widens to `any` fails the check too.
 *
 * Runs via `bun run check:consumer`; `bun run check:consumer --published 0.5.13`
 * checks that release as installed from the registry. Exit code 1 on any failure.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'

const packageRoot = resolve(import.meta.dir, '..')
const tsc = resolve(packageRoot, '../../node_modules/.bin/tsc')
const manifest = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')) as { exports: Record<string, string | { types?: string }> }

function run(command: string[], cwd: string): { code: number, output: string } {
  const result = Bun.spawnSync(command, { cwd, stdout: 'pipe', stderr: 'pipe' })
  return { code: result.exitCode ?? 1, output: `${result.stdout.toString()}${result.stderr.toString()}` }
}
function must(command: string[], cwd: string, what: string): string {
  const { code, output } = run(command, cwd)
  if (code !== 0) throw new Error(`${what} failed (exit ${code}):\n${output}`)
  return output
}

const scratch = mkdtempSync(join(tmpdir(), 'ts-maps-consumer-'))
const failures: string[] = []
try {
  // `--published <version>` checks the archive on the registry instead of a
  // local pack: the release a consumer actually installs.
  const published = process.argv.includes('--published') ? process.argv[process.argv.indexOf('--published') + 1] : undefined
  let dependency: string
  if (published) {
    dependency = published
  }
  else {
    must(['bun', 'pm', 'pack', '--destination', scratch], packageRoot, 'bun pm pack')
    const tarball = (await Array.fromAsync(new Bun.Glob('ts-maps-*.tgz').scan(scratch)))[0]
    if (!tarball) throw new Error('bun pm pack produced no archive')
    dependency = `file:${join(scratch, tarball)}`
  }

  const consumer = join(scratch, 'consumer')
  const typedSubpaths = Object.entries(manifest.exports)
    .filter(([, target]) => typeof target === 'object' && !!target.types)
    .map(([key]) => (key === '.' ? 'ts-maps' : `ts-maps/${key.slice(2)}`))
  // Bun-only entry points: their declarations use Bun's own modules, so they
  // are checked in a program that has Bun's types, as their consumers do. The
  // browser entry points are checked without them.
  const bunOnly = new Set(['ts-maps/gazetteer', 'ts-maps/server'])
  const browserSubpaths = typedSubpaths.filter(path => !bunOnly.has(path))
  const serverSubpaths = typedSubpaths.filter(path => bunOnly.has(path))
  const bunTypes = JSON.parse(readFileSync(resolve(packageRoot, '../../node_modules/@types/bun/package.json'), 'utf8')).version as string
  Bun.spawnSync(['mkdir', '-p', join(consumer, 'negative')])
  writeFileSync(join(consumer, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module', dependencies: { 'ts-maps': dependency, '@types/bun': bunTypes } }, null, 2))
  const compilerOptions = { strict: true, skipLibCheck: false, noEmit: true, target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', lib: ['ES2022', 'DOM', 'DOM.Iterable'], types: [] as string[] }
  const nodenextCompilerOptions = { strict: true, skipLibCheck: false, noEmit: true, target: 'ES2022', module: 'NodeNext', moduleResolution: 'nodenext', lib: ['ES2022', 'DOM', 'DOM.Iterable'], types: [] as string[] }
  writeFileSync(join(consumer, 'tsconfig.json'), JSON.stringify({ compilerOptions, files: ['positive.ts'] }, null, 2))
  writeFileSync(join(consumer, 'tsconfig.server.json'), JSON.stringify({ compilerOptions: { ...compilerOptions, types: ['bun'] }, files: ['server.ts'] }, null, 2))
  writeFileSync(join(consumer, 'tsconfig.nodenext.json'), JSON.stringify({ compilerOptions: nodenextCompilerOptions, files: ['positive.ts'] }, null, 2))
  writeFileSync(join(consumer, 'tsconfig.nodenext.server.json'), JSON.stringify({ compilerOptions: { ...nodenextCompilerOptions, types: ['bun'] }, files: ['server.ts'] }, null, 2))
  writeFileSync(join(consumer, 'server.ts'), `${serverSubpaths.map((path, index) => `import * as server${index} from '${path}'`).join('\n')}\n\nexport const modules = [${serverSubpaths.map((_, index) => `server${index}`).join(', ')}]\n`)
  writeFileSync(join(consumer, 'positive.ts'), [
    ...browserSubpaths.map((path, index) => `import * as module${index} from '${path}'`),
    `import { Projection } from 'ts-maps/geo'`,
    `import { PMTiles } from 'ts-maps/pmtiles'`,
    `import type { Entry } from 'ts-maps/pmtiles'`,
    '',
    `export const modules = [${browserSubpaths.map((_, index) => `module${index}`).join(', ')}]`,
    '// Heritage: R comes from MercatorProjection, project() from the imported ProjectionLike.',
    'export const radius: number = Projection.Mercator.R',
    'export const projected = Projection.Mercator.project({ lat: 0, lng: 0 })',
    'export const spherical = Projection.SphericalMercator.unproject(projected)',
    'export async function tiles(archive: PMTiles): Promise<number> {',
    '  let count = 0',
    '  for await (const entry of archive.entries()) {',
    '    const tileId: number = entry.tileId',
    '    count += tileId >= 0 ? 1 : 0',
    '  }',
    '  return count',
    '}',
    'export const firstEntry = (archive: PMTiles): Promise<IteratorResult<Entry>> => archive.entries().next()',
    '',
  ].join('\n'))

  // Each negative program must fail with exactly these diagnostics.
  const negatives: Record<string, { source: string, expect: string[] }> = {
    // project() is inherited from the imported ProjectionLike; its arity only checks if the import resolves.
    'heritage-arity': { source: `import { Projection } from 'ts-maps/geo'\nexport const x = Projection.Mercator.project({ lat: 0, lng: 0 }, 'extra')\n`, expect: ['TS2554'] },
    'radius-is-number': { source: `import { Projection } from 'ts-maps/geo'\nexport const x: string = Projection.Mercator.R\n`, expect: ['TS2322'] },
    'entries-is-async': { source: `import { PMTiles } from 'ts-maps/pmtiles'\nexport function f(a: PMTiles): void { for (const e of a.entries()) void e }\n`, expect: ['TS2488'] },
    'entry-shape': { source: `import type { Entry } from 'ts-maps/pmtiles'\nexport const f = (e: Entry): string => e.tileId\n`, expect: ['TS2322'] },
  }
  for (const [name, { source }] of Object.entries(negatives)) writeFileSync(join(consumer, 'negative', `${name}.ts`), source)

  for (const flags of [[], ['--frozen-lockfile']]) {
    must(['bun', 'install', ...flags], consumer, `bun install ${flags.join(' ')}`.trim())
    const installKind = flags.length ? 'frozen' : 'normal'
    const positive = run(['bun', '--bun', tsc, '-p', 'tsconfig.json'], consumer)
    if (positive.code !== 0 || positive.output.trim()) failures.push(`positive program (bundler, ${installKind} install):\n${positive.output}`)
    const server = run(['bun', '--bun', tsc, '-p', 'tsconfig.server.json'], consumer)
    if (server.code !== 0 || server.output.trim()) failures.push(`Bun-only entry points (bundler, ${installKind} install):\n${server.output}`)
    const nodenextPositive = run(['bun', '--bun', tsc, '-p', 'tsconfig.nodenext.json'], consumer)
    if (nodenextPositive.code !== 0 || nodenextPositive.output.trim()) failures.push(`positive program (nodenext, ${installKind} install):\n${nodenextPositive.output}`)
    const nodenextServer = run(['bun', '--bun', tsc, '-p', 'tsconfig.nodenext.server.json'], consumer)
    if (nodenextServer.code !== 0 || nodenextServer.output.trim()) failures.push(`Bun-only entry points (nodenext, ${installKind} install):\n${nodenextServer.output}`)
  }

  for (const [name, { expect }] of Object.entries(negatives)) {
    for (const [mode, options] of [['bundler', compilerOptions], ['nodenext', nodenextCompilerOptions]] as const) {
      const cfg = `tsconfig.${mode}.${name}.json`
      writeFileSync(join(consumer, cfg), JSON.stringify({ compilerOptions: options, files: [`negative/${name}.ts`] }, null, 2))
      const result = run(['bun', '--bun', tsc, '-p', cfg], consumer)
      const codes = [...result.output.matchAll(/error (TS\d+)/g)].map(match => match[1])
      if (result.code === 0 || codes.join(',') !== expect.join(',')) failures.push(`negative ${name} (${mode}): expected ${expect.join(',')}, got ${codes.join(',') || 'none'} (exit ${result.code})\n${result.output}`)
    }
  }

  if (!failures.length) console.log(`[consumer] ${published ? `ts-maps@${published} from the registry` : 'local pack'}: ${browserSubpaths.length} browser and ${serverSubpaths.length} Bun-only typed exports, positive programs clean under bundler + nodenext after normal and frozen installs, ${Object.keys(negatives).length} negative controls fail as expected`)
}
finally {
  rmSync(scratch, { recursive: true, force: true })
}

if (failures.length) {
  console.error(failures.join('\n\n'))
  process.exit(1)
}
