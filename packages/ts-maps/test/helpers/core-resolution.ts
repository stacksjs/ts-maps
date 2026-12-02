// Every binding must exercise the core of the checkout it lives in. The
// bindings import `ts-maps` by name, so if a subpath is not mapped to source
// by the tsconfig `paths`, the resolver falls back to `node_modules` and walks
// up the tree — in a worktree nested inside another checkout, or a clone with
// no install of its own, that lands on someone else's core and the binding
// tests silently pass or fail against the wrong code.
//
// The list of specifiers comes from the core's own `exports` map, so adding an
// export without mapping it fails these tests instead of escaping.

import { readFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const HELPERS_DIR = dirname(fileURLToPath(import.meta.url))

/** The root of the checkout this file belongs to. */
export const REPO_ROOT: string = resolve(HELPERS_DIR, '../../../..')

/** The core package directory of this checkout. */
export const CORE_DIR: string = resolve(REPO_ROOT, 'packages/ts-maps')

/** Every specifier a consumer can import from the core, from its `exports` map. */
export function coreSpecifiers(): string[] {
  const pkg = JSON.parse(readFileSync(resolve(CORE_DIR, 'package.json'), 'utf8')) as { name: string, exports: Record<string, unknown> }
  return Object.keys(pkg.exports).map(key => (key === '.' ? pkg.name : `${pkg.name}/${key.slice(2)}`))
}

/** True when `file` lies inside `dir` (not equal to, not beside it). */
export function isInside(file: string, dir: string): boolean {
  const rel = relative(dir, file)
  return rel !== '' && !rel.startsWith('..') && !rel.startsWith(sep) && !rel.includes(`${sep}..${sep}`)
}

/** The `paths` a tsconfig ends up with after `extends`, made absolute. */
export function effectivePaths(tsconfigFile: string): Record<string, string[]> {
  const config = JSON.parse(readFileSync(tsconfigFile, 'utf8')) as { extends?: string, compilerOptions?: { paths?: Record<string, string[]> } }
  const own = config.compilerOptions?.paths
  // A `paths` block replaces the inherited one outright, and its entries are
  // relative to the file that declares them.
  if (own)
    return Object.fromEntries(Object.entries(own).map(([key, targets]) => [key, targets.map(t => resolve(dirname(tsconfigFile), t))]))
  return config.extends ? effectivePaths(resolve(dirname(tsconfigFile), config.extends)) : {}
}

/**
 * Checks the tsconfig of `packageDir` maps every core specifier to exactly
 * the source file the core's `bun` export condition names. Returns the
 * mismatches. This matters in the main checkout, where an unmapped subpath
 * still happens to land inside the repository through the root
 * `node_modules/ts-maps` symlink, so the runtime check alone cannot see it.
 */
export function unmappedCoreSpecifiers(packageDir: string): Record<string, string> {
  const pkg = JSON.parse(readFileSync(resolve(CORE_DIR, 'package.json'), 'utf8')) as { name: string, exports: Record<string, string | { bun?: string }> }
  const paths = effectivePaths(resolve(packageDir, 'tsconfig.json'))
  const problems: Record<string, string> = {}
  for (const [key, value] of Object.entries(pkg.exports)) {
    const specifier = key === '.' ? pkg.name : `${pkg.name}/${key.slice(2)}`
    const source = typeof value === 'string' ? value : value.bun
    if (!source)
      continue
    const expected = resolve(CORE_DIR, source)
    const mapped = paths[specifier]
    if (!mapped)
      problems[specifier] = 'not mapped'
    else if (mapped[0] !== expected)
      problems[specifier] = `mapped to ${mapped[0]}, expected ${expected}`
  }
  return problems
}

/**
 * Resolves each core specifier with the caller's resolver (pass
 * `s => import.meta.resolve(s)` from the binding's own test file, so its
 * tsconfig governs resolution) and returns the ones that land outside this
 * checkout's core sources, as `specifier -> resolved path`. Empty means every
 * import of the core stays inside the repository under test.
 */
export function coreResolutionEscapes(resolveSpecifier: (specifier: string) => string): Record<string, string> {
  const escapes: Record<string, string> = {}
  const coreSrc = resolve(CORE_DIR, 'src')
  for (const specifier of coreSpecifiers()) {
    let file: string
    try {
      const url = resolveSpecifier(specifier)
      file = url.startsWith('file:') ? fileURLToPath(url) : url
    }
    catch (err) {
      escapes[specifier] = `unresolvable: ${(err as Error).message}`
      continue
    }
    if (!isInside(file, coreSrc))
      escapes[specifier] = file
  }
  return escapes
}
