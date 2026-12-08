import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({
  processed: vi.fn<(...args: unknown[]) => Promise<{ documentId: string; status: string }[]>>(async () => [{ documentId: 'd', status: 'ready' }]),
  clientOpts: [] as { opTimeoutMs: number; hardDeadlineAt: number }[],
}))

vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => unknown) => { void fn() },
}))
vi.mock('@/lib/rag/boundedFetch', () => ({
  createRagAdminClient: (o: { opTimeoutMs: number; hardDeadlineAt: number }) => { h.clientOpts.push(o); return {} },
}))
vi.mock('@/lib/rag/supabaseStore', () => ({ createSupabaseRagStore: () => ({}) }))
vi.mock('@/lib/rag/sourceCache', () => ({ createSupabaseSourceCache: () => ({}) }))
vi.mock('@/lib/rag/pdfDownload', () => ({ downloadPdf: vi.fn() }))
vi.mock('@/lib/rag/pdfExtractor', () => ({ extractPdfPages: vi.fn() }))
vi.mock('@/lib/rag/processor', () => ({ processRagBatch: h.processed }))

import { POST } from './route'

const req = (auth?: string, qs = '') =>
  new NextRequest(`http://localhost/api/cron/process-rag${qs}`, { method: 'POST', headers: auth ? { authorization: auth } : {} })

const saved = { ...process.env }
beforeEach(() => {
  process.env.CRON_SECRET = 's3cret'
  process.env.EMBEDDING_PROVIDER = 'cloudflare'
  process.env.CLOUDFLARE_ACCOUNT_ID = 'a'
  process.env.CLOUDFLARE_API_TOKEN = 't'
  h.processed.mockClear()
  h.clientOpts.length = 0
})
afterEach(() => { process.env = { ...saved } })

describe('POST /api/cron/process-rag', () => {
  it('rejects missing or wrong secrets without doing any work', async () => {
    expect((await POST(req())).status).toBe(401)
    expect((await POST(req('Bearer nope'))).status).toBe(401)
    expect(h.processed).not.toHaveBeenCalled()
  })

  it('answers 503 and leaves documents untouched when credentials are missing', async () => {
    delete process.env.CLOUDFLARE_API_TOKEN
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await POST(req('Bearer s3cret'))
    expect(res.status).toBe(503)
    expect((await res.json()).error).toMatch(/CLOUDFLARE_API_TOKEN/)
    expect(h.processed).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it('accepts immediately (202) and runs the batch in the background', async () => {
    const res = await POST(req('Bearer s3cret'))
    expect(res.status).toBe(202)
    expect(h.processed).toHaveBeenCalledTimes(1)
  })

  it('measures every deadline from the request start and keeps the sweep budget in step with the Supabase op timeout', async () => {
    const before = Date.now()
    await POST(req('Bearer s3cret'))
    const after = Date.now()
    const [opts] = h.clientOpts
    const [, config] = h.processed.mock.calls[0] as [unknown, { startedAt: number; requestBudgetMs: number }]
    expect(config.startedAt).toBeGreaterThanOrEqual(before)
    expect(config.startedAt).toBeLessThanOrEqual(after)
    expect(opts.hardDeadlineAt).toBe(config.startedAt + 55_000) // 5s margin to maxDuration = 60
    expect(config.requestBudgetMs).toBe(opts.opTimeoutMs) // the sweeper budgets what one request can really take
  })

  it('?wait=1 runs inline and returns per-document results', async () => {
    const res = await POST(req('Bearer s3cret', '?wait=1'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ processed: [{ documentId: 'd', status: 'ready' }] })
  })
})
