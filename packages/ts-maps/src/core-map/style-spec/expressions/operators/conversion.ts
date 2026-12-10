// Type-coercion operators. These are the bridge between the loose `value`
// return type used throughout the DSL and the narrowly-typed paint/layout
// properties that consume evaluator output.

import type { CompiledExpression, RGBA } from '../types'
import { parseColorReadonly } from '../Color'
import { ExpressionError } from '../errors'
import { registerOperator } from '../registry'

function mergeDeps(children: CompiledExpression[]): {
  dependsOnZoom: boolean
  dependsOnFeature: boolean
  dependsOnFeatureState: boolean
} {
  let z = false
  let f = false
  let s = false
  for (const c of children) {
    if (c.dependsOnZoom) z = true
    if (c.dependsOnFeature) f = true
    if (c.dependsOnFeatureState) s = true
  }
  return { dependsOnZoom: z, dependsOnFeature: f, dependsOnFeatureState: s }
}

// The runtime type an assertion checks for. Colours are strings here, so a
// colour passes a `string` assertion, as a CSS string would.
function typeOfValue(v: unknown): 'string' | 'number' | 'boolean' | 'object' | 'array' | 'null' {
  if (v === null || v === undefined) return 'null'
  if (Array.isArray(v)) return 'array'
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return typeof v as 'string' | 'number' | 'boolean'
  return 'object'
}

/**
 * Type assertions: `["number", v, fallback…]` and its kin return the first
 * argument that is of the type, and fail when none is. The usual use is a
 * default for a value that may be missing —
 * `["boolean", ["feature-state", "hover"], false]` before any hover.
 */
function registerAssertion(name: 'string' | 'number' | 'boolean' | 'object'): void {
  registerOperator(name, (args, compile, path) => {
    if (args.length < 1)
      throw new ExpressionError(`"${name}" expects at least 1 argument`, [name, ...args], path)
    const children = args.map((a, i) => compile(a, 'value', path.concat(i + 1)))
    const expr = [name, ...args]
    const deps = mergeDeps(children)
    const returnType = name === 'object' ? 'value' : name

    // Fast paths for the universal 2-arg fallback form, e.g.
    // `['number', ['get', 'height'], 12]` or `['boolean', ['feature-state', 'hover'], false]`.
    if (children.length === 2 && name !== 'object') {
      const c0 = children[0]!
      const c1 = children[1]!
      const raw1 = args[1]
      if (name === 'number' && typeof raw1 === 'number') {
        return {
          evaluate: (ctx) => {
            const v = c0.evaluate(ctx)
            return typeof v === 'number' ? v : raw1
          },
          returnType,
          ...deps,
        }
      }
      if (name === 'boolean' && typeof raw1 === 'boolean') {
        return {
          evaluate: (ctx) => {
            const v = c0.evaluate(ctx)
            return typeof v === 'boolean' ? v : raw1
          },
          returnType,
          ...deps,
        }
      }
      if (name === 'string' && typeof raw1 === 'string') {
        return {
          evaluate: (ctx) => {
            const v = c0.evaluate(ctx)
            return typeof v === 'string' ? v : raw1
          },
          returnType,
          ...deps,
        }
      }
      return {
        evaluate: (ctx) => {
          const v0 = c0.evaluate(ctx)
          if (typeof v0 === name) return v0
          const v1 = c1.evaluate(ctx)
          if (typeof v1 === name) return v1
          throw new ExpressionError(`"${name}": expected ${name}, got ${typeOfValue(v1)}`, expr)
        },
        returnType,
        ...deps,
      }
    }

    return {
      evaluate: (ctx) => {
        let last: unknown
        for (let i = 0; i < children.length; i++) {
          last = children[i]!.evaluate(ctx)
          if (typeOfValue(last) === name) return last
        }
        throw new ExpressionError(`"${name}": expected ${name}, got ${typeOfValue(last)}`, expr)
      },
      returnType,
      ...deps,
    }
  })
}

