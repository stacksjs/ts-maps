// Various utility functions, used internally.

export let lastId = 0

// Returns the unique ID of an object, assigning it one if it doesn't have it.
export function stamp(obj: any): number {
  if (!('_tsmap_id' in obj)) {
    obj._tsmap_id = ++lastId
  }
  return obj._tsmap_id
}

export function setLastId(id: number): void {
  lastId = id
}

// Returns a function which executes `fn` no more than one time per given amount of `time`.
export function throttle < T extends (...args: any[]) => any > (fn: T, time: number, context?: any): (...args: Parameters < T>) => void {
  let lock = false
  let queuedArgs: Parameters < T> | false = false

  function later(): void {
    lock = false
    if (queuedArgs) {
      wrapperFn.apply(context, queuedArgs as any)
      queuedArgs = false
    }
  }

  function wrapperFn(...args: Parameters < T>): void {
    if (lock) {
      queuedArgs = args
    }
    else {
      fn.apply(context, args)
      setTimeout(later, time)
      lock = true
    }
  }

  return wrapperFn
}

// Returns the number `num` modulo `range` so it lies within `range[0]` and `range[1]`.
export function wrapNum(x: number, range: [number, number] | number[], includeMax?: boolean): number {
  const max = range[1]
  const min = range[0]
  const d = max - min
  return x === max && includeMax ? x : ((x - min) % d + d) % d + min
}

// Always returns false.
export function falseFn(..._args: any[]): false { return false }

// Returns the number `num` rounded with specified `precision` (default 6 decimal places).
export function formatNum(num: number, precision?: number | false): number {
  if (precision === false)
  return num
  const pow = 10 ** (precision === undefined ? 6 : precision)
  return Math.round(num * pow) / pow
}

// Trims and splits the string on whitespace and returns the array of parts.
export function splitWords(str: string): string[] {
  return str.trim().split(/\s+/)
}

// Merges the given properties to the `options` of the `obj`, returning the resulting options.
export function setOptions < T extends { options?: Record<string, any> } > (obj: T, options?: Record<string, any>): Record<string, any> {
  if (!Object.hasOwn(obj, 'options')) {
    obj.options = obj.options ? Object.create(obj.options) : {}
  }
  if (options) {
    for (const i in options) {
      if (Object.hasOwn(options, i)) {
        (obj.options as any)[i] = options[i]
      }
    }
  }
  return obj.options!
}

// Matches `{<anything-but-braces>}`. The captured key is trimmed at call
// time — keeping the quantifier non-overlapping avoids the catastrophic
// backtracking path of the naive `\{ *([\w\- ]+) *\}` form.
const templateRe = /\{([^{}]+)\}/g

interface CompiledTemplate {
  literals: string[]
  keys: string[]
  rawMatches: string[]
}

const TEMPLATE_CACHE = new Map<string, CompiledTemplate>()
const TEMPLATE_CACHE_LIMIT = 64
let _lastTemplateStr = ''
let _lastTemplateCompiled: CompiledTemplate | null = null

function compileTemplate(str: string): CompiledTemplate {
  if (str === _lastTemplateStr && _lastTemplateCompiled !== null)
    return _lastTemplateCompiled
  let compiled = TEMPLATE_CACHE.get(str)
  if (compiled) {
    _lastTemplateStr = str
    _lastTemplateCompiled = compiled
    return compiled
  }
  const literals: string[] = []
  const keys: string[] = []
  const rawMatches: string[] = []
  templateRe.lastIndex = 0
  let lastEnd = 0
  let match = templateRe.exec(str)
  while (match !== null) {
    literals.push(str.slice(lastEnd, match.index))
    keys.push(match[1]!.trim())
    rawMatches.push(match[0]!)
    lastEnd = match.index + match[0]!.length
    match = templateRe.exec(str)
  }
  literals.push(str.slice(lastEnd))
  compiled = { literals, keys, rawMatches }
  if (TEMPLATE_CACHE.size >= TEMPLATE_CACHE_LIMIT) {
    const oldest = TEMPLATE_CACHE.keys().next().value
    if (oldest !== undefined)
      TEMPLATE_CACHE.delete(oldest)
  }
  TEMPLATE_CACHE.set(str, compiled)
  _lastTemplateStr = str
  _lastTemplateCompiled = compiled
  return compiled
}

// Simple templating facility: `'Hello {a}, {b}'` + `{a: 'foo', b: 'bar'}` -> `'Hello foo, bar'`.
export function template(str: string, data: Record<string, any>): string {
  const { literals, keys, rawMatches } = compileTemplate(str)
  const keyCount = keys.length
  if (keyCount === 0)
    return str
  let out = literals[0]!
  for (let i = 0; i < keyCount; i++) {
    let value = data[keys[i]!]
    if (value === undefined)
      throw new Error(`No value provided for variable ${rawMatches[i]!}`)
    if (typeof value === 'function')
      value = value(data)
    out += value
    out += literals[i + 1]!
  }
  return out
}

// No-op function.
export function noop(): void {}
