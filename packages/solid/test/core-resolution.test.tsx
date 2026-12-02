import { describe, expect, test } from 'bun:test'
import { resolve } from 'node:path'
import { coreResolutionEscapes, unmappedCoreSpecifiers } from '../../ts-maps/test/helpers/core-resolution'

// The binding must test the core of its own checkout, not whichever copy a
// `node_modules` lookup further up the tree happens to find.
describe('core resolution', () => {
  test('every core import resolves inside this checkout', () => {
    expect(coreResolutionEscapes(specifier => import.meta.resolve(specifier))).toEqual({})
  })

  test('the tsconfig maps every core export to its source', () => {
    expect(unmappedCoreSpecifiers(resolve(import.meta.dir, '..'))).toEqual({})
  })
})
