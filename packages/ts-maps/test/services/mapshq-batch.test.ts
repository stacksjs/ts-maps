import type { GeocodingResult } from '../../src/core-map/services/types'
import { describe, expect, it } from 'bun:test'
import {
  MAPSHQ_BATCH_MAX_ROWS,
  MAPSHQ_KEY_HEADER,
  MapsHQAuthError,
  MapsHQBatchFailedError,
  MapsHQBatchGeocoder,
  MapsHQError,
} from '../../src/core-map/services'

const KEY = 'mapshq_sk_test_123'
const API = 'https://api.mapshq.test'
const STORAGE = 'https://files.mapshq-storage.test'

function geocoded(i: number): GeocodingResult {
  return {
    text: `${i} Main Street, Springfield`,
    center: { lat: 40 + i / 1000, lng: -89 },
    placeType: 'address',
    properties: { house_number: String(i), street: 'Main Street', city: 'Springfield', confidence: 'rooftop', source: 'test' },
  }
}

interface Job {
  id: string
  rows: Array<Record<string, string>>
  body: Record<string, unknown>
  /** Statuses answered by successive polls; the last one repeats. */
  states: string[]
  polls: number
  /** Serve results at `result_url` on storage (true) or at `/results` on the API (false). */
  storage: boolean
  deleted: boolean
}

interface Seen {
  method: string
  url: string
  headers: Record<string, string>
}

/**
 * A fake MapsHQ batch API: accepts jobs, answers status from a scripted
 * sequence, serves the result file as NDJSON in small chunks so the client
 * has to stream it, and records every request.
 */
function fakeMapsHQ(opts: { states?: string[], storage?: boolean, failRow?: (input: Record<string, string>) => string | undefined, refuseSubmit?: number, chunkBytes?: number } = {}) {
  const jobs = new Map<string, Job>()
  const seen: Seen[] = []
  let submitted = 0
  let bytesServed = 0

  function ndjson(job: Job): ReadableStream<Uint8Array> {
    const text = job.rows.map((input, row) => {
      const reason = opts.failRow?.(input)
      if (reason)
        return JSON.stringify({ row, status: 'failed', result: null, reason, input })
      if (input.q === 'nowhere')
        return JSON.stringify({ row, status: 'unmatched', result: null, input })
      const n = Number((input.q ?? input.line).split(' ')[0])
      return JSON.stringify({ row, status: 'matched', result: geocoded(n), input })
    }).join('\n')
    const bytes = new TextEncoder().encode(`${text}\n`)
    const size = opts.chunkBytes ?? 64
    let pos = 0
    return new ReadableStream({
      pull(controller) {
        if (pos >= bytes.length)
          return controller.close()
        const chunk = bytes.slice(pos, pos + size)
        pos += size
        bytesServed += chunk.length
        controller.enqueue(chunk)
      },
    })
  }

  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const method = init.method ?? 'GET'
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>))
    seen.push({ method, url: url.toString(), headers })
    if (init.signal?.aborted)
      throw init.signal.reason ?? new DOMException('aborted', 'AbortError')
    const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req_1' } })

    if (url.origin === STORAGE) {
      const job = jobs.get(url.pathname.slice(1))!
      return new Response(ndjson(job), { headers: { 'Content-Type': 'application/x-ndjson' } })
    }
    if (headers[MAPSHQ_KEY_HEADER] !== KEY)
      return json(401, { type: 'https://mapshq.org/errors/invalid_key', title: 'Invalid key', status: 401, code: 'invalid_key', request_id: 'req_1' })
    if (method === 'POST' && url.pathname === '/v1/batch') {
      submitted++
      if (opts.refuseSubmit === submitted)
        return json(422, { type: 'https://mapshq.org/errors/unprocessable', title: 'Unprocessable', status: 422, code: 'unprocessable', request_id: 'req_2' })
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      const id = `job-${submitted}`
      const rows = body.rows as Array<Record<string, string>>
      jobs.set(id, { id, rows, body, states: opts.states ?? ['completed'], polls: 0, storage: opts.storage ?? true, deleted: false })
      return json(202, { id, status: 'queued', rows: rows.length, processed: 0, result_url: null })
    }
    const m = url.pathname.match(/^\/v1\/batch\/([^/]+)(\/results)?$/)
    const job = m ? jobs.get(decodeURIComponent(m[1])) : undefined
    if (!job || job.deleted)
      return json(404, { type: 'https://mapshq.org/errors/not_found', title: 'Not found', status: 404, code: 'not_found', request_id: 'req_3' })
    if (method === 'DELETE') {
      job.deleted = true
      return new Response(null, { status: 204 })
    }
    if (m![2])
      return new Response(ndjson(job), { headers: { 'Content-Type': 'application/x-ndjson' } })
    const state = job.states[Math.min(job.polls, job.states.length - 1)]
    job.polls++
    const done = state === 'completed'
    return json(200, {
      id: job.id,
      status: state,
      rows: job.rows.length,
      processed: done ? job.rows.length : state === 'running' ? Math.floor(job.rows.length / 2) : 0,
      result_url: done && job.storage ? `${STORAGE}/${job.id}` : null,
    })
  }) as typeof fetch

  return { fetch: fetcher, jobs, seen, bytesServed: () => bytesServed }
}