export function registerConversionOps(): void {
  registerAssertion('string')
  registerAssertion('number')
  registerAssertion('boolean')
  registerAssertion('object')

  // array — `["array", v]`, `["array", type, v]` or `["array", type, n, v]`:
  // the value, if it is an array (of that item type, of that length).
  registerOperator('array', (args, compile, path) => {
    const expr = ['array', ...args]
    if (args.length < 1 || args.length > 3)
      throw new ExpressionError(`"array" expects 1 to 3 arguments, got ${args.length}`, expr, path)
    const itemType = args.length > 1 ? args[0] : undefined
    const length = args.length > 2 ? args[1] : undefined
    if (itemType !== undefined && itemType !== 'string' && itemType !== 'number' && itemType !== 'boolean')
      throw new ExpressionError(`"array": item type must be "string", "number" or "boolean", got ${JSON.stringify(itemType)}`, expr, path.concat(1))
    if (length !== undefined && (typeof length !== 'number' || !Number.isInteger(length) || length < 0))
      throw new ExpressionError(`"array": length must be a whole number, got ${JSON.stringify(length)}`, expr, path.concat(2))
    const inner = compile(args[args.length - 1], 'value', path.concat(args.length))
    return {
      evaluate: (ctx) => {
        const v = inner.evaluate(ctx)
        const ok = Array.isArray(v)
          && (length === undefined || v.length === length)
          && (itemType === undefined || v.every(item => typeOfValue(item) === itemType))
        if (!ok) {
          const size = length === undefined ? '' : `, ${length}`
          const want = itemType === undefined ? 'array' : `array<${itemType}${size}>`
          throw new ExpressionError(`"array": expected ${want}, got ${typeOfValue(v)}`, expr)
        }
        return v
      },
      returnType: 'array',
      ...mergeDeps([inner]),
    }
  })

  // to-string — mirrors JavaScript's coercion except that objects render as
  // JSON to stay predictable in tile-label templates.
  registerOperator('to-string', (args, compile, path) => {
    if (args.length !== 1)
      throw new ExpressionError(`"to-string" expects 1 argument, got ${args.length}`, ['to-string', ...args], path)
    const inner = compile(args[0], 'value', path.concat(1))
    return {
      evaluate: (ctx) => {
        const v = inner.evaluate(ctx)
        if (v === null || v === undefined) return ''
        if (typeof v === 'string') return v
        if (typeof v === 'number' || typeof v === 'boolean') return String(v)
        try { return JSON.stringify(v) }
        catch { return String(v) }
      },
      returnType: 'string',
      ...mergeDeps([inner]),
    }
  })

  // to-number — Mapbox tries each argument in turn, returning the first that
  // coerces cleanly; if none work it throws. We follow that rule, including
  // its edges: null is 0 (a missing property counts as zero, not as a reason
  // to try the next argument), and so is an empty string, as `Number('')`.
  registerOperator('to-number', (args, compile, path) => {
    if (args.length < 1)
      throw new ExpressionError('"to-number" expects at least 1 argument', ['to-number', ...args], path)
    const children = args.map((a, i) => compile(a, 'value', path.concat(i + 1)))
    const expr = ['to-number', ...args]
    return {
      evaluate: (ctx) => {
        for (let i = 0; i < children.length; i++) {
          const v = children[i]!.evaluate(ctx)
          if (v === null || v === undefined) return 0
          if (typeof v === 'number') {
            if (!Number.isNaN(v)) return v
            continue
          }
          if (typeof v === 'boolean') return v ? 1 : 0
          if (typeof v === 'string') {
            const n = Number(v)
            if (!Number.isNaN(n)) return n
          }
        }
        throw new ExpressionError('"to-number": could not convert any argument to a number', expr)
      },
      returnType: 'number',
      ...mergeDeps(children),
    }
  })

  // to-boolean — empty string, 0, null, undefined, and NaN are false.
  registerOperator('to-boolean', (args, compile, path) => {
    if (args.length !== 1)
      throw new ExpressionError(`"to-boolean" expects 1 argument, got ${args.length}`, ['to-boolean', ...args], path)
    const inner = compile(args[0], 'value', path.concat(1))
    return {
      evaluate: (ctx) => {
        const v = inner.evaluate(ctx)
        if (v === null || v === undefined) return false
        if (typeof v === 'number') return v !== 0 && !Number.isNaN(v)
        if (typeof v === 'string') return v.length > 0
        if (typeof v === 'boolean') return v
        if (Array.isArray(v)) return v.length > 0
        if (typeof v === 'object') return true
        return Boolean(v)
      },
      returnType: 'boolean',
      ...mergeDeps([inner]),
    }
  })

  // to-rgba — inverse of `to-color`: surfaces the [r, g, b, a] channels so
  // they can be plugged back into further computation.
  registerOperator('to-rgba', (args, compile, path) => {
    if (args.length !== 1)
      throw new ExpressionError(`"to-rgba" expects 1 argument, got ${args.length}`, ['to-rgba', ...args], path)
    const inner = compile(args[0], 'color', path.concat(1))
    const expr = ['to-rgba', ...args]
    return {
      evaluate: (ctx) => {
        const v = inner.evaluate(ctx)
        const rgba = coerceColor(v)
        if (!rgba) throw new ExpressionError(`"to-rgba": cannot convert ${String(v)} to a color`, expr)
        // Mapbox uses 0..255 for the first three channels and 0..1 for alpha.
        return [
          Math.round(rgba[0] * 255),
          Math.round(rgba[1] * 255),
          Math.round(rgba[2] * 255),
          rgba[3],
        ]
      },
      returnType: 'array',
      ...mergeDeps([inner]),
    }
  })

  // to-color — accepts a CSS string or a 3-/4-element numeric array. Throws
  // on anything else so downstream color interpolation doesn't silently fail.
  registerOperator('to-color', (args, compile, path) => {
    if (args.length < 1)
      throw new ExpressionError('"to-color" expects at least 1 argument', ['to-color', ...args], path)
    const children = args.map((a, i) => compile(a, 'value', path.concat(i + 1)))
    const expr = ['to-color', ...args]
    const deps = mergeDeps(children)

    if (children.length === 2 && typeof args[1] === 'string') {
      const fallbackFormatted = formatCoercedColor(args[1])
      if (fallbackFormatted !== null) {
        const c0 = children[0]!
        return {
          evaluate: (ctx) => {
            const formatted = formatCoercedColor(c0.evaluate(ctx))
            return formatted !== null ? formatted : fallbackFormatted
          },
          returnType: 'color',
          ...deps,
        }
      }
    }

    return {
      evaluate: (ctx) => {
        for (let i = 0; i < children.length; i++) {
          const formatted = formatCoercedColor(children[i]!.evaluate(ctx))
          if (formatted !== null) return formatted
        }
        throw new ExpressionError('"to-color": could not convert any argument to a color', expr)
      },
      returnType: 'color',
      ...deps,
    }
  })
}

