import { describe, expect, test } from 'bun:test'
import * as autocomplete from '../src/core-map/autocomplete'
import * as core from '../src/index'
import * as services from '../src/core-map/services'
import { CHECKED_DOC_PAGES, docSnippets, missingSnippetImports, snippetImports, snippetParseError } from './helpers/doc-snippets'

// The plain TypeScript samples of the checked pages must parse and import
// only what the core exports. Samples for a binding carry a snippet marker
// and are checked by that binding's tests; a "before" sample showing another
// library's API is only parsed.
const MODULES = { 'ts-maps': core, 'ts-maps/autocomplete': autocomplete, 'ts-maps/services': services }
const FOREIGN = /^@mapbox\//

describe('docs samples for ts-maps', () => {
  for (const page of CHECKED_DOC_PAGES) {
    for (const snippet of docSnippets(page).filter(s => ['ts', 'tsx'].includes(s.lang))) {
      test(`${snippet.file}:${snippet.line}`, () => {
        expect(snippetParseError(snippet)).toBeNull()
        if (snippet.label)
          return
        const imports = snippetImports(snippet.code)
        if (imports.some(imp => FOREIGN.test(imp.from)))
          return
        // A sample importing a binding must be marked so the binding checks it.
        expect(imports.filter(imp => imp.from.startsWith('@ts-maps/')).map(imp => imp.from)).toEqual([])
        expect(missingSnippetImports(snippet, MODULES, specifier => import.meta.resolve(specifier))).toEqual([])
      })
    }
  }

  test('every binding has a sample on the MapsHQ guide', () => {
    const labels = new Set(docSnippets('guide/mapshq.md').map(s => s.label).filter(Boolean))
    expect([...labels].sort()).toEqual(['nuxt', 'react', 'react-native', 'solid', 'stx', 'svelte', 'vue'])
  })
})
