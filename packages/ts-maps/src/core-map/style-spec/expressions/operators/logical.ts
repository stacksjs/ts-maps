// Logical, comparison, and branching operators. These are what filters and
// `case` blocks lean on; keeping them in one file makes the branching story
// easy to reason about.

import type { CompiledExpression } from '../types'
import { ExpressionError } from '../errors'
import { registerOperator } from '../registry'

// Combine the three dependency flags across a variadic list of compiled
// children. Used by the N-ary short-circuit operators below.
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

// Loose equality that matches Mapbox-GL semantics: strict `===` for same-type
// comparisons; we don't follow JavaScript's `==` coercion rules — those lead
// to surprises in style authoring.
function strictEq(a: unknown, b: unknown): boolean {
  if (a === b) return true
  // NaN !== NaN by JS rules, which is what we want for styles too.
  return false
}

// Numeric comparator helper. Returns 0 (equal), -1 (a<b), 1 (a>b), or NaN if
// either side isn't a comparable scalar. Strings compare lexicographically.
function compare(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isNaN(a) || Number.isNaN(b)) return Number.NaN
    return a < b ? -1 : a > b ? 1 : 0
  }
  if (typeof a === 'string' && typeof b === 'string')
    return a < b ? -1 : a > b ? 1 : 0
  return Number.NaN
}

function isRawLiteral(raw: unknown): boolean {
  return raw === null
    || typeof raw === 'number'
    || typeof raw === 'string'
    || typeof raw === 'boolean'
    || (Array.isArray(raw) && raw.length === 2 && raw[0] === 'literal')
}

const CONST_CTX = { zoom: 0 }

