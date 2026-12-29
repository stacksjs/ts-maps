#!/usr/bin/env bun
/* eslint-disable no-console */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { findExtensionlessDeclarationSpecifiers } from './normalize-dts-specifiers'

interface ConditionalExport {
  bun?: string
  import?: string
  types?: string
}

interface PackageManifest {
  exports: Record<string, string | ConditionalExport>
  files: string[]
  main?: string
  module?: string
  types?: string
}

const packageRoot = resolve(import.meta.dir, '..')
const manifest = JSON.parse(readFileSync(resolve(packageRoot, 'package.json'), 'utf8')) as PackageManifest
const missing: string[] = []

function requireTarget(label: string, target: string | undefined): void {
  if (!target || target.includes('*'))
    return
  if (!existsSync(resolve(packageRoot, target)))
    missing.push(`${label}: ${target}`)
}

/**
 * Bun resolves the `bun` condition before `import`, so a `bun` target that is
 * not in `files` exists here and nowhere else: every Bun consumer got
 * "Cannot find module 'ts-maps/services'" while this repo's own tests passed.
 */
function requirePublished(label: string, target: string | undefined): void {
  if (!target)
    return
  requireTarget(label, target)
  const path = target.replace(/^\.\//, '')
  const published = manifest.files.some(entry => path === entry || path.startsWith(`${entry.replace(/\/$/, '')}/`))
  if (!published)
    missing.push(`${label}: ${target} is not in files, so it is missing from the published package`)
}

requireTarget('main', manifest.main)
requireTarget('module', manifest.module)
requireTarget('types', manifest.types)

for (const [specifier, target] of Object.entries(manifest.exports)) {
  if (typeof target === 'string') {
    requireTarget(specifier, target)
    continue
  }
  requireTarget(`${specifier} import`, target.import)
  requireTarget(`${specifier} types`, target.types)
  requirePublished(`${specifier} bun`, target.bun)
}

if (!manifest.files.includes('dist'))
  missing.push('files must include dist')

function declarationFiles(directory: string): string[] {
  if (!existsSync(directory))
    return []
  return readdirSync(directory).flatMap((entry) => {
    const path = resolve(directory, entry)
    return statSync(path).isDirectory()
      ? declarationFiles(path)
      : entry.endsWith('.d.ts') ? [path] : []
  })
}

const distDir = resolve(packageRoot, 'dist')
const declarations = declarationFiles(distDir)
  .map(path => readFileSync(path, 'utf8'))
  .join('\n')
for (const symbol of ['Map', 'CircleMarker', 'Polygon', 'Polyline', 'tileLayer']) {
  if (!new RegExp(`\\b${symbol}\\b`).test(declarations))
    missing.push(`declarations do not expose ${symbol}`)
}

// Under moduleResolution: nodenext, ESM declarations must carry explicit .js
// extensions on every relative import/export specifier (TS2834).
const extensionless = findExtensionlessDeclarationSpecifiers(distDir)
if (extensionless.length > 0) {
  for (const problem of extensionless.slice(0, 10))
    missing.push(problem)
  if (extensionless.length > 10)
    missing.push(`... and ${extensionless.length - 10} more extensionless relative declaration specifiers`)
}

// The entry points a bundler tree-shakes, built one at a time (build.ts): a
// lazy `__esm` initialiser means they were built together again, and every
// import from one pulls in all of it.
for (const entry of ['core-map/services/index.js', 'core-map/autocomplete/index.js', 'core-map/geo/index.js', 'core-map/geometry/index.js', 'core-map/style-spec/index.js']) {
  const file = resolve(packageRoot, 'dist', entry)
  if (existsSync(file) && /\b__esm\(/.test(readFileSync(file, 'utf8')))
    missing.push(`dist/${entry} wraps its modules, so imports from it cannot be tree-shaken`)
}

if (missing.length) {
  for (const problem of missing)
    console.error(`[package] ${problem}`)
  process.exit(1)
}

console.log(`[package] verified ${Object.keys(manifest.exports).length} exports and root declarations`)
