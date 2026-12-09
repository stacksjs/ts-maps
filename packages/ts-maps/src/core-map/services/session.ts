// Geocoder sessions: one token from the first keystroke of a search until a
// suggestion is retrieved, the box is cleared, or the typing stops for a
// while. Hosted geocoders bill and rank by session, many cheap suggestions
// and one full retrieve, so every `suggest` of a session and the `retrieve`
// that ends it carry the same token.

import type { GeocoderProvider } from './types'

/** A random, opaque session token: a UUID where the platform has one. */
export function createSessionToken(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto
  if (typeof c?.randomUUID === 'function')
    return c.randomUUID()
  const bytes = new Uint8Array(16)
  if (typeof c?.getRandomValues === 'function') {
    c.getRandomValues(bytes)
  }
  else {
    for (let i = 0; i < bytes.length; i++)
      bytes[i] = Math.floor(Math.random() * 256)
  }
  // Format as an RFC 4122 UUID v4 so hosted geocoders that validate UUIDs accept fallback tokens.
  bytes[6] = (bytes[6]! & 0x0F) | 0x40
  bytes[8] = (bytes[8]! & 0x3F) | 0x80
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** Whether a provider has the suggest/retrieve pair, so typeahead should use it. */
export function hasSuggest(provider: GeocoderProvider | null | undefined): provider is GeocoderProvider & Required<Pick<GeocoderProvider, 'suggest' | 'retrieve'>> {
  return typeof provider?.suggest === 'function' && typeof provider.retrieve === 'function'
}

export interface GeocoderSessionOptions {
  /** Milliseconds without a call after which the next one starts a new session. Default 120000. */
  idleTimeout?: number
  /** The clock, for tests. Default `Date.now`. */
  now?: () => number
}

/**
 * The token of the current typing session. `token()` returns it, starting a
 * new one when there is none or the last call was longer ago than the idle
 * timeout; `end()` closes it, after a retrieve or a clear.
 */
export class GeocoderSession {
  idleTimeout: number
  private now: () => number
  private current?: string
  private last = 0

  constructor(options: GeocoderSessionOptions = {}) {
    this.idleTimeout = options.idleTimeout ?? 120_000
    this.now = options.now ?? (() => Date.now())
  }

  /** The token for a call made now. */
  token(): string {
    const now = this.now()
    if (!this.current || now - this.last > this.idleTimeout)
      this.current = createSessionToken()
    this.last = now
    return this.current
  }

  /** The current token, if a session is open, without touching it. */
  get active(): string | undefined {
    if (!this.current || this.now() - this.last > this.idleTimeout)
      return undefined
    return this.current
  }

  /** End the session: the next `token()` starts a new one. */
  end(): void {
    this.current = undefined
  }
}
