import { retryAfterMs, sleep } from '../../services/rate-limit'

/** Statuses a tile host gives while it is briefly unable, not when the tile is wrong. */
const BUSY = new Set([429, 500, 502, 503, 504])

/** The waits before asking again. Two are enough for a hiccup; a host that is down stays down. */
const WAITS_MS = [400, 1600]

/** Past this a tile is no longer worth waiting for: the map has moved, or its host is down. */
const LONGEST_WAIT_MS = 5000

/**
 * `fetch` for a tile, asked again when the host is briefly unable to answer.
 *
 * A tile that fails stays blank until the map moves away and back, so without
 * this a moment's trouble at the host leaves holes in a map nobody touches. A
 * short `Retry-After` is honoured; one that is too long ends the attempts.
 * The waits vary a little, so a view's thirty tiles do not come back at once.
 */
export async function fetchTile(url: string, init: RequestInit, signal?: AbortSignal, waits: readonly number[] = WAITS_MS): Promise<Response> {
  const effectiveSignal = init.signal ?? signal
  const requestInit: RequestInit = effectiveSignal && !init.signal ? { ...init, signal: effectiveSignal } : init
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, requestInit)
    if (response.ok || !BUSY.has(response.status) || attempt >= waits.length)
      return response
    const asked = retryAfterMs(response)
    if (asked !== undefined && asked > LONGEST_WAIT_MS)
      return response
    void response.body?.cancel().catch(() => {})
    await sleep(Math.max(asked ?? 0, waits[attempt]!) * (1 + Math.random() / 4), effectiveSignal)
  }
}
