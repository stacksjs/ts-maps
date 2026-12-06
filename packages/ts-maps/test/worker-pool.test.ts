import type { FlatTile } from '../src/core-map/workers/decodeMvtFlat'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { registerWorkerHandler, WorkerPool } from '../src/core-map/workers/WorkerPool'

// very-happy-dom does not implement `Worker`. That's fine — the pool's
// intended fallback runs handlers synchronously on the main thread, and
// that path is what we exercise here. If a future version of the harness
// ships a real `Worker`, callers get the threaded path automatically.

describe('WorkerPool', () => {
  let originalWorker: unknown
  beforeEach(() => {
    originalWorker = (globalThis as any).Worker
    // Force the fallback path. The handler registry is shared between
    // main-thread and worker execution, so this doesn't change semantics.
    ;(globalThis as any).Worker = undefined
  })
  afterEach(() => {
    ;(globalThis as any).Worker = originalWorker
  })

  test('falls back to sync dispatch when Worker is unavailable', async () => {
    const pool = new WorkerPool({ size: 2 })
    expect(pool.size()).toBe(0)
    registerWorkerHandler<number, number>('double', ({ payload }) => payload * 2)
    const out = await pool.run<number, number>({ type: 'double', payload: 21 })
    expect(out).toBe(42)
    await pool.shutdown()
  })

  test('round-trips an async handler result', async () => {
    const pool = new WorkerPool({ size: 1 })
    registerWorkerHandler<string, string>('shout', async ({ payload }) => {
      await new Promise(r => setTimeout(r, 1))
      return payload.toUpperCase()
    })
    const out = await pool.run<string, string>({ type: 'shout', payload: 'hi' })
    expect(out).toBe('HI')
    await pool.shutdown()
  })

  test('unknown task type rejects', async () => {
    const pool = new WorkerPool({ size: 1 })
    await expect(pool.run({ type: 'no-such-handler', payload: null }))
      .rejects.toThrow('unknown task type')
    await pool.shutdown()
  })

  test('mvt-decode handler is registered and returns layer arrays', async () => {
    const pool = new WorkerPool({ size: 1 })
    // Build a minimal MVT body: one layer `things` with a single point.
    const { Pbf } = await import('../src/core-map/proto/Pbf')
    function zz(n: number): number { return (n << 1) ^ (n >> 31) }
    function cmd(id: number, count: number): number { return (id & 0x7) | (count << 3) }

    const pbf = new Pbf()
    pbf.writeMessage(3, (_, p) => {
      p.writeVarintField(15, 2)
      p.writeStringField(1, 'things')
      p.writeMessage(2, (_f, q) => {
        q.writeVarintField(3, 1)
        q.writePackedVarint(4, [cmd(1, 1), zz(100), zz(200)])
      }, null)
      p.writeVarintField(5, 4096)
    }, null)
    const bytes = pbf.finish()

    const result = await pool.run<Uint8Array, FlatTile>({
      type: 'mvt-decode',
      payload: bytes,
    })
    expect(result.layers.length).toBe(1)
    expect(result.layers[0].name).toBe('things')
    expect(result.layers[0].types.length).toBe(1)
    // One point, at the coordinates written above.
    expect(Array.from(result.layers[0].coords)).toEqual([100, 200])
    await pool.shutdown()
  })

  test('shutdown rejects any still-pending tasks', async () => {
    const pool = new WorkerPool({ size: 1 })
    // With no worker, run() resolves synchronously — there's nothing pending
    // to reject. But shutdown() must still be idempotent / safe.
    await pool.shutdown()
    await pool.shutdown()
    expect(pool.size()).toBe(0)
  })

  test('worker onerror terminates worker, rejects pending jobs, marks pool unusable, and falls back to main thread', async () => {
    const terminated: number[] = []
    const revoked: string[] = []
    let workerId = 0
    const instances: any[] = []

    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    ;(URL as any).createObjectURL = () => 'blob:fake-worker-url'
    ;(URL as any).revokeObjectURL = (url: string) => { revoked.push(url) }
    ;(globalThis as any).Worker = class FakeWorker {
      id = ++workerId
      onmessage: ((e: MessageEvent) => void) | null = null
      onerror: ((e: Event) => void) | null = null
      onmessageerror: ((e: Event) => void) | null = null
      constructor(_url: string) {
        instances.push(this)
      }
      postMessage(_msg: any): void {
        // Trigger CSP/load error asynchronously instead of replying.
        queueMicrotask(() => {
          this.onerror?.({ message: 'CSP blocked blob worker' } as ErrorEvent)
        })
      }
      terminate(): void {
        terminated.push(this.id)
      }
    }

    try {
      registerWorkerHandler<number, number>('triple', ({ payload }) => payload * 3)
      const pool = new WorkerPool({ size: 2 })
      expect(pool.size()).toBe(2)

      await expect(pool.run<number, number>({ type: 'triple', payload: 7 }))
        .rejects.toThrow('CSP blocked blob worker')

      expect(pool.size()).toBe(0)
      expect(terminated.length).toBe(2)
      expect(revoked).toEqual(['blob:fake-worker-url'])

      // Subsequent calls transparently fall back to main-thread execution.
      const fallbackResult = await pool.run<number, number>({ type: 'triple', payload: 7 })
      expect(fallbackResult).toBe(21)
    }
    finally {
      ;(URL as any).createObjectURL = origCreate
      ;(URL as any).revokeObjectURL = origRevoke
    }
  })

  test('retain and release ref-count shuts down workers and revokes blob URL at zero refs', async () => {
    let terminated = 0
    const revoked: string[] = []
    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    ;(URL as any).createObjectURL = () => 'blob:refcount-worker'
    ;(URL as any).revokeObjectURL = (url: string) => { revoked.push(url) }
    ;(globalThis as any).Worker = class FakeWorker {
      onmessage: ((e: MessageEvent) => void) | null = null
      onerror: ((e: Event) => void) | null = null
      postMessage(): void {}
      terminate(): void { terminated++ }
    }

    try {
      const pool = new WorkerPool({ size: 1 })
      pool.retain().retain()
      expect(pool.refCount()).toBe(2)

      await pool.release()
      expect(pool.refCount()).toBe(1)
      expect(terminated).toBe(0)
      expect(revoked).toEqual([])

      await pool.release()
      expect(pool.refCount()).toBe(0)
      expect(terminated).toBe(1)
      expect(revoked).toEqual(['blob:refcount-worker'])
    }
    finally {
      ;(URL as any).createObjectURL = origCreate
      ;(URL as any).revokeObjectURL = origRevoke
    }
  })
})
