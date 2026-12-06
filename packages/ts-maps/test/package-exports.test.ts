import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { exports: Record<string, string | Record<string, string>> }

describe('package exports', () => {
  // `import 'ts-maps/styles.css'` must typecheck in an app that sets
  // `noUncheckedSideEffectImports`, which needs a declaration to resolve to.
  for (const subpath of ['./styles.css', './css']) {
    test(`${subpath} resolves to the stylesheet, with types`, () => {
      const target = pkg.exports[subpath] as Record<string, string>
      expect(typeof target).toBe('object')
      expect(target.default).toBe('./src/core-map/ts-maps.css')
      expect(existsSync(join(root, target.default!))).toBe(true)
      expect(existsSync(join(root, target.types!))).toBe(true)
      // `types` first: TypeScript takes the first condition it matches.
      expect(Object.keys(target)[0]).toBe('types')
    })
  }

  test('every file an export names exists', () => {
    for (const [subpath, target] of Object.entries(pkg.exports)) {
      for (const [condition, file] of Object.entries(typeof target === 'string' ? { default: target } : target)) {
        if (file.startsWith('./src/'))
          expect(existsSync(join(root, file)), `${subpath} ${condition}`).toBe(true)
      }
    }
  })
})