async function collect<T>(iter: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = []
  for await (const item of iter)
    out.push(item)
  return out
}

describe('MapsHQBatchGeocoder', () => {
  it('submits rows with the key header and the planned body', async () => {
    const api = fakeMapsHQ()
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch })
    const { id } = await batch.submit(
      ['1 Main St', { line: ' 2 Main St ', city: 'Springfield', postalCode: '62701', country: 'US' }],
      { countries: ['US'], language: 'en' },
    )
    expect(id).toBe('job-1')
    const post = api.seen[0]
    expect(post.method).toBe('POST')
    expect(post.url).toBe(`${API}/v1/batch`)
    expect(post.headers[MAPSHQ_KEY_HEADER]).toBe(KEY)
    expect(post.headers['Content-Type']).toBe('application/json')
    expect(api.jobs.get('job-1')!.body).toEqual({
      rows: [{ q: '1 Main St' }, { line: '2 Main St', city: 'Springfield', postalCode: '62701', country: 'US' }],
      countries: ['us'],
      language: 'en',
    })
    // MapsHQ refuses a callback URL: completion reaches the team's registered webhook endpoints.
    expect(api.jobs.get('job-1')!.body).not.toHaveProperty('webhook_url')
  })

  it('submits a fixture job, polls it to completion and iterates results in input order', async () => {
    const api = fakeMapsHQ({ states: ['queued', 'running', 'running', 'completed'] })
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch })
    const rows = Array.from({ length: 25 }, (_, i) => `${i + 1} Main St`)
    const { id } = await batch.submit(rows)

    const progress: string[] = []
    const done = await batch.wait(id, { intervalMs: 1, onProgress: s => progress.push(`${s.state}:${s.processed}/${s.total}`) })
    expect(progress).toEqual(['queued:0/25', 'running:12/25', 'running:12/25', 'completed:25/25'])
    expect(done.state).toBe('completed')
    expect(done.jobs[0].resultUrl).toBe(`${STORAGE}/job-1`)

    const results = await collect(batch.results(id))
    expect(results.map(r => r.index)).toEqual(rows.map((_, i) => i))
    expect(results.every(r => r.status === 'matched')).toBe(true)
    expect(results[4].result!.text).toBe('5 Main Street, Springfield')
    // Normalized like the single-query provider: both house-number spellings.
    expect(results[4].result!.properties!.housenumber).toBe('5')
    expect(results[4].input).toEqual({ q: '5 Main St' })
  })

  it('reports status without waiting', async () => {
    const api = fakeMapsHQ({ states: ['running'] })
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch })
    const { id } = await batch.submit(['1 a', '2 b', '3 c', '4 d'])
    expect(await batch.status(id)).toEqual({
      id,
      state: 'running',
      total: 4,
      processed: 2,
      jobs: [{ id: 'job-1', state: 'running', total: 4, processed: 2, resultUrl: null }],
    })
  })

  it('never sends the key to the storage host behind result_url', async () => {
    const api = fakeMapsHQ()
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch })
    const { id } = await batch.submit(['1 a'])
    await collect(batch.results(id))
    const download = api.seen.find(s => s.url.startsWith(STORAGE))!
    expect(download.headers[MAPSHQ_KEY_HEADER]).toBeUndefined()
    expect(download.headers.Accept).toBe('application/x-ndjson')
  })

  it('downloads from /v1/batch/{id}/results with the key when there is no result_url', async () => {
    const api = fakeMapsHQ({ storage: false })
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch })
    const { id } = await batch.submit(['1 a', '2 b'])
    expect((await collect(batch.results(id))).map(r => r.index)).toEqual([0, 1])
    const download = api.seen.find(s => s.url.endsWith('/results'))!
    expect(download.url).toBe(`${API}/v1/batch/job-1/results`)
    expect(download.headers[MAPSHQ_KEY_HEADER]).toBe(KEY)
  })

  it('gives failed rows an error and keeps iterating', async () => {
    const api = fakeMapsHQ({ failRow: input => (input.q === 'bad' ? 'unparseable address' : undefined) })
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch })
    const { id } = await batch.submit(['1 a', 'bad', 'nowhere', '4 d'])
    const results = await collect(batch.results(id))
    expect(results.map(r => [r.index, r.status, r.error ?? null, r.result ? 'result' : null])).toEqual([
      [0, 'matched', null, 'result'],
      [1, 'failed', 'unparseable address', null],
      [2, 'unmatched', null, null],
      [3, 'matched', null, 'result'],
    ])
  })

  it('chunks inputs over the row limit and reassembles them with correct indexes', async () => {
    const api = fakeMapsHQ()
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch, maxRowsPerJob: 4 })
    const rows = Array.from({ length: 10 }, (_, i) => `${i + 1} Main St`)
    const { id } = await batch.submit(rows)
    expect(id).toBe('job-1,job-2,job-3')
    expect([...api.jobs.values()].map(j => j.rows.length)).toEqual([4, 4, 2])

    const status = await batch.wait(id, { intervalMs: 1 })
    expect(status.total).toBe(10)
    const results = await collect(batch.results(id))
    expect(results.map(r => r.index)).toEqual(rows.map((_, i) => i))
    expect(results.map(r => r.result!.text.split(' ')[0])).toEqual(rows.map((_, i) => String(i + 1)))
  })

  it('cancels jobs already accepted when a later chunk is refused', async () => {
    const api = fakeMapsHQ({ refuseSubmit: 2 })
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch, maxRowsPerJob: 2 })
    const err = await batch.submit(['1 a', '2 b', '3 c']).catch(e => e)
    expect(err).toBeInstanceOf(MapsHQError)
    expect(err.code).toBe('unprocessable')
    expect(api.jobs.get('job-1')!.deleted).toBe(true)
  })

  it('caps maxRowsPerJob at the server limit', () => {
    expect(() => new MapsHQBatchGeocoder({ apiKey: KEY, maxRowsPerJob: MAPSHQ_BATCH_MAX_ROWS + 1 })).toThrow()
    expect(() => new MapsHQBatchGeocoder({ apiKey: KEY, maxRowsPerJob: 0 })).toThrow()
  })

  it('rejects wait with MapsHQBatchFailedError when a job fails', async () => {
    const api = fakeMapsHQ({ states: ['running', 'failed'] })
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch })
    const { id } = await batch.submit(['1 a'])
    const err = await batch.wait(id, { intervalMs: 1 }).catch(e => e)
    expect(err).toBeInstanceOf(MapsHQBatchFailedError)
    expect(err.batch.state).toBe('failed')
  })

  it('refuses to iterate a submission that has not completed', async () => {
    const api = fakeMapsHQ({ states: ['running'] })
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch })
    const { id } = await batch.submit(['1 a'])
    const err = await collect(batch.results(id)).catch(e => e)
    expect(err).toBeInstanceOf(MapsHQError)
    expect(err.code).toBe('batch_not_ready')
  })

  it('stops polling when wait is aborted', async () => {
    const api = fakeMapsHQ({ states: ['running'] })
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch })
    const { id } = await batch.submit(['1 a'])
    const controller = new AbortController()
    const waiting = batch.wait(id, { intervalMs: 20, signal: controller.signal })
    await new Promise(r => setTimeout(r, 5))
    controller.abort()
    const err = await waiting.catch(e => e)
    expect(err.name).toBe('AbortError')
    const requests = api.seen.length
    await new Promise(r => setTimeout(r, 60))
    expect(api.seen.length).toBe(requests)
  })

  it('stops the download when results is aborted mid-stream', async () => {
    const api = fakeMapsHQ({ chunkBytes: 32 })
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch })
    const rows = Array.from({ length: 200 }, (_, i) => `${i + 1} Main St`)
    const { id } = await batch.submit(rows)
    const controller = new AbortController()
    const seen: number[] = []
    const err = await (async () => {
      for await (const row of batch.results(id, { signal: controller.signal })) {
        seen.push(row.index)
        if (row.index === 2)
          controller.abort()
      }
    })().catch(e => e)
    expect(err.name).toBe('AbortError')
    expect(seen).toEqual([0, 1, 2])
    const served = api.bytesServed()
    await new Promise(r => setTimeout(r, 20))
    expect(api.bytesServed()).toBe(served)
    expect(served).toBeLessThan(2000)
  })

  it('stops the download when the caller breaks out early', async () => {
    const api = fakeMapsHQ({ chunkBytes: 32 })
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch })
    const { id } = await batch.submit(Array.from({ length: 200 }, (_, i) => `${i + 1} Main St`))
    for await (const row of batch.results(id)) {
      if (row.index === 1)
        break
    }
    expect(api.bytesServed()).toBeLessThan(2000)
  })

  it('cancels every job of a submission and ignores ones already gone', async () => {
    const api = fakeMapsHQ({ states: ['running'] })
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: api.fetch, maxRowsPerJob: 1 })
    const { id } = await batch.submit(['1 a', '2 b'])
    await batch.cancel(id)
    expect([...api.jobs.values()].map(j => j.deleted)).toEqual([true, true])
    await batch.cancel(id)
    expect(api.seen.filter(s => s.method === 'DELETE').map(s => s.url)).toEqual([
      `${API}/v1/batch/job-1`,
      `${API}/v1/batch/job-2`,
      `${API}/v1/batch/job-1`,
      `${API}/v1/batch/job-2`,
    ])
  })

  it('shares the typed MapsHQ errors', async () => {
    const api = fakeMapsHQ()
    const batch = new MapsHQBatchGeocoder({ apiKey: 'mapshq_sk_wrong', baseUrl: API, fetch: api.fetch })
    const err = await batch.submit(['1 a']).catch(e => e)
    expect(err).toBeInstanceOf(MapsHQAuthError)
    expect(err.code).toBe('invalid_key')
    expect(err.requestId).toBe('req_1')
  })

  it('refuses an empty submission', async () => {
    const batch = new MapsHQBatchGeocoder({ apiKey: KEY, baseUrl: API, fetch: fakeMapsHQ().fetch })
    await expect(batch.submit([])).rejects.toThrow()
  })
})
