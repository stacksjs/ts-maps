// The machinery the conformance suites share: a failure that names its rule,
// a list of cases a runner registers, and a fetch double that records what
// was asked and honours abort signals.

/** A conformance failure. `rule` names the rule broken, e.g. `result.bbox-order`. */
export class ContractError extends Error {
  rule: string

  constructor(rule: string, detail: string) {
    super(`[${rule}] ${detail}`)
    this.name = 'ContractError'
    this.rule = rule
  }
}

/** Throw a `ContractError` for `rule` unless `ok`. */
export function check(ok: unknown, rule: string, detail: string): asserts ok {
  if (!ok)
    throw new ContractError(rule, detail)
}

/** One rule of a contract, runnable on its own. */
export interface ContractCase {
  /** The rule this case checks, e.g. `search.limit`. */
  rule: string
  /** What it checks, as a test name. */
  name: string
  run: () => Promise<void>
}

/**
 * The test functions a suite registers its cases with. Anything shaped like
 * Bun's, Vitest's or Jest's works. `expect` is accepted for symmetry but not
 * needed: a failing case throws a `ContractError` naming its rule, which
 * every runner reports.
 */
export interface ContractRunner {
  describe: (name: string, fn: () => void) => void
  it: (name: string, fn: () => Promise<void> | void) => void
  expect?: unknown
}

/**
 * The runner given; else the test globals of the runner the file is loaded
 * by (Vitest with `globals`, Jest); else, under Bun, `bun:test`.
 */
export function resolveRunner(runner?: Partial<ContractRunner>): ContractRunner {
  const g = globalThis as Record<string, unknown>
  const fallback = typeof g.describe === 'function' && typeof (g.it ?? g.test) === 'function'
    ? { describe: g.describe, it: g.it ?? g.test, expect: g.expect } as Partial<ContractRunner>
    : bunTest()
  const describe = runner?.describe ?? fallback.describe
  const it = runner?.it ?? fallback.it
  if (typeof describe !== 'function' || typeof it !== 'function')
    throw new Error('ts-maps/testing: no test runner; pass { describe, it } from your runner')
  return { describe, it, expect: runner?.expect ?? fallback.expect }
}

/**
 * `bun:test`, required lazily and only under Bun, so this module loads in
 * any runner and bundles for the browser.
 */
function bunTest(): Partial<ContractRunner> {
  const req = (import.meta as { require?: (id: string) => unknown }).require
  if (typeof (globalThis as { Bun?: unknown }).Bun === 'undefined' || typeof req !== 'function')
    return {}
  const bun = req('bun:test') as Partial<ContractRunner> & { test?: ContractRunner['it'] }
  return { describe: bun.describe, it: bun.it ?? bun.test, expect: bun.expect }
}

/** Register cases under one `describe`. */
export function register(title: string, cases: ContractCase[], runner?: Partial<ContractRunner>): void {
  const { describe, it } = resolveRunner(runner)
  describe(title, () => {
    for (const c of cases)
      it(`${c.rule}: ${c.name}`, () => c.run())
  })
}

/** What a case found: each rule broken, by case. */
export interface ContractReport {
  passed: string[]
  failed: Array<{ rule: string, error: unknown }>
}

/** Run cases outside a test runner and report, never throwing. */
export async function runCases(cases: ContractCase[]): Promise<ContractReport> {
  const report: ContractReport = { passed: [], failed: [] }
  for (const c of cases) {
    try {
      await c.run()
      report.passed.push(c.rule)
    }
    catch (error) {
      report.failed.push({ rule: error instanceof ContractError ? error.rule : c.rule, error })
    }
  }
  return report
}

/** A request a `mockFetch` saw. Header names are lower-cased. */
export interface RecordedRequest {
  url: string
  method: string
  headers: Record<string, string>
  body?: string
}

/** A `fetch` double: records requests in `requests`. */
export type MockFetch = typeof fetch & { requests: RecordedRequest[] }

function abortError(signal: AbortSignal): unknown {
  return signal.reason instanceof Error && signal.reason.name === 'AbortError'
    ? signal.reason
    : new DOMException('The operation was aborted.', 'AbortError')
}

/**
 * A `fetch` that answers from `handler` a macrotask later, so a request can
 * be aborted while in flight, and rejects with an `AbortError` when its
 * signal is aborted, as the platform's does.
 */
export function mockFetch(handler: (request: RecordedRequest) => Response | Promise<Response>): MockFetch {
  const requests: RecordedRequest[] = []
  const fn = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const headers: Record<string, string> = {}
    new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined)).forEach((value, key) => {
      headers[key] = value
    })
    const recorded: RecordedRequest = {
      url,
      method: (init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase(),
      headers,
      body: typeof init.body === 'string' ? init.body : undefined,
    }
    requests.push(recorded)
    const signal = init.signal ?? undefined
    if (signal?.aborted)
      throw abortError(signal)
    return new Promise<Response>((resolve, reject) => {
      const onAbort = (): void => reject(abortError(signal!))
      signal?.addEventListener('abort', onAbort, { once: true })
      setTimeout(() => {
        if (signal?.aborted)
          return
        Promise.resolve(handler(recorded)).then((response) => {
          signal?.removeEventListener('abort', onAbort)
          resolve(response)
        }, reject)
      }, 0)
    })
  }
  return Object.assign(fn, { requests, preconnect: () => {} }) as unknown as MockFetch
}

/** Whether an error is an abort, by name, as across realms it must be. */
export function isAbortError(error: unknown): boolean {
  return (error as Error)?.name === 'AbortError'
}

/** Expect `promise` to reject with an `AbortError`. */
export async function expectAbort(promise: Promise<unknown>, rule: string, what: string): Promise<void> {
  try {
    await promise
  }
  catch (error) {
    check(isAbortError(error), rule, `${what} rejected with ${(error as Error)?.name ?? error}, not an AbortError`)
    return
  }
  throw new ContractError(rule, `${what} resolved; an aborted call must reject with an AbortError`)
}

/** Expect `promise` to reject with an error that is not an abort. */
export async function expectFailure(promise: Promise<unknown>, rule: string, what: string): Promise<void> {
  try {
    await promise
  }
  catch (error) {
    check(!isAbortError(error), rule, `${what} rejected with an AbortError; a failing backend must reject with its own error`)
    return
  }
  throw new ContractError(rule, `${what} resolved; a failing backend must reject, not answer`)
}
