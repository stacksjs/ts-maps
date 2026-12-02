import { describe, expect, test } from 'bun:test'
import * as core from 'ts-maps'
import * as autocomplete from 'ts-maps/autocomplete'
import * as services from 'ts-maps/services'
import { bindingSnippets, CHECKED_DOC_PAGES, missingSnippetImports, snippetParseError, unimportedComponents } from '../../ts-maps/test/helpers/doc-snippets'
import * as binding from '../src'

// The samples in docs/ marked for this binding must keep working with it.
const MODULES = { '@ts-maps/react-native': binding, 'ts-maps': core, 'ts-maps/autocomplete': autocomplete, 'ts-maps/services': services }

describe('docs samples for @ts-maps/react-native', () => {
  for (const snippet of bindingSnippets('react-native', CHECKED_DOC_PAGES)) {
    test(`${snippet.file}:${snippet.line}`, () => {
      expect(snippetParseError(snippet)).toBeNull()
      expect(missingSnippetImports(snippet, MODULES, specifier => import.meta.resolve(specifier))).toEqual([])
      expect(unimportedComponents(snippet)).toEqual([])
    })
  }
})
