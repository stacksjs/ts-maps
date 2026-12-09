// A chain of geocoders: ask the first, and the next when it fails.
//
// The usual chain is a self-hosted Photon in front of the public one, or a
// keyless provider in front of a keyed one, so the keyed one is billed only
// for what the free one could not answer. A provider that is rate-limited is
// skipped without being asked until it may be asked again.

import type { GeocoderOptions, GeocoderProvider, GeocoderRetrieveOptions, GeocoderSuggestOptions, GeocodingResult, GeocodingSuggestion, LatLngLike } from '../types'
import { RateLimitError } from '../rate-limit'
import { hasSuggest } from '../session'

/** How many suggestion ids the chain remembers the provider of. */
const REMEMBERED = 500

export interface GeocoderChainOptions {
  /**
   * Ask the next provider when one answers with nothing, as well as when it
   * fails. Suits a regional instance in front of a global one. Default false,
   * since with search-as-you-type it doubles the requests for every query
   * the first provider has no answer to.
   */
  fallThroughOnEmpty?: boolean
}

function withoutSession(opts: GeocoderSuggestOptions): GeocoderOptions {
  const out: GeocoderSuggestOptions = { ...opts }
  delete out.sessionToken
  return out
}

function isAbort(err: unknown): boolean {
  const name = (err as Error)?.name
  return name === 'AbortError' || name === 'TimeoutError'
}

export class GeocoderChain implements GeocoderProvider {
  name: string
  providers: GeocoderProvider[]
  autocomplete: boolean
  attribution?: string
  private fallThroughOnEmpty: boolean
  private skipUntil = new Map<GeocoderProvider, number>()
  /** Which member each suggestion came from, and the result for those made from a `search`. */
  private origins = new Map<string, { provider: GeocoderProvider, result?: GeocodingResult }>()
  private seq = 0

  /**
   * Present when any member has `suggest`/`retrieve`. Members are asked in
   * order: one with `suggest` is asked for suggestions, one without is asked
   * to `search` and its results stand in as suggestions, so a fallback
   * keyless provider still answers when the first is down.
   */
  suggest?: (query: string, opts?: GeocoderSuggestOptions) => Promise<GeocodingSuggestion[]>
  /** The full result for a suggestion this chain made, from the member that made it. */
  retrieve?: (id: string, opts?: GeocoderRetrieveOptions) => Promise<GeocodingResult | null>

  constructor(providers: GeocoderProvider[], options: GeocoderChainOptions = {}) {
    if (!providers.length)
      throw new Error('GeocoderChain needs at least one provider')
    this.providers = providers
    this.name = `chain(${providers.map(p => p.name).join(',')})`
    this.autocomplete = providers.some(p => p.autocomplete !== false)
    this.fallThroughOnEmpty = options.fallThroughOnEmpty ?? false
    if (providers.some(p => hasSuggest(p))) {
      this.suggest = (query, opts) => this.runSuggest(query, opts)
      this.retrieve = (id, opts) => this.runRetrieve(id, opts)
    }
  }

  search(query: string, opts?: GeocoderOptions): Promise<GeocodingResult[]> {
    return this.run(p => p.search(query, opts))
  }

  reverse(center: LatLngLike, opts?: GeocoderOptions): Promise<GeocodingResult[]> {
    return this.run(p => p.reverse(center, opts))
  }

  private async runSuggest(query: string, opts?: GeocoderSuggestOptions): Promise<GeocodingSuggestion[]> {
    return this.run(async (provider) => {
      if (hasSuggest(provider)) {
        const suggestions = await provider.suggest(query, opts)
        for (const s of suggestions)
          this.remember(s.id, { provider })
        return suggestions
      }
      // A member without suggest answers with full results; the chain hands
      // them out as suggestions and keeps them for the retrieve.
      const results = await provider.search(query, opts && withoutSession(opts))
      return results.map((result) => {
        const id = `chain:${++this.seq}`
        this.remember(id, { provider, result })
        const [text, ...rest] = result.text.split(',').map(part => part.trim())
        return {
          id,
          text: text || result.text,
          secondaryText: rest.join(', ') || undefined,
          placeType: result.placeType,
          center: result.center,
          properties: result.properties,
        }
      })
    })
  }

  private async runRetrieve(id: string, opts?: GeocoderRetrieveOptions): Promise<GeocodingResult | null> {
    const origin = this.origins.get(id)
    if (origin?.result)
      return origin.result
    const provider = origin?.provider ?? this.providers.find(p => hasSuggest(p))
    if (!provider || !hasSuggest(provider))
      return null
    return provider.retrieve(id, opts)
  }

  private remember(id: string, origin: { provider: GeocoderProvider, result?: GeocodingResult }): void {
    this.origins.delete(id)
    this.origins.set(id, origin)
    if (this.origins.size > REMEMBERED)
      this.origins.delete(this.origins.keys().next().value!)
  }

  private async run<T>(ask: (provider: GeocoderProvider) => Promise<T[]>): Promise<T[]> {
    let failure: unknown
    let answered = false
    for (const provider of this.providers) {
      if ((this.skipUntil.get(provider) ?? 0) > Date.now())
        continue
      try {
        const results = await ask(provider)
        const credit = (provider as GeocoderProvider & { attribution?: string }).attribution
        if (typeof credit === 'string' && credit)
          this.attribution = credit
        answered = true
        if (results.length || !this.fallThroughOnEmpty)
          return results
      }
      catch (err) {
        if (isAbort(err))
          throw err
        if (err instanceof RateLimitError)
          this.skipUntil.set(provider, Date.now() + err.retryAfter)
        failure = err
      }
    }
    if (!answered && failure)
      throw failure
    if (!answered)
      throw new RateLimitError(this.name, this.nextAvailable())
    return []
  }

  private nextAvailable(): number {
    const soonest = Math.min(...this.providers.map(p => this.skipUntil.get(p) ?? 0))
    return Math.max(0, soonest - Date.now())
  }
}

/** `new GeocoderChain(providers, options)`. */
export function geocoderChain(providers: GeocoderProvider[], options?: GeocoderChainOptions): GeocoderChain {
  return new GeocoderChain(providers, options)
}
