import { afterEach, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  collectRelativeSpecifiers,
  findExtensionlessDeclarationSpecifiers,
  normalizeDeclarationSpecifiers,
  resolveDeclarationSpecifier,
} from '../scripts/normalize-dts-specifiers'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('normalize-dts-specifiers', () => {
  it('ignores comments, JSDoc examples, property names, and unrelated string literals', () => {
    const source = [
      '/**',
      ' * Example: import { Map } from \'./example-only\'',
      ' * export * from "./ignored-block"',
      ' */',
      '// import { X } from "./ignored-line"',
      'export type Literal = "from \'./not-a-module\'"',
      'export interface Helper { from: string; import: string }',
      'export type { Foo } from \'./foo\'',
      'export * from "./nested"',
      'import \'./side-effect\'',
      'export type Dynamic = import(\'./dyn\').Bar',
    ].join('\n')

    expect(collectRelativeSpecifiers(source).map(s => s.text)).toEqual([
      './foo',
      './nested',
      './side-effect',
      './dyn',
    ])
  })

  it('rewrites file, directory, parent, and import() specifiers to explicit .js while preserving existing extensions', () => {
    const root = mkdtempSync(join(tmpdir(), 'ts-maps-dts-norm-'))
    tempDirs.push(root)
    mkdirSync(join(root, 'nested'), { recursive: true })

    writeFileSync(join(root, 'foo.d.ts'), 'export interface Foo { id: string }\n')
    writeFileSync(join(root, 'index.d.ts'), [
      'export type { Foo } from \'./foo\'',
      'export * from "./nested"',
      'export type Dyn = import(\'./foo\').Foo',
      'export * from \'./already.js\'',
      'import \'./styles.css\'',
      '',
    ].join('\n'))
    writeFileSync(join(root, 'nested', 'index.d.ts'), [
      'export type { Foo } from \'..\'',
      'export * from \'../foo\'',
      '',
    ].join('\n'))

    expect(findExtensionlessDeclarationSpecifiers(root).length).toBe(5)

    const result = normalizeDeclarationSpecifiers(root)
    expect(result).toEqual({ filesUpdated: 2, specifiersUpdated: 5 })
    expect(findExtensionlessDeclarationSpecifiers(root)).toEqual([])

    const rootIndex = readFileSync(join(root, 'index.d.ts'), 'utf8')
    expect(rootIndex).toContain('export type { Foo } from \'./foo.js\'')
    expect(rootIndex).toContain('export * from "./nested/index.js"')
    expect(rootIndex).toContain('export type Dyn = import(\'./foo.js\').Foo')
    expect(rootIndex).toContain('export * from \'./already.js\'')
    expect(rootIndex).toContain('import \'./styles.css\'')

    const nestedIndex = readFileSync(join(root, 'nested', 'index.d.ts'), 'utf8')
    expect(nestedIndex).toContain('export type { Foo } from \'../index.js\'')
    expect(nestedIndex).toContain('export * from \'../foo.js\'')
  })

  it('throws a descriptive error when a relative declaration specifier cannot be resolved', () => {
    const root = mkdtempSync(join(tmpdir(), 'ts-maps-dts-missing-'))
    tempDirs.push(root)
    const entry = join(root, 'index.d.ts')
    writeFileSync(entry, 'export * from \'./missing\'\n')

    expect(() => resolveDeclarationSpecifier(entry, './missing')).toThrow(/Unable to resolve relative declaration specifier/)
  })
})
