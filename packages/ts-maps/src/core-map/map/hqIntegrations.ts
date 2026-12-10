import type { Evented } from '../core/Events'
import type { MapOptions } from './Map'

interface Destination { key: string, host?: string }
export interface HQEvent {
  name: string
  level: 'info' | 'error'
  timestamp: string
  durationMs?: number
  error?: { name: string, message: string, stack?: string }
}

/** Opt-in, per-map telemetry. Only public ingestion keys belong in browser config. */
export interface HQIntegrations {
  bughq?: Destination | false
  analyticshq?: { site: string, host?: string, url?: string } | false
  loghq?: Destination | false
  environment?: string
  release?: string
  /** Fraction of non-error events to collect, from 0 to 1. Errors are independent. */
  sampleRate?: number
  /** At most this many events may wait for delivery. Default 50, maximum 100. */
  maxQueue?: number
  /** Milliseconds between deliveries. Default 5000, minimum 100. */
  flushIntervalMs?: number
  /** Return null to suppress an event, e.g. until the host has consent. */
  beforeSend?: (event: HQEvent) => HQEvent | null
  /** Custom transport for proxies and tests; defaults to global fetch. */
  fetch?: (url: string, init: RequestInit) => Promise<Response>
}

/** Import a maps.config.ts exporting this value and pass it to new Map(). */
export function defineMapConfig<T extends MapOptions>(config: T): T { return config }

export interface HQTelemetry { flush: () => Promise<void>, destroy: () => void }

const events = ['load', 'moveend', 'zoomend', 'style.load', 'rendererchange', 'offline:mode', 'offline:download']
// Error strings can contain signed resource URLs. Never export their queries or fragments.
function redact(text: string): string {
  return text.replace(/https?:\/\/[^\s"'<>]+/g, (value) => {
    try {
      const url = new URL(value)
      return `${url.origin}${url.pathname}`
    }
    catch { return '[url]' }
  }).slice(0, 4096)
}

export function attachHQIntegrations(map: Evented, options?: HQIntegrations | false): HQTelemetry | undefined {
  if (!options || !(options.bughq || options.analyticshq || options.loghq)) return
  const config = options
  const queue: HQEvent[] = []
  const layers = new Set<Evented>()
  const started = performance.now()
  const limit = Math.max(1, Math.min(100, Math.floor(config.maxQueue || 50)))
  const sampleRate = Number.isFinite(config.sampleRate) ? Math.max(0, Math.min(1, config.sampleRate!)) : 1
  const transport = config.fetch ?? globalThis.fetch
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending: Promise<void> | undefined
  let disposed = false

  async function post(host: string, path: string, payload: unknown, key?: string): Promise<void> {
    try {
      const url = new URL(`${host.replace(/\/+$/, '')}${path}`)
      if (!['https:', 'http:'].includes(url.protocol)) return
      await transport(url.href, {
        method: 'POST', credentials: 'omit', keepalive: true,
        signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json', ...(key ? { 'X-LogHQ-Key': key } : {}) },
        body: JSON.stringify(payload),
      })
    }
    catch { /* Telemetry failure must never interrupt rendering or report itself. */ }
  }

  async function deliver(event: HQEvent): Promise<void> {
    const context = { event: event.name, duration_ms: event.durationMs }
    const common = { environment: config.environment ?? 'production', release: config.release, timestamp: event.timestamp }
    const sends: Promise<void>[] = []
    if (config.bughq && event.error) {
      sends.push(post(config.bughq.host ?? 'https://bughq.org', '/errors', {
        ...common, key: config.bughq.key, type: event.error.name,
        message: event.error.message, stack: event.error.stack, level: 'error',
        framework: 'ts-maps', extra: context,
      }))
    }
    if (config.analyticshq && event.level !== 'error') {
      // No coordinates, search text, feature properties, referrers, or identifiers.
      // Page origin alone is sufficient to attribute an event to the configured site.
      let url = config.analyticshq.url ?? (typeof location === 'undefined' ? '' : location.origin)
      try { url = new URL(url).origin }
      catch { url = '' }
      sends.push(post(config.analyticshq.host ?? 'https://analyticshq.org', '/collect', {
        s: config.analyticshq.site, e: event.name, u: url, r: '',
        p: context, environment: common.environment,
      }))
    }
    if (config.loghq) {
      sends.push(post(config.loghq.host ?? 'https://loghq.org', '/logs', {
        logs: [{ ...common, message: event.error?.message ?? event.name, level: event.level, channel: 'ts-maps', context }],
      }, config.loghq.key))
    }
    await Promise.all(sends)
  }

  function schedule(): void {
    if (disposed || timer || !queue.length) return
    timer = setTimeout(() => {
      timer = undefined
      void flush()
    }, Math.max(100, config.flushIntervalMs || 5000))
    timer.unref?.()
  }

  async function flush(): Promise<void> {
    if (timer) {
      clearTimeout(timer)
      timer = undefined
    }
    if (pending) {
      await pending
      if (queue.length) return flush()
      return
    }
    const batch = queue.splice(0)
    pending = (async () => { for (const event of batch) await deliver(event) })()
    try { await pending }
    finally {
      pending = undefined
      schedule()
    }
  }

  function record(type: string, error?: unknown): void {
    if (disposed || (!error && Math.random() >= sampleRate)) return
    try {
      const failure = error instanceof Error ? error : error ? new Error(String(error)) : undefined
      let event: HQEvent | null = {
        name: `map.${type}`, level: failure ? 'error' : 'info', timestamp: new Date().toISOString(),
        ...(type === 'load' ? { durationMs: Math.round(performance.now() - started) } : {}),
        ...(failure ? { error: { name: failure.name, message: redact(failure.message), stack: failure.stack ? redact(failure.stack) : undefined } } : {}),
      }
      if (config.beforeSend) event = config.beforeSend(event)
      if (!event) return
      if (queue.length >= limit) queue.shift()
      queue.push(event)
      schedule()
    }
    catch { /* A host callback must not break a map. */ }
  }

  const onEvent = (event: { type: string }) => record(event.type)
  const onError = (event: { type: string, error?: unknown }) => record(event.type, event.error ?? new Error(`Map ${event.type}`))
  const onLayerAdd = (event: { layer: Evented }) => {
    if (layers.has(event.layer)) return
    layers.add(event.layer)
    event.layer.on('tileerror error', onError)
  }
  const onLayerRemove = (event: { layer: Evented }) => {
    event.layer.off('tileerror error', onError)
    layers.delete(event.layer)
  }
  map.on(events.join(' '), onEvent)
  map.on('error', onError)
  map.on('layeradd', onLayerAdd)
  map.on('layerremove', onLayerRemove)

  return {
    flush,
    destroy() {
      if (disposed) return
      record('remove')
      disposed = true
      map.off(events.join(' '), onEvent)
      map.off('error', onError)
      map.off('layeradd', onLayerAdd)
      map.off('layerremove', onLayerRemove)
      for (const layer of layers) layer.off('tileerror error', onError)
      layers.clear()
      void flush()
    },
  }
}
