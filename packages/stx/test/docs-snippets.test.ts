import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import * as core from 'ts-maps'
import * as autocomplete from 'ts-maps/autocomplete'
import * as services from 'ts-maps/services'
import { bindingSnippets, CHECKED_DOC_PAGES, missingSnippetImports, snippetParseError, usedComponents } from '../../ts-maps/test/helpers/doc-snippets'

// The samples in docs/ marked for this binding must keep working with it. stx
// components are not imported: a tag works when `src/<Tag>.stx` exists.
const MODULES = { 'ts-maps': core, 'ts-maps/autocomplete': autocomplete, 'ts-maps/services': services }

describe('docs samples for @ts-maps/stx', () => {
  for (const snippet of bindingSnippets('stx', CHECKED_DOC_PAGES)) {
    test(`${snippet.file}:${snippet.line}`, () => {
      expect(snippetParseError(snippet)).toBeNull()
      expect(missingSnippetImports(snippet, MODULES, specifier => import.meta.resolve(specifier))).toEqual([])
      const unknown = usedComponents(snippet).filter(tag => !existsSync(new URL(`../src/${tag}.stx`, import.meta.url)))
      expect(unknown).toEqual([])
    })
  }
})
