/* eslint-disable no-console, ts/no-top-level-await */
import type { BunPlugin } from 'bun'
import { dts } from '@dtsx/bun'

const entrypoints = [
  './src/index.ts',
  './src/core-map/services/index.ts',
  './src/core-map/style-spec/index.ts',
  './src/core-map/storage/index.ts',
  './src/core-map/geo/index.ts',
  './src/core-map/geometry/index.ts',
  './src/core-map/symbols/index.ts',
  './src/core-map/static/index.ts',
  './src/core-map/pmtiles/index.ts',
  // The vector tile decoder alone: no renderer, no DOM.
  './src/core-map/mvt/index.ts',
  // Address autocomplete with no map: no renderer.
  './src/core-map/autocomplete/index.ts',
  // Conformance suites: no renderer, no runner import (they use the test
  // runner's globals or the functions given).
  './src/testing/index.ts',
  // Cloudflare Workers: bundled for the browser target on purpose, since a
  // Worker has the Web platform and nothing of Node's or Bun's.
  './src/worker/index.ts',
  // A service worker: the browser target too, since a service worker has the
  // Web platform and no DOM.
  './src/offline-sw/index.ts',
]
// Server-only: `ts-maps/gazetteer` opens SQLite through `bun:sqlite` and
// `ts-maps/server` reads files and S3 objects, so they are bundled for Bun,
// apart from the browser entry points above.
const serverEntrypoints = [
  './src/gazetteer/index.ts',
  './src/server/index.ts',
]
const declarationEntrypoints = [...entrypoints, ...serverEntrypoints]
  .map(entrypoint => entrypoint.replace(/^\.\/src\//, ''))

await Bun.$`rm -rf dist`

/*
 * One build per entry point. Built together, Bun wrapped every module two
 * entry points share in a lazy `__esm` initialiser and the entry itself in a
 * namespace object, and a consumer's bundler cannot tree-shake through
 * either: `import { MapsHQGeocoder } from 'ts-maps/services'` bundled to
 * 34 KB gzipped, every provider included, instead of 7.5 KB.
 */
async function build(target: 'browser' | 'bun', entrypoint: string, plugins: BunPlugin[] = []): Promise<void> {
  const result = await Bun.build({
    target,
    entrypoints: [entrypoint],
    // Pin the root: Bun otherwise derives it from the module graph, and one
    // entry's imports can shift every output path under `dist/src/`.
    root: './src',
    outdir: './dist',
    plugins,
  })
  if (!result.success) {
    for (const log of result.logs)
      console.error(log)
    throw new Error(`ts-maps build failed: ${entrypoint}`)
  }
}

// The declarations for every entry point come from the first build's plugin.
const declarations = dts({
  root: './src',
  outdir: './dist',
  tsconfigPath: './tsconfig.build.json',
  entrypoints: declarationEntrypoints,
  keepComments: true,
})
for (const [index, entrypoint] of entrypoints.entries())
  await build('browser', entrypoint, index === 0 ? [declarations] : [])
for (const entrypoint of serverEntrypoints)
  await build('bun', entrypoint)

await Bun.$`bun scripts/normalize-dts-specifiers.ts`
await Bun.$`bun scripts/verify-package.ts`