const _formattedColorCache = new Map<string, string | null>()
const FORMATTED_COLOR_CACHE_LIMIT = 128
let _lastColorStr = ''
let _lastColorFormatted: string | null = null
let _hasLastColor = false

function formatCoercedColor(v: unknown): string | null {
  if (typeof v === 'string') {
    if (_hasLastColor && v === _lastColorStr)
      return _lastColorFormatted
    let cached = _formattedColorCache.get(v)
    if (cached === undefined) {
      const parsed = parseColorReadonly(v)
      cached = parsed ? formatRgba(parsed) : null
      if (_formattedColorCache.size >= FORMATTED_COLOR_CACHE_LIMIT) {
        const oldest = _formattedColorCache.keys().next().value
        if (oldest !== undefined)
          _formattedColorCache.delete(oldest)
      }
      _formattedColorCache.set(v, cached)
    }
    _lastColorStr = v
    _lastColorFormatted = cached
    _hasLastColor = true
    return cached
  }
  if (Array.isArray(v) && (v.length === 3 || v.length === 4)) {
    const r = Number(v[0])
    const g = Number(v[1])
    const b = Number(v[2])
    const a = v.length === 4 ? Number(v[3]) : 1
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) || Number.isNaN(a)) return null
    const rc = r < 0 ? 0 : r > 255 ? 255 : Math.round(r)
    const gc = g < 0 ? 0 : g > 255 ? 255 : Math.round(g)
    const bc = b < 0 ? 0 : b > 255 ? 255 : Math.round(b)
    const ac = a < 0 ? 0 : a > 1 ? 1 : a
    if (ac === 1) return `rgba(${rc},${gc},${bc},1)`
    if (ac === 0) return `rgba(${rc},${gc},${bc},0)`
    return `rgba(${rc},${gc},${bc},${Math.round(ac * 10000) / 10000})`
  }
  return null
}

// Normalise a `value` slot into an RGBA tuple. Accepts CSS strings, 3-tuples
// (r,g,b), and 4-tuples (r,g,b,a). Numeric values are read as 0..255.
function coerceColor(v: unknown): readonly [number, number, number, number] | RGBA | null {
  if (typeof v === 'string') return parseColorReadonly(v)
  if (Array.isArray(v) && (v.length === 3 || v.length === 4)) {
    const r = Number(v[0])
    const g = Number(v[1])
    const b = Number(v[2])
    const a = v.length === 4 ? Number(v[3]) : 1
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) || Number.isNaN(a)) return null
    return [clamp01(r / 255), clamp01(g / 255), clamp01(b / 255), clamp01(a)]
  }
  return null
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n
}

function formatRgba(c: readonly [number, number, number, number]): string {
  const r = Math.round(clamp01(c[0]) * 255)
  const g = Math.round(clamp01(c[1]) * 255)
  const b = Math.round(clamp01(c[2]) * 255)
  const a = clamp01(c[3])
  if (a === 1) return `rgba(${r},${g},${b},1)`
  if (a === 0) return `rgba(${r},${g},${b},0)`
  return `rgba(${r},${g},${b},${Math.round(a * 10000) / 10000})`
}
