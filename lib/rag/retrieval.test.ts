import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { currentEmbeddingVersion, toVectorLiteral } from '@/lib/ai/embeddings'
import { retrieveContext } from './retrieval'
import { fakeProvider } from './__fixtures__/fakes'

const makeSupabase = (opts: { state?: { status: string } | null; matches?: unknown[]; rpcError?: string }) => {
  const rpc = vi.fn(async () => ({ data: opts.matches ?? [], error: opts.rpcError ? { message: opts.rpcError } : null }))
  const eq = vi.fn()
  const chain = { select: () => chain, eq: (...a: unknown[]) => { eq(...a); return chain }, maybeSingle: async () => ({ data: opts.state ?? null, error: null }) }
  return { client: { from: vi.fn(() => chain), rpc } as unknown as SupabaseClient, rpc, eq }
}

const run = (supabase: SupabaseClient, provider = fakeProvider()) =>
  retrieveContext({ supabase, documentId: 'd1', question: 'Was ist das?', getProvider: () => provider, versionOf: currentEmbeddingVersion, toVectorLiteral })

describe('retrieveContext', () => {
  it('embeds the question with the same provider/version used for the RPC filter', async () => {
    const provider = fakeProvider()
    const s = makeSupabase({ state: { status: 'ready' }, matches: [{ content: 'Text', page_start: 12, page_end: 13 }] })
    const out = await run(s.client, provider)
    expect(provider.calls).toEqual([['Was ist das?']])
    const args = s.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(args[0]).toBe('match_rag_chunks')
    expect(args[1].p_embedding_version).toBe(currentEmbeddingVersion(provider))
    expect(String(args[1].query_embedding).startsWith('[')).toBe(true)
    expect(s.eq).toHaveBeenCalledWith('embedding_version', currentEmbeddingVersion(provider))
    expect(out.status).toBe('used')
    expect(out.contextBlock).toBe('[Pages 12-13]\nText')
    expect(out.pages).toEqual([12, 13])
  })

  it('labels single pages', async () => {
    const s = makeSupabase({ state: { status: 'ready' }, matches: [{ content: 'X', page_start: 4, page_end: 4 }] })
    const out = await run(s.client)
    expect(out.contextBlock).toBe('[Page 4]\nX')
    expect(out.pages).toEqual([4])
  })

  it.each(['pending', 'extracting', 'embedding'])('reports indexing without embedding the question (%s)', async (status) => {
    const provider = fakeProvider()
    const s = makeSupabase({ state: { status } })
    const out = await run(s.client, provider)
    expect(out.status).toBe('indexing')
    expect(provider.calls).toHaveLength(0)
    expect(s.rpc).not.toHaveBeenCalled()
  })

  it('treats a missing state row (other user\'s or unindexed document, via RLS) as not searchable', async () => {
    const s = makeSupabase({ state: null })
    const out = await run(s.client)
    expect(out.status).toBe('indexing')
    expect(out.contextBlock).toBe('')
    expect(s.rpc).not.toHaveBeenCalled()
  })

  it('reports failed indexing', async () => {
    expect((await run(makeSupabase({ state: { status: 'failed' } }).client)).status).toBe('failed')
  })

  it('reports no_matches when nothing passes the threshold', async () => {
    expect((await run(makeSupabase({ state: { status: 'ready' }, matches: [] }).client)).status).toBe('no_matches')
  })

  it('surfaces provider and database failures as unavailable, not as empty results', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const bad = fakeProvider({ embedTexts: async () => { throw new Error('provider down') } })
    expect((await run(makeSupabase({ state: { status: 'ready' } }).client, bad)).status).toBe('unavailable')
    expect((await run(makeSupabase({ state: { status: 'ready' }, rpcError: 'db' }).client)).status).toBe('unavailable')
    spy.mockRestore()
  })

  it('treats an unconfigured provider as unavailable (no fallback)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const out = await retrieveContext({
      supabase: makeSupabase({}).client, documentId: 'd1', question: 'q',
      getProvider: () => { throw new Error('EMBEDDING_PROVIDER is not set') },
      versionOf: currentEmbeddingVersion, toVectorLiteral,
    })
    expect(out.status).toBe('unavailable')
    spy.mockRestore()
  })
})
