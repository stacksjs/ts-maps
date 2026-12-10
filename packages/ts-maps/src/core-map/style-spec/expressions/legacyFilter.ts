// Legacy (pre-v8 expressions) filter conversion. The old filter DSL was
// declarative shorthand: `['==', 'class', 'road']` meant "the feature's
// `class` property equals `'road'`". Expressions make the property access
// explicit via `['get', 'class']`. This module upgrades the former into the
// latter so the compiler can treat everything uniformly.

function convertSpecial(prop: string): unknown[] {
  // Special property names translate to evaluator builtins rather than `get`.
  if (prop === '$type') return ['geometry-type']
  if (prop === '$id') return ['id']
  return ['get', prop]
}

/**
 * Single-pass recursive upgrade: returns the original `filter` reference when
 * it is already modern (zero allocations), and allocates only along legacy
 * branches without double-walking nested trees.
 */
function convertNode(filter: unknown[]): unknown[] {
  const len = filter.length
  if (len === 0)
    return filter
  const head = filter[0]
  if (typeof head !== 'string')
    return filter

  switch (head) {
    case 'all':
    case 'any':
    case 'none': {
      let converted: unknown[] | null = null
      for (let i = 1; i < len; i++) {
        const child = filter[i]
        if (Array.isArray(child)) {
          const next = convertNode(child)
          if (next !== child) {
            if (converted === null)
              converted = filter.slice(0, i)
            converted.push(next)
            continue
          }
        }
        if (converted !== null)
          converted.push(child)
      }
      return converted ?? filter
    }
    case '==':
    case '!=':
    case '<':
    case '<=':
    case '>':
    case '>=': {
      const prop = filter[1]
      if (typeof prop !== 'string' || Array.isArray(filter[2]))
        return filter
      return [head, convertSpecial(prop), filter[2]]
    }
    case 'in':
    case '!in': {
      const prop = filter[1]
      if (typeof prop !== 'string')
        return filter
      // Modern `['in', 'needle', ['get', 'haystack']]` has an expression array at index 2.
      if (len === 3 && Array.isArray(filter[2]))
        return filter
      const out = filter.slice()
      out[1] = convertSpecial(prop)
      return out
    }
    default:
      return filter
  }
}

/**
 * Upgrade a legacy Mapbox filter to an equivalent expression-form filter.
 * Already-upgraded filters pass through unchanged so callers can apply this
 * blindly as a pre-pass.
 */
export function convertLegacyFilter(filter: unknown[]): unknown[] {
  if (!Array.isArray(filter))
    return filter
  return convertNode(filter)
}
