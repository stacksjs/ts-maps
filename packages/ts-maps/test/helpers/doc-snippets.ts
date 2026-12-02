// Checks for the code samples in `docs/`. A sample is checked where the code
// it shows lives: the plain TypeScript ones by the core's tests, and one
// marked `<!-- snippet: react -->` (or `vue`, `svelte`, …) on the line before
// its fence by that binding's tests. A sample must parse, everything it
// imports must exist, and every component it uses must be imported, so a
// renamed component, export or prop module breaks a test instead of the docs.

import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { REPO_ROOT } from './core-resolution'

export const DOCS_DIR: string = resolve(REPO_ROOT, 'docs')

/** The pages whose samples are checked, relative to `docs/`. */
export const CHECKED_DOC_PAGES: string[] = ['guide/mapshq.md', 'migration/from-mapbox-search-box.md']

export interface DocSnippet {
  /** Path relative to `docs/`. */
  file: string
  /** Line of the opening fence, 1-based. */
  line: number
  /** The fence's language: `ts`, `tsx`, `vue`, `svelte`, `stx`, … */
  lang: string
  /** The binding named by a `<!-- snippet: … -->` marker, if any. */
  label?: string
  code: string
}

export interface SnippetImport {
  from: string
  /** `[imported, local]` pairs; `default` and `*` for default and namespace imports. */
  bindings: Array<[string, string]>
  typeOnly: boolean
  sideEffect: boolean
}

const FENCE = /^```(\S*)\s*$/
const MARKER = /^<!--\s*snippet:\s*([\w-]+)\s*-->\s*$/

/** Every fenced code block of a page under `docs/`. */
export function docSnippets(file: string): DocSnippet[] {
  const path = resolve(DOCS_DIR, file)
  const lines = readFileSync(path, 'utf8').split('\n')
  const out: DocSnippet[] = []
  for (let i = 0; i < lines.length; i++) {
    const open = lines[i].match(FENCE)
    if (!open || !open[1])
      continue
    const start = i
    const body: string[] = []
    for (i++; i < lines.length && !/^```\s*$/.test(lines[i]); i++)
      body.push(lines[i])
    let label: string | undefined
    for (let j = start - 1; j >= 0 && j >= start - 2; j--) {
      const marker = lines[j].match(MARKER)
      if (marker) {
        label = marker[1]
        break
      }
      if (lines[j].trim())
        break
    }
    out.push({ file: relative(DOCS_DIR, path), line: start + 1, lang: open[1], label, code: body.join('\n') })
  }
  return out
}

/** The samples marked for `label` across `files`. Throws when there are none, so a dropped marker is noticed. */
export function bindingSnippets(label: string, files: string[]): DocSnippet[] {
  const found = files.flatMap(docSnippets).filter(s => s.label === label)
  if (!found.length)
    throw new Error(`no <!-- snippet: ${label} --> sample in ${files.join(', ')}`)
  return found
}

/** The script part of a sample: the `<script>` blocks of a Vue, Svelte or stx component, else all of it. */
export function snippetScript(snippet: DocSnippet): string {
  if (!['vue', 'svelte', 'stx', 'html'].includes(snippet.lang))
    return snippet.code
  return [...snippet.code.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n')
}

/** The markup part of a component sample, scripts removed; for TSX, the code itself. */
export function snippetMarkup(snippet: DocSnippet): string {
  return snippet.code.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
}

export function snippetImports(code: string): SnippetImport[] {
  const out: SnippetImport[] = []
  for (const m of code.matchAll(/^\s*import\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/gm)) {
    const typeOnly = !!m[1]
    const clause = m[2].trim()
    const bindings: Array<[string, string]> = []
    const named = clause.match(/\{([\s\S]*)\}/)
    const head = clause.replace(/\{[\s\S]*\}/, '').replace(/,\s*$/, '').trim()
    if (head.startsWith('* as '))
      bindings.push(['*', head.slice(5).trim()])
    else if (head)
      bindings.push(['default', head.replace(/,$/, '').trim()])
    if (named) {
      for (const part of named[1].split(',').map(p => p.trim()).filter(Boolean)) {
        if (part.startsWith('type '))
          continue
        const [imported, local] = part.split(/\s+as\s+/).map(s => s.trim())
        bindings.push([imported, local ?? imported])
      }
    }
    out.push({ from: m[3], bindings, typeOnly, sideEffect: false })
  }
  for (const m of code.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm))
    out.push({ from: m[1], bindings: [], typeOnly: false, sideEffect: true })
  return out
}

/** A parse error in the sample's script, or null. Markup is not parsed. */
export function snippetParseError(snippet: DocSnippet): string | null {
  const loader = snippet.lang === 'tsx' || snippet.lang === 'jsx' ? 'tsx' : 'ts'
  try {
    new Bun.Transpiler({ loader }).transformSync(snippetScript(snippet))
    return null
  }
  catch (err) {
    return `${snippet.file}:${snippet.line}: ${(err as Error).message}`
  }
}

/**
 * Imports of the sample that do not exist: a name a module does not export,
 * a module not given in `modules`, or a side-effect import (a stylesheet)
 * `resolveSpecifier` cannot resolve. Relative imports are the reader's own
 * files and are skipped, as are type-only imports.
 */
export function missingSnippetImports(
  snippet: DocSnippet,
  modules: Record<string, Record<string, unknown>>,
  resolveSpecifier: (specifier: string) => string,
): string[] {
  const missing: string[] = []
  for (const imp of snippetImports(snippetScript(snippet))) {
    if (imp.from.startsWith('.') || imp.typeOnly)
      continue
    if (imp.sideEffect) {
      try {
        resolveSpecifier(imp.from)
      }
      catch {
        missing.push(`'${imp.from}' (unresolvable)`)
      }
      continue
    }
    const mod = modules[imp.from]
    if (!mod) {
      missing.push(`'${imp.from}' (module not checked)`)
      continue
    }
    for (const [imported] of imp.bindings) {
      if (imported !== '*' && mod[imported] === undefined)
        missing.push(`${imported} from '${imp.from}'`)
    }
  }
  return missing
}

/** PascalCase components the markup uses. */
export function usedComponents(snippet: DocSnippet): string[] {
  const names = [...snippetMarkup(snippet).matchAll(/(?<![\w.$])<([A-Z][\w]*)/g)].map(m => m[1])
  return [...new Set(names)]
}

/** Components the markup uses that the sample does not import. */
export function unimportedComponents(snippet: DocSnippet): string[] {
  const locals = new Set(snippetImports(snippetScript(snippet)).flatMap(imp => imp.bindings.map(([, local]) => local)))
  return usedComponents(snippet).filter(name => !locals.has(name))
}
