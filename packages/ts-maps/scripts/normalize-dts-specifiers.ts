#!/usr/bin/env bun
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'

const EXPLICIT_EXTENSION_RE = /\.(?:[cm]?js|json|css)$/i

interface SpecifierSpan {
  start: number
  end: number
  text: string
  quote: string
}

function isRelativeSpecifier(specifier: string): boolean {
  return specifier === '.'
    || specifier === '..'
    || specifier.startsWith('./')
    || specifier.startsWith('../')
}

function isIdentChar(code: number): boolean {
  return (code >= 48 && code <= 57) // 0-9
    || (code >= 65 && code <= 90) // A-Z
    || (code >= 97 && code <= 122) // a-z
    || code === 95 // _
    || code === 36 // $
}

function skipWhitespaceAndComments(source: string, index: number): number {
  let i = index
  const len = source.length
  while (i < len) {
    const ch = source[i]
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1
      continue
    }
    if (ch === '/' && source[i + 1] === '/') {
      i += 2
      while (i < len && source[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && source[i + 1] === '*') {
      i += 2
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i += 1
      i = Math.min(len, i + 2)
      continue
    }
    break
  }
  return i
}

function readQuotedString(source: string, start: number): SpecifierSpan | null {
  const quote = source[start]
  if (quote !== '\'' && quote !== '"')
    return null
  let i = start + 1
  const len = source.length
  while (i < len) {
    const ch = source[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === quote) {
      return {
        start,
        end: i + 1,
        text: source.slice(start + 1, i),
        quote,
      }
    }
    if (ch === '\n' || ch === '\r')
      return null
    i += 1
  }
  return null
}

/**
 * Scan a `.d.ts` file without matching inside comments or unrelated string literals,
 * collecting every relative module specifier from `from '...'`, `import '...'`, and `import('...')`.
 */
export function collectRelativeSpecifiers(source: string): SpecifierSpan[] {
  const spans: SpecifierSpan[] = []
  const len = source.length
  let i = 0

  while (i < len) {
    const ch = source[i]!

    // Skip single-line comments
    if (ch === '/' && source[i + 1] === '/') {
      i += 2
      while (i < len && source[i] !== '\n') i += 1
      continue
    }

    // Skip block / JSDoc comments
    if (ch === '/' && source[i + 1] === '*') {
      i += 2
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i += 1
      i = Math.min(len, i + 2)
      continue
    }

    // Skip string and template literals so we never match keywords inside them
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch
      i += 1
      while (i < len) {
        if (source[i] === '\\') {
          i += 2
          continue
        }
        if (source[i] === quote) {
          i += 1
          break
        }
        i += 1
      }
      continue
    }

    // Match identifier tokens `from` and `import` (not preceded by `.` or another identifier char)
    if (isIdentChar(source.charCodeAt(i))) {
      const wordStart = i
      while (i < len && isIdentChar(source.charCodeAt(i))) i += 1
      const word = source.slice(wordStart, i)

      // Ignore property accesses like `obj.from` or `obj.import`
      let prev = wordStart - 1
      while (prev >= 0 && (source[prev] === ' ' || source[prev] === '\t')) prev -= 1
      if (prev >= 0 && source[prev] === '.')
        continue

      if (word === 'from') {
        const next = skipWhitespaceAndComments(source, i)
        const literal = readQuotedString(source, next)
        if (literal) {
          if (isRelativeSpecifier(literal.text))
            spans.push(literal)
          i = literal.end
        }
        continue
      }

      if (word === 'import') {
        const next = skipWhitespaceAndComments(source, i)
        // Side-effect import: `import './foo'`
        const directLiteral = readQuotedString(source, next)
        if (directLiteral) {
          if (isRelativeSpecifier(directLiteral.text))
            spans.push(directLiteral)
          i = directLiteral.end
          continue
        }
        // Import type or dynamic import: `import('./foo')`
        if (source[next] === '(') {
          const argStart = skipWhitespaceAndComments(source, next + 1)
          const argLiteral = readQuotedString(source, argStart)
          if (argLiteral) {
            if (isRelativeSpecifier(argLiteral.text))
              spans.push(argLiteral)
            i = argLiteral.end
          }
        }
      }
      continue
    }

    i += 1
  }

  return spans
}

export function resolveDeclarationSpecifier(filePath: string, specifier: string): string {
  if (!isRelativeSpecifier(specifier) || EXPLICIT_EXTENSION_RE.test(specifier))
    return specifier

  const dir = dirname(filePath)
  const cleaned = specifier.endsWith('/') ? specifier.slice(0, -1) : specifier

  if (cleaned.endsWith('.ts') && !cleaned.endsWith('.d.ts')) {
    const stem = cleaned.slice(0, -3)
    if (existsSync(resolve(dir, `${stem}.d.ts`)))
      return `${stem}.js`
  }

  if (cleaned !== '.' && cleaned !== '..' && existsSync(resolve(dir, `${cleaned}.d.ts`)))
    return `${cleaned}.js`

  if (existsSync(resolve(dir, cleaned, 'index.d.ts')))
    return `${cleaned}/index.js`

  throw new Error(`Unable to resolve relative declaration specifier ${JSON.stringify(specifier)} from ${filePath}`)
}

function listDeclarationFiles(directory: string): string[] {
  if (!existsSync(directory))
    return []
  return readdirSync(directory).flatMap((entry) => {
    const full = resolve(directory, entry)
    return statSync(full).isDirectory()
      ? listDeclarationFiles(full)
      : entry.endsWith('.d.ts') ? [full] : []
  })
}

export function normalizeDeclarationSpecifiers(distDir: string): { filesUpdated: number, specifiersUpdated: number } {
  let filesUpdated = 0
  let specifiersUpdated = 0

  for (const filePath of listDeclarationFiles(distDir)) {
    const source = readFileSync(filePath, 'utf8')
    const spans = collectRelativeSpecifiers(source)
    const edits: Array<{ start: number, end: number, replacement: string }> = []

    for (const span of spans) {
      const resolved = resolveDeclarationSpecifier(filePath, span.text)
      if (resolved !== span.text)
        edits.push({ start: span.start, end: span.end, replacement: `${span.quote}${resolved}${span.quote}` })
    }

    if (edits.length === 0)
      continue

    edits.sort((a, b) => b.start - a.start)
    let updated = source
    for (const edit of edits)
      updated = `${updated.slice(0, edit.start)}${edit.replacement}${updated.slice(edit.end)}`

    writeFileSync(filePath, updated)
    filesUpdated += 1
    specifiersUpdated += edits.length
  }

  return { filesUpdated, specifiersUpdated }
}

export function findExtensionlessDeclarationSpecifiers(distDir: string): string[] {
  const problems: string[] = []
  for (const filePath of listDeclarationFiles(distDir)) {
    const source = readFileSync(filePath, 'utf8')
    for (const span of collectRelativeSpecifiers(source)) {
      if (!EXPLICIT_EXTENSION_RE.test(span.text))
        problems.push(`${relative(distDir, filePath)}: extensionless relative specifier ${JSON.stringify(span.text)}`)
    }
  }
  return problems
}

if (import.meta.main) {
  const distDir = resolve(import.meta.dir, '../dist')
  normalizeDeclarationSpecifiers(distDir)
}
