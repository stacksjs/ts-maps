import { afterEach, describe, expect, test } from 'bun:test'
import { fetchTile } from '../src/core-map/layer/tile/fetchTile'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

/** Answer each request with the next of `answers`, the last one from then on. */
function serve(...answers: Array<[status: number, headers?: Record<string, string>]>): () => number {
  let asked = 0
  globalThis.fetch = (async () => {
    const [status, headers] = answers[Math.min(asked++, answers.length - 1)]!
    return new Response(status === 200 ? 'tile' : 'no', { status, headers })
  }) as unknown as typeof fetch
  return () => asked
}

describe('fetchTile', () => {
  test('asks again when the host is briefly unable to answer', async () => {
    const asked = serve([500], [503], [200])
    expect(await (await fetchTile('https://t.test/1', {}, undefined, [1, 1])).text()).toBe('tile')
    expect(asked()).toBe(3)
  })

  test('gives up after its waits, with the host\'s own answer', async () => {
    const asked = serve([500])
    expect((await fetchTile('https://t.test/1', {}, undefined, [1, 1])).status).toBe(500)
    expect(asked()).toBe(3)
  })

  test('asks once for an answer that will not change, or a wait that is too long', async () => {
    for (const answer of [[404], [401], [403], [200], [429, { 'Retry-After': '60' }]] as Array<[number, Record<string, string>?]>) {
      const asked = serve(answer)
      await fetchTile('https://t.test/1', {}, undefined, [1, 1])
      expect(asked()).toBe(1)
    }
  })

  test('stops waiting when the tile leaves the screen', async () => {
    const asked = serve([503])
    const abort = new AbortController()
    const pending = fetchTile('https://t.test/1', {}, abort.signal, [10_000])
    setTimeout(() => abort.abort(), 5)
    await expect(pending).rejects.toThrow()
    expect(asked()).toBe(1)
  })
})