export function registerLogicalOps(): void {
  registerOperator('!', (args, compile, path) => {
    if (args.length !== 1)
      throw new ExpressionError(`"!" expects 1 argument, got ${args.length}`, ['!', ...args], path)
    const inner = compile(args[0], 'boolean', path.concat(1))
    return {
      evaluate: ctx => !inner.evaluate(ctx),
      returnType: 'boolean',
      ...mergeDeps([inner]),
    }
  })

  registerOperator('==', (args, compile, path) => {
    if (args.length !== 2)
      throw new ExpressionError(`"==" expects 2 arguments, got ${args.length}`, ['==', ...args], path)
    const a = compile(args[0], 'value', path.concat(1))
    const b = compile(args[1], 'value', path.concat(2))
    const aConst = isRawLiteral(args[0])
    const bConst = isRawLiteral(args[1])
    if (bConst && !aConst) {
      const bv = b.evaluate(CONST_CTX)
      return {
        evaluate: ctx => a.evaluate(ctx) === bv,
        returnType: 'boolean',
        dependsOnZoom: a.dependsOnZoom,
        dependsOnFeature: a.dependsOnFeature,
        dependsOnFeatureState: a.dependsOnFeatureState,
      }
    }
    if (aConst && !bConst) {
      const av = a.evaluate(CONST_CTX)
      return {
        evaluate: ctx => av === b.evaluate(ctx),
        returnType: 'boolean',
        dependsOnZoom: b.dependsOnZoom,
        dependsOnFeature: b.dependsOnFeature,
        dependsOnFeatureState: b.dependsOnFeatureState,
      }
    }
    return {
      evaluate: ctx => a.evaluate(ctx) === b.evaluate(ctx),
      returnType: 'boolean',
      ...mergeDeps([a, b]),
    }
  })

  registerOperator('!=', (args, compile, path) => {
    if (args.length !== 2)
      throw new ExpressionError(`"!=" expects 2 arguments, got ${args.length}`, ['!=', ...args], path)
    const a = compile(args[0], 'value', path.concat(1))
    const b = compile(args[1], 'value', path.concat(2))
    const aConst = isRawLiteral(args[0])
    const bConst = isRawLiteral(args[1])
    if (bConst && !aConst) {
      const bv = b.evaluate(CONST_CTX)
      return {
        evaluate: ctx => a.evaluate(ctx) !== bv,
        returnType: 'boolean',
        dependsOnZoom: a.dependsOnZoom,
        dependsOnFeature: a.dependsOnFeature,
        dependsOnFeatureState: a.dependsOnFeatureState,
      }
    }
    if (aConst && !bConst) {
      const av = a.evaluate(CONST_CTX)
      return {
        evaluate: ctx => av !== b.evaluate(ctx),
        returnType: 'boolean',
        dependsOnZoom: b.dependsOnZoom,
        dependsOnFeature: b.dependsOnFeature,
        dependsOnFeatureState: b.dependsOnFeatureState,
      }
    }
    return {
      evaluate: ctx => a.evaluate(ctx) !== b.evaluate(ctx),
      returnType: 'boolean',
      ...mergeDeps([a, b]),
    }
  })

  const comparator = (name: '<' | '<=' | '>' | '>='): void => {
    registerOperator(name, (args, compile, path) => {
      if (args.length !== 2)
        throw new ExpressionError(`"${name}" expects 2 arguments, got ${args.length}`, [name, ...args], path)
      const a = compile(args[0], 'value', path.concat(1))
      const b = compile(args[1], 'value', path.concat(2))
      const deps = mergeDeps([a, b])
      // Constant numeric/string RHS fast path (e.g. `['>=', ['get', 'rank'], 3]`).
      if (isRawLiteral(args[1])) {
        const bv = b.evaluate(CONST_CTX)
        if (typeof bv === 'number' && !Number.isNaN(bv)) {
          if (name === '<') {
            return {
              evaluate: (ctx) => {
                const av = a.evaluate(ctx)
                return typeof av === 'number' && av < bv
              },
              returnType: 'boolean',
              ...deps,
            }
          }
          if (name === '<=') {
            return {
              evaluate: (ctx) => {
                const av = a.evaluate(ctx)
                return typeof av === 'number' && av <= bv
              },
              returnType: 'boolean',
              ...deps,
            }
          }
          if (name === '>') {
            return {
              evaluate: (ctx) => {
                const av = a.evaluate(ctx)
                return typeof av === 'number' && av > bv
              },
              returnType: 'boolean',
              ...deps,
            }
          }
          return {
            evaluate: (ctx) => {
              const av = a.evaluate(ctx)
              return typeof av === 'number' && av >= bv
            },
            returnType: 'boolean',
            ...deps,
          }
        }
        if (typeof bv === 'string') {
          if (name === '<') {
            return {
              evaluate: (ctx) => {
                const av = a.evaluate(ctx)
                return typeof av === 'string' && av < bv
              },
              returnType: 'boolean',
              ...deps,
            }
          }
          if (name === '<=') {
            return {
              evaluate: (ctx) => {
                const av = a.evaluate(ctx)
                return typeof av === 'string' && av <= bv
              },
              returnType: 'boolean',
              ...deps,
            }
          }
          if (name === '>') {
            return {
              evaluate: (ctx) => {
                const av = a.evaluate(ctx)
                return typeof av === 'string' && av > bv
              },
              returnType: 'boolean',
              ...deps,
            }
          }
          return {
            evaluate: (ctx) => {
              const av = a.evaluate(ctx)
              return typeof av === 'string' && av >= bv
            },
            returnType: 'boolean',
            ...deps,
          }
        }
      }
      if (name === '<') {
        return { evaluate: ctx => compare(a.evaluate(ctx), b.evaluate(ctx)) < 0, returnType: 'boolean', ...deps }
      }
      if (name === '<=') {
        return { evaluate: ctx => compare(a.evaluate(ctx), b.evaluate(ctx)) <= 0, returnType: 'boolean', ...deps }
      }
      if (name === '>') {
        return { evaluate: ctx => compare(a.evaluate(ctx), b.evaluate(ctx)) > 0, returnType: 'boolean', ...deps }
      }
      return { evaluate: ctx => compare(a.evaluate(ctx), b.evaluate(ctx)) >= 0, returnType: 'boolean', ...deps }
    })
  }
  comparator('<')
  comparator('<=')
  comparator('>')
  comparator('>=')

  // all — short-circuits on first false; empty list is true.
  registerOperator('all', (args, compile, path) => {
    const children = args.map((a, i) => compile(a, 'boolean', path.concat(i + 1)))
    const deps = mergeDeps(children)
    if (children.length === 2) {
      const c0 = children[0]!
      const c1 = children[1]!
      return {
        evaluate: ctx => Boolean(c0.evaluate(ctx) && c1.evaluate(ctx)),
        returnType: 'boolean',
        ...deps,
      }
    }
    if (children.length === 3) {
      const c0 = children[0]!
      const c1 = children[1]!
      const c2 = children[2]!
      return {
        evaluate: ctx => Boolean(c0.evaluate(ctx) && c1.evaluate(ctx) && c2.evaluate(ctx)),
        returnType: 'boolean',
        ...deps,
      }
    }
    return {
      evaluate: (ctx) => {
        for (let i = 0; i < children.length; i++)
          if (!children[i]!.evaluate(ctx)) return false
        return true
      },
      returnType: 'boolean',
      ...deps,
    }
  })

  // any — short-circuits on first true; empty list is false.
  registerOperator('any', (args, compile, path) => {
    const children = args.map((a, i) => compile(a, 'boolean', path.concat(i + 1)))
    const deps = mergeDeps(children)
    if (children.length === 2) {
      const c0 = children[0]!
      const c1 = children[1]!
      return {
        evaluate: ctx => Boolean(c0.evaluate(ctx) || c1.evaluate(ctx)),
        returnType: 'boolean',
        ...deps,
      }
    }
    if (children.length === 3) {
      const c0 = children[0]!
      const c1 = children[1]!
      const c2 = children[2]!
      return {
        evaluate: ctx => Boolean(c0.evaluate(ctx) || c1.evaluate(ctx) || c2.evaluate(ctx)),
        returnType: 'boolean',
        ...deps,
      }
    }
    return {
      evaluate: (ctx) => {
        for (let i = 0; i < children.length; i++)
          if (children[i]!.evaluate(ctx)) return true
        return false
      },
      returnType: 'boolean',
      ...deps,
    }
  })

  // none — legacy filter form, true iff every child is false.
  registerOperator('none', (args, compile, path) => {
    const children = args.map((a, i) => compile(a, 'boolean', path.concat(i + 1)))
    return {
      evaluate: (ctx) => {
        for (let i = 0; i < children.length; i++)
          if (children[i]!.evaluate(ctx)) return false
        return true
      },
      returnType: 'boolean',
      ...mergeDeps(children),
    }
  })

  // case — condition/value pairs, terminated by a fallback.
  registerOperator('case', (args, compile, path, expected) => {
    if (args.length < 3 || args.length % 2 !== 1)
      throw new ExpressionError(
        `"case" expects an odd number of arguments >= 3 (cond, val, ..., fallback), got ${args.length}`,
        ['case', ...args],
        path,
      )
    const branches: Array<{ cond: CompiledExpression, val: CompiledExpression }> = []
    for (let i = 0; i < args.length - 1; i += 2) {
      branches.push({
        cond: compile(args[i], 'boolean', path.concat(i + 1)),
        val: compile(args[i + 1], expected, path.concat(i + 2)),
      })
    }
    const fallback = compile(args[args.length - 1], expected, path.concat(args.length))
    const all: CompiledExpression[] = [fallback]
    for (const b of branches) {
      all.push(b.cond)
      all.push(b.val)
    }
    return {
      evaluate: (ctx) => {
        for (let i = 0; i < branches.length; i++) {
          const br = branches[i]!
          if (br.cond.evaluate(ctx)) return br.val.evaluate(ctx)
        }
        return fallback.evaluate(ctx)
      },
      returnType: expected,
      ...mergeDeps(all),
    }
  })

  // match — pattern dispatch. Labels may be scalars or arrays of scalars.
  registerOperator('match', (args, compile, path, expected) => {
    if (args.length < 4 || args.length % 2 !== 0)
      throw new ExpressionError(
        `"match" expects input, (label, value)+, fallback — got ${args.length} arguments`,
        ['match', ...args],
        path,
      )
    const input = compile(args[0], 'value', path.concat(1))
    const table = new Map<unknown, CompiledExpression>()
    const all: CompiledExpression[] = [input]
    for (let i = 1; i < args.length - 1; i += 2) {
      const label = args[i]
      const labels = Array.isArray(label) ? label : [label]
      for (const l of labels) {
        if (typeof l !== 'string' && typeof l !== 'number' && typeof l !== 'boolean')
          throw new ExpressionError(
            '"match" labels must be strings, numbers, or booleans',
            ['match', ...args],
            path.concat(i + 1),
          )
      }
      const val = compile(args[i + 1], expected, path.concat(i + 2))
      all.push(val)
      for (const l of labels) {
        // NaN never matches under strictEq; first-declared label wins on duplicates.
        if (!(typeof l === 'number' && Number.isNaN(l)) && !table.has(l))
          table.set(l, val)
      }
    }
    const fallback = compile(args[args.length - 1], expected, path.concat(args.length))
    all.push(fallback)
    // Constant-value fast path: when every branch output and the fallback are
    // raw literals, map labels directly to their resolved values to skip the
    // second `.evaluate(ctx)` dispatch on every feature.
    let allConstOutputs = isRawLiteral(args[args.length - 1])
    if (allConstOutputs) {
      for (let i = 2; i < args.length - 1; i += 2) {
        if (!isRawLiteral(args[i])) {
          allConstOutputs = false
          break
        }
      }
    }
    if (allConstOutputs) {
      const valueTable = new Map<unknown, unknown>()
      for (const [k, v] of table)
        valueTable.set(k, v.evaluate(CONST_CTX))
      const fallbackVal = fallback.evaluate(CONST_CTX)
      return {
        evaluate: (ctx) => {
          const x = input.evaluate(ctx)
          if (typeof x === 'number' && Number.isNaN(x))
            return fallbackVal
          const hit = valueTable.get(x)
          return hit !== undefined || valueTable.has(x) ? hit : fallbackVal
        },
        returnType: expected,
        ...mergeDeps(all),
      }
    }
    return {
      evaluate: (ctx) => {
        const x = input.evaluate(ctx)
        if (typeof x === 'number' && Number.isNaN(x))
          return fallback.evaluate(ctx)
        const hit = table.get(x)
        return hit ? hit.evaluate(ctx) : fallback.evaluate(ctx)
      },
      returnType: expected,
      ...mergeDeps(all),
    }
  })

  // coalesce — first non-null argument wins.
  registerOperator('coalesce', (args, compile, path, expected) => {
    if (args.length === 0)
      throw new ExpressionError('"coalesce" expects at least 1 argument', ['coalesce'], path)
    const children = args.map((a, i) => compile(a, expected, path.concat(i + 1)))
    return {
      evaluate: (ctx) => {
        for (let i = 0; i < children.length; i++) {
          const v = children[i]!.evaluate(ctx)
          if (v !== null && v !== undefined) return v
        }
        return null
      },
      returnType: expected,
      ...mergeDeps(children),
    }
  })

  /*
   * `in` comes in two shapes, and both have to work.
   *
   * The modern spec form is `["in", needle, haystack]`, where the haystack is
   * an expression evaluating to an array or a string — usually
   * `["literal", [...]]`. The legacy filter form is `["in", key, v0, v1, …]`,
   * comparing a property against a list of raw values.
   *
   * Only the legacy shape used to be implemented, so the modern one compared
   * the needle against the single argument `["literal", [...]]` itself and was
   * therefore always false. That is not a corner case: it is the form the
   * built-in basemap style is written in, so `road-major` drew nothing and
   * `road-minor` — a negated `in` — drew every road class instead of the ones
   * left over.
   *
   * The two are told apart by the haystack: the modern form's is always an
   * expression, so an array, while a legacy value list is scalars. That
   * separates them even when the modern needle is itself a plain string —
   * `["in", "oto", ["literal", "motorway"]]` — which a rule based on the first
   * argument alone would misread as legacy.
   */
  registerOperator('in', (args, compile, path) => {
    if (args.length < 1)
      throw new ExpressionError('"in" expects at least 1 argument', ['in', ...args], path)

    if (args.length === 2 && Array.isArray(args[1])) {
      const needle = compile(args[0], 'value', path.concat(1))
      const haystack = compile(args[1], 'value', path.concat(2))
      if (!haystack.dependsOnZoom && !haystack.dependsOnFeature && !haystack.dependsOnFeatureState) {
        const constantHay = haystack.evaluate({ zoom: 0 })
        if (Array.isArray(constantHay)) {
          if (constantHay.length >= 4) {
            const set = new Set<unknown>()
            for (let i = 0; i < constantHay.length; i++) {
              const v = constantHay[i]
              if (!(typeof v === 'number' && Number.isNaN(v)))
                set.add(v)
            }
            return {
              evaluate: (ctx) => {
                const x = needle.evaluate(ctx)
                if (typeof x === 'number' && Number.isNaN(x))
                  return false
                return set.has(x)
              },
              returnType: 'boolean',
              ...mergeDeps([needle]),
            }
          }
          return {
            evaluate: (ctx) => {
              const x = needle.evaluate(ctx)
              for (let i = 0; i < constantHay.length; i++) {
                if (strictEq(x, constantHay[i]))
                  return true
              }
              return false
            },
            returnType: 'boolean',
            ...mergeDeps([needle]),
          }
        }
        if (typeof constantHay === 'string') {
          return {
            evaluate: (ctx) => {
              const x = needle.evaluate(ctx)
              return typeof x === 'string' && constantHay.includes(x)
            },
            returnType: 'boolean',
            ...mergeDeps([needle]),
          }
        }
        return {
          evaluate: () => false,
          returnType: 'boolean',
          ...mergeDeps([needle]),
        }
      }
      return {
        evaluate: (ctx) => {
          const x = needle.evaluate(ctx)
          const hay = haystack.evaluate(ctx)
          if (Array.isArray(hay)) {
            for (let i = 0; i < hay.length; i++) {
              if (strictEq(x, hay[i]))
                return true
            }
            return false
          }
          // A string haystack is a substring test, as the spec defines it.
          if (typeof hay === 'string')
            return typeof x === 'string' && hay.includes(x)
          return false
        },
        returnType: 'boolean',
        ...mergeDeps([needle, haystack]),
      }
    }

    const input = compile(args[0], 'value', path.concat(1))
    const haystack = args.slice(1)
    if (haystack.length >= 4) {
      const set = new Set<unknown>()
      for (let i = 0; i < haystack.length; i++) {
        const v = haystack[i]
        if (!(typeof v === 'number' && Number.isNaN(v)))
          set.add(v)
      }
      return {
        evaluate: (ctx) => {
          const x = input.evaluate(ctx)
          if (typeof x === 'number' && Number.isNaN(x))
            return false
          return set.has(x)
        },
        returnType: 'boolean',
        ...mergeDeps([input]),
      }
    }
    return {
      evaluate: (ctx) => {
        const x = input.evaluate(ctx)
        for (let i = 0; i < haystack.length; i++)
          if (strictEq(x, haystack[i])) return true
        return false
      },
      returnType: 'boolean',
      ...mergeDeps([input]),
    }
  })

  registerOperator('!in', (args, compile, path) => {
    if (args.length < 1)
      throw new ExpressionError('"!in" expects at least 1 argument', ['!in', ...args], path)
    const input = compile(args[0], 'value', path.concat(1))
    const haystack = args.slice(1)
    if (haystack.length >= 4) {
      const set = new Set<unknown>()
      for (let i = 0; i < haystack.length; i++) {
        const v = haystack[i]
        if (!(typeof v === 'number' && Number.isNaN(v)))
          set.add(v)
      }
      return {
        evaluate: (ctx) => {
          const x = input.evaluate(ctx)
          if (typeof x === 'number' && Number.isNaN(x))
            return true
          return !set.has(x)
        },
        returnType: 'boolean',
        ...mergeDeps([input]),
      }
    }
    return {
      evaluate: (ctx) => {
        const x = input.evaluate(ctx)
        for (let i = 0; i < haystack.length; i++)
          if (strictEq(x, haystack[i])) return false
        return true
      },
      returnType: 'boolean',
      ...mergeDeps([input]),
    }
  })

  // Legacy `!has` — complement of `has`, parallel to the non-negated form.
  registerOperator('!has', (args, _compile, path) => {
    if (args.length < 1 || args.length > 2)
      throw new ExpressionError(`"!has" expects 1 or 2 arguments, got ${args.length}`, ['!has', ...args], path)
    if (typeof args[0] !== 'string')
      throw new ExpressionError('"!has" key must be a string literal', ['!has', ...args], path)
    const key = args[0]
    return {
      evaluate: (ctx) => {
        const props = ctx.feature ? ctx.feature.properties : undefined
        return props ? !Object.prototype.hasOwnProperty.call(props, key) : true
      },
      returnType: 'boolean',
      dependsOnZoom: false,
      dependsOnFeature: true,
      dependsOnFeatureState: false,
    }
  })
}
