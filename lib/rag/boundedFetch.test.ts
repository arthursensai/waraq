// @vitest-environment node
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createBoundedFetch, DeadlineExceededError } from './boundedFetch'
import { createSupabaseSourceCache } from './sourceCache'
import { createSupabaseRagStore } from './supabaseStore'

const hanging: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
  })

let server: Server
let url = ''
beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/stall-body') { res.writeHead(200); res.write('partial'); return } // never ends
    res.writeHead(200); res.end('ok')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => { server.closeAllConnections(); server.close() })

describe('createBoundedFetch', () => {
  it('aborts a request that never answers after opTimeoutMs', async () => {
    const f = createBoundedFetch({ opTimeoutMs: 100, hardDeadlineAt: Date.now() + 60_000, baseFetch: hanging })
    const t0 = Date.now()
    await expect(f('https://x.supabase.co/rest/v1/a')).rejects.toBeDefined()
    expect(Date.now() - t0).toBeLessThan(1_000)
  })

  it('clamps each request to the time left before the hard deadline', async () => {
    const f = createBoundedFetch({ opTimeoutMs: 30_000, hardDeadlineAt: Date.now() + 300, minRequestMs: 50, baseFetch: hanging })
    const t0 = Date.now()
    await expect(f('https://x.supabase.co/rest/v1/a')).rejects.toBeDefined()
    const took = Date.now() - t0
    expect(took).toBeLessThan(1_000) // not opTimeoutMs (30s)
    expect(took).toBeGreaterThanOrEqual(200)
  })

  it('refuses without any network I/O once the hard deadline has passed', async () => {
    const base = vi.fn(hanging)
    const f = createBoundedFetch({ opTimeoutMs: 30_000, hardDeadlineAt: Date.now() - 10_000, baseFetch: base })
    const t0 = Date.now()
    await expect(f('https://x.supabase.co/rest/v1/a')).rejects.toBeInstanceOf(DeadlineExceededError)
    expect(Date.now() - t0).toBeLessThan(100)
    expect(base).not.toHaveBeenCalled()
  })

  it('refuses a request that has less than minRequestMs left instead of granting a floor', async () => {
    const clock = { t: 1_000_000 }
    const base = vi.fn<typeof fetch>(async () => new Response('ok'))
    const f = createBoundedFetch({ opTimeoutMs: 6_000, hardDeadlineAt: 1_055_000, minRequestMs: 500, baseFetch: base, now: () => clock.t })
    clock.t = 1_054_400 // 600ms left: attempted
    await expect(f('https://x.supabase.co/a')).resolves.toBeInstanceOf(Response)
    clock.t = 1_054_600 // 400ms left: refused
    await expect(f('https://x.supabase.co/a')).rejects.toBeInstanceOf(DeadlineExceededError)
    expect(base).toHaveBeenCalledTimes(1)
  })

  it('a long chain of sequential calls cannot extend the run past the hard deadline', async () => {
    // Every call hangs until it is aborted: the worst case for a degraded
    // database. With the old "floor", each late call bought another second.
    const base = vi.fn(hanging)
    const hardDeadlineAt = Date.now() + 400
    const f = createBoundedFetch({ opTimeoutMs: 30_000, hardDeadlineAt, minRequestMs: 50, baseFetch: base })
    const t0 = Date.now()
    let refused = 0
    for (let i = 0; i < 50; i++) {
      try { await f('https://x.supabase.co/a') } catch (e) { if (e instanceof DeadlineExceededError) refused++ }
    }
    const end = Date.now()
    expect(end - t0).toBeLessThan(400 + 250) // never meaningfully past the deadline
    expect(end).toBeLessThan(hardDeadlineAt + 250)
    expect(refused).toBeGreaterThan(40) // the rest failed fast, with no network I/O
    expect(base.mock.calls.length).toBeLessThan(10)
  })

  it('also aborts a response body that stalls after the headers (real fetch)', async () => {
    const f = createBoundedFetch({ opTimeoutMs: 200, hardDeadlineAt: Date.now() + 60_000 })
    const res = await f(`${url}/stall-body`)
    const t0 = Date.now()
    await expect(res.text()).rejects.toBeDefined()
    expect(Date.now() - t0).toBeLessThan(1_500)
  })

  it('respects a caller-supplied abort signal too', async () => {
    const f = createBoundedFetch({ opTimeoutMs: 30_000, hardDeadlineAt: Date.now() + 60_000, baseFetch: hanging })
    const ac = new AbortController()
    const p = f('https://x.supabase.co/x', { signal: ac.signal })
    ac.abort()
    await expect(p).rejects.toBeDefined()
  })
})

describe('Supabase operations used by the processor are bounded (through supabase-js)', () => {
  const db = () =>
    createClient('https://x.supabase.co', 'service-key', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: createBoundedFetch({ opTimeoutMs: 120, hardDeadlineAt: Date.now() + 60_000, baseFetch: hanging }) },
    })

  const within = async (p: Promise<unknown>, ms = 1_500) => {
    const t0 = Date.now()
    const outcome = await p.then(() => 'resolved', () => 'rejected')
    expect(Date.now() - t0).toBeLessThan(ms)
    return outcome
  }

  it('every RagStore operation rejects instead of hanging when the database stalls', async () => {
    const store = createSupabaseRagStore(db())
    expect(await within(store.claim('v', 2, 60))).toBe('rejected')
    expect(await within(store.savePages('d', 'u', [{ pageNumber: 1, content: 'x' }]))).toBe('rejected')
    expect(await within(store.loadPages('d'))).toBe('rejected')
    expect(await within(store.embeddedChunkIndexes('d', 'v'))).toBe('rejected')
    expect(await within(store.insertChunks([{ documentId: 'd', userId: 'u', embeddingVersion: 'v', embeddingProvider: 'p', embeddingModel: 'm', embeddingDimensions: 1024, chunkIndex: 0, pageStart: 1, pageEnd: 1, content: 'c', contentHash: 'h', tokenEstimate: 1, embedding: [0.1] }]))).toBe('rejected')
    expect(await within(store.setState('d', 'v', { status: 'ready' }))).toBe('rejected')
    expect(await within(store.setSourceCachePath('d', 'v', 'p'))).toBe('rejected')
    expect(await within(store.referencedCachePaths(['p']))).toBe('rejected')
  })

  it('storage cache operations are bounded too: get degrades to a miss, writes reject', async () => {
    const cache = createSupabaseSourceCache(db())
    const t0 = Date.now()
    expect(await cache.get('d/source.pdf')).toBeNull() // falls back to the origin
    expect(Date.now() - t0).toBeLessThan(1_500)
    expect(await within(cache.put('d/source.pdf', new Uint8Array(1)))).toBe('rejected')
    expect(await within(cache.remove(['d/source.pdf']))).toBe('rejected')
    expect(await within(cache.list({ limit: 10, deadlineAt: Date.now() + 60_000, requestBudgetMs: 1_000, maxFolderRequests: 4 }))).toBe('rejected')
  })
})
