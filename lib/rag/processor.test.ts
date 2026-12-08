import { describe, expect, it, vi } from 'vitest'
import { EmbeddingDeadlineError, EmbeddingProviderError, currentEmbeddingVersion } from '@/lib/ai/embeddings'
import { NotAPdfError } from './pdfDownload'
import { processRagBatch, retryDelayMs, sweepSourceCache, type Deps } from './processor'
import { sourceCachePathFor } from './sourceCache'
import { fakeProvider, fakeStorage, makeCache, makePdf, makeStore, para, type FakeDoc } from './__fixtures__/fakes'

const SWEEP_CFG = { sweepDeadlineMs: 52_000, requestBudgetMs: 6_000, sweepMaxFolderRequests: 8 }

const DOC: FakeDoc = { id: 'doc-1', userId: 'user-1', totalPages: 5, fileUrl: 'https://abc.ufs.sh/f/key', fileKey: 'key' }

const setup = (doc: FakeDoc = DOC, pdfOpts: Parameters<typeof makePdf>[0] = {}) => {
  const clock = { t: 1_000_000 }
  const store = makeStore([doc], () => clock.t)
  const provider = fakeProvider()
  const pdf = makePdf(pdfOpts)
  const cache = makeCache(() => clock.t)
  const deps = (over: Partial<Deps> = {}): Deps => ({ store: store.store, provider, download: pdf.download, extract: pdf.extract, cache: cache.cache, ...over })
  const cfg = (over = {}) => ({ now: () => clock.t, pagesPerRun: 10, chunksPerRun: 1000, ...over })
  const tick = () => { clock.t += 3_600_000 }
  const row = () => store.index.get(store.key(doc.id, currentEmbeddingVersion(provider)))!
  return { clock, store, provider, pdf, cache, deps, cfg, tick, row }
}

describe('processRagBatch', () => {
  it('runs a document through extraction and embedding to ready with 1024-dim tagged vectors', async () => {
    const t = setup()
    const res = await processRagBatch(t.deps(), t.cfg())
    expect(res[0].status).toBe('ready')
    expect(t.store.docStatus.get('doc-1')).toBe('ready')
    const version = currentEmbeddingVersion(t.provider)
    const rows = [...t.store.chunks.values()]
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) {
      expect(r.embedding).toHaveLength(1024)
      expect(r.embeddingVersion).toBe(version)
      expect([r.embeddingProvider, r.embeddingModel, r.embeddingDimensions]).toEqual(['cloudflare', '@cf/baai/bge-m3', 1024])
      expect(r.pageStart).toBeGreaterThanOrEqual(1)
      expect(r.pageEnd).toBeLessThanOrEqual(5)
      expect(r.userId).toBe('user-1')
    }
    expect(t.row().chunkCount).toBe(rows.length)
  })

  describe('source PDF reuse across separate invocations', () => {
    it('downloads from the origin once, then reuses the durable copy until extraction finishes', async () => {
      const t = setup({ ...DOC, totalPages: 25 })
      const cfg = t.cfg({ pagesPerRun: 10 })
      // Three separate processRagBatch calls == three separate Vercel invocations;
      // nothing is shared between them except the store and the durable cache.
      expect((await processRagBatch(t.deps(), cfg))[0].status).toBe('extracting')
      expect(t.cache.objects.has(sourceCachePathFor('doc-1'))).toBe(true)
      expect(t.row().sourceCachePath).toBe(sourceCachePathFor('doc-1'))
      t.tick()
      expect((await processRagBatch(t.deps(), cfg))[0].status).toBe('extracting')
      t.tick()
      expect((await processRagBatch(t.deps(), cfg))[0].status).toBe('ready')
      expect(t.pdf.downloads).toHaveLength(1)
      expect(t.pdf.extractCalls).toEqual([[0, 10], [10, 20], [20, 25]])
      expect(t.cache.stats.gets).toBe(2) // 2nd and 3rd invocation
      // cleanup: cached copy removed once all pages are stored
      expect(t.cache.objects.size).toBe(0)
      expect(t.row().sourceCachePath).toBeNull()
    })

    it('without a cache every extraction run re-downloads (the behaviour being fixed)', async () => {
      const t = setup({ ...DOC, totalPages: 25 })
      const cfg = t.cfg({ pagesPerRun: 10 })
      for (let i = 0; i < 3; i++) { await processRagBatch(t.deps({ cache: undefined }), cfg); t.tick() }
      expect(t.pdf.downloads).toHaveLength(3)
    })

    it('falls back to the origin when the cached object has vanished', async () => {
      const t = setup({ ...DOC, totalPages: 25 })
      const cfg = t.cfg({ pagesPerRun: 10 })
      await processRagBatch(t.deps(), cfg)
      t.cache.objects.clear() // e.g. manual cleanup / bucket emptied
      t.tick()
      const [r] = await processRagBatch(t.deps(), cfg)
      expect(r.status).toBe('extracting')
      expect(t.pdf.downloads).toHaveLength(2)
      expect(t.row().consecutiveFailures).toBe(0)
    })

    it('falls back to the origin when the cache is unreadable', async () => {
      const t = setup({ ...DOC, totalPages: 25 })
      const cfg = t.cfg({ pagesPerRun: 10 })
      await processRagBatch(t.deps(), cfg)
      t.cache.behavior.failGet = true
      t.tick()
      expect((await processRagBatch(t.deps(), cfg))[0].status).toBe('extracting')
      expect(t.pdf.downloads).toHaveLength(2)
    })

    it('a failing cache write degrades to re-downloading but never fails the document', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const t = setup({ ...DOC, totalPages: 25 })
      t.cache.behavior.failPut = true
      const cfg = t.cfg({ pagesPerRun: 10 })
      for (let i = 0; i < 3; i++) { await processRagBatch(t.deps(), cfg); t.tick() }
      expect(t.row().status).toBe('ready')
      expect(t.pdf.downloads).toHaveLength(3)
      spy.mockRestore()
    })

    it('removes the cached copy when the document fails while it is still held', async () => {
      const t = setup({ ...DOC, totalPages: 25 })
      const cfg = t.cfg({ pagesPerRun: 10, maxDocumentFailures: 1 })
      await processRagBatch(t.deps(), cfg)
      expect(t.cache.objects.size).toBe(1)
      t.tick()
      const extract = async () => { throw new Error('corrupt xref table') }
      const [r] = await processRagBatch(t.deps({ extract }), cfg)
      expect(r.status).toBe('failed')
      expect(t.cache.objects.size).toBe(0)
      expect(t.row().sourceCachePath).toBeNull()
    })

    it('keeps the pointer when removal fails, and the sweeper cleans up later', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const t = setup({ ...DOC, totalPages: 25 })
      const cfg = t.cfg({ pagesPerRun: 10 })
      await processRagBatch(t.deps(), cfg); t.tick()
      await processRagBatch(t.deps(), cfg); t.tick()
      t.cache.behavior.failRemove = true
      await processRagBatch(t.deps(), cfg)
      expect(t.row().status).toBe('ready')
      expect(t.cache.objects.size).toBe(1) // leaked, not lost track of
      t.cache.behavior.failRemove = false
      t.tick()
      await sweepSourceCache({ store: t.store.store, cache: t.cache.cache }, { now: () => t.clock.t, ...SWEEP_CFG }, t.clock.t)
      expect(t.cache.objects.size).toBe(0)
      spy.mockRestore()
    })
  })

  describe('cache sweeper', () => {
    it('removes old unreferenced objects, keeps referenced and recent ones', async () => {
      const t = setup()
      const now = t.clock.t
      t.cache.objects.set('ghost-doc/source.pdf', { bytes: new Uint8Array(1), createdAt: now - 3_600_000 }) // deleted doc
      t.cache.objects.set('fresh/source.pdf', { bytes: new Uint8Array(1), createdAt: now - 60_000 }) // maybe mid-upload
      t.cache.objects.set('doc-1/source.pdf', { bytes: new Uint8Array(1), createdAt: now - 3_600_000 })
      await t.store.store.claim(currentEmbeddingVersion(t.provider), 5, 1)
      await t.store.store.setSourceCachePath('doc-1', currentEmbeddingVersion(t.provider), 'doc-1/source.pdf')
      await sweepSourceCache({ store: t.store.store, cache: t.cache.cache }, { now: () => now, ...SWEEP_CFG }, now)
      expect([...t.cache.objects.keys()].sort()).toEqual(['doc-1/source.pdf', 'fresh/source.pdf'])
    })
  })

  describe('cache sweeper execution budget', () => {
    const oldEntry = (clock: { t: number }) => ({ bytes: new Uint8Array(1), createdAt: clock.t - 3_600_000 })

    it('with 500 cache folders it makes a strictly bounded number of Storage requests', async () => {
      const clock = { t: 10_000_000 }
      const store = makeStore([], () => clock.t)
      const refs = vi.spyOn(store.store, 'referencedCachePaths')
      const storage = fakeStorage(500, clock, { costMs: 100 })
      await sweepSourceCache({ store: store.store, cache: storage.cache }, { now: () => clock.t, ...SWEEP_CFG }, clock.t)
      const folderLists = storage.calls.filter((c) => c.path !== '').length
      expect(storage.calls.filter((c) => c.path === '')).toHaveLength(1)
      expect(folderLists).toBeLessThanOrEqual(SWEEP_CFG.sweepMaxFolderRequests)
      // lookup + delete are single requests, covering only what was listed
      expect(refs).toHaveBeenCalledTimes(1)
      expect(storage.removed).toHaveLength(1)
      expect(storage.removed[0].length).toBeLessThanOrEqual(SWEEP_CFG.sweepMaxFolderRequests)
      expect(storage.calls.length + storage.removed.length).toBeLessThanOrEqual(1 + SWEEP_CFG.sweepMaxFolderRequests + 1)
    })

    it('with 500 orphan folders, repeated ticks eventually delete those beyond the first root page, within the caps', async () => {
      const clock = { t: 0 }
      const store = makeStore([], () => clock.t)
      const storage = fakeStorage(500, clock)
      for (let minute = 100; minute < 1_600; minute++) {
        clock.t = minute * 60_000
        await sweepSourceCache({ store: store.store, cache: storage.cache }, { now: () => clock.t, ...SWEEP_CFG }, clock.t)
      }
      const deleted = new Set(storage.removed.flat())
      expect(deleted.size).toBe(500)
      expect(deleted.has('doc-00100/source.pdf')).toBe(true)
      expect(deleted.has('doc-00499/source.pdf')).toBe(true)
      for (const r of storage.removed) expect(r.length).toBeLessThanOrEqual(SWEEP_CFG.sweepMaxFolderRequests)
    })

    it('slow Storage: stops listing and never starts a request that could cross the sweep deadline', async () => {
      const clock = { t: 10_000_000 }
      const store = makeStore([], () => clock.t)
      const storage = fakeStorage(500, clock, { costMs: 5_000 }) // every request takes 5s
      const startedAt = clock.t
      await sweepSourceCache(
        { store: store.store, cache: storage.cache },
        { now: () => clock.t, ...SWEEP_CFG, sweepMaxFolderRequests: 50 },
        startedAt,
      )
      // Whatever it did, all work (including the last request) ended before the sweep deadline
      expect(clock.t).toBeLessThanOrEqual(startedAt + SWEEP_CFG.sweepDeadlineMs)
      // and the number of folder requests stayed far below the 50 allowed by the cap
      expect(storage.calls.filter((c) => c.path !== '').length).toBeLessThan(10)
    })

    it('nearly exhausted execution budget: the sweep does nothing and does not throw', async () => {
      const clock = { t: 10_000_000 }
      const store = makeStore([], () => clock.t)
      const refs = vi.spyOn(store.store, 'referencedCachePaths')
      const storage = fakeStorage(500, clock)
      const startedAt = clock.t - 47_000 // 5s left until the sweep deadline; one request may take 6s
      await expect(
        sweepSourceCache({ store: store.store, cache: storage.cache }, { now: () => clock.t, ...SWEEP_CFG }, startedAt),
      ).resolves.toBeUndefined()
      expect(storage.calls).toHaveLength(0)
      expect(storage.removed).toHaveLength(0)
      expect(refs).not.toHaveBeenCalled()
    })

    it('uses the invocation start passed in by the caller, not the moment the batch was entered', async () => {
      const t = setup()
      // idle run (nothing claimable), but the invocation began 48s ago
      const startedAt = t.clock.t - 48_000
      await processRagBatch(t.deps(), t.cfg({ startedAt }))
      expect(t.cache.stats.lists).toBe(0)
      await processRagBatch(t.deps(), t.cfg()) // fresh invocation: sweep runs
      expect(t.cache.stats.lists).toBe(1)
    })

    it('stops between stages when the budget is gone: no lookup, no delete', async () => {
      const t = setup()
      const refs = vi.spyOn(t.store.store, 'referencedCachePaths')
      t.cache.objects.set('ghost/source.pdf', oldEntry(t.clock))
      const slowList = async () => {
        t.clock.t += 41_000 // listing "took" 41s: 11s left, lookup+delete need 12s
        return [{ path: 'ghost/source.pdf', createdAt: t.clock.t - 3_600_000 }]
      }
      await sweepSourceCache(
        { store: t.store.store, cache: { ...t.cache.cache, list: slowList } },
        { now: () => t.clock.t, ...SWEEP_CFG },
        t.clock.t,
      )
      expect(refs).not.toHaveBeenCalled()
      expect(t.cache.stats.removes).toBe(0)
      expect(t.cache.objects.size).toBe(1)
    })

    it('a request that never returns cannot hold the run open past the sweep deadline', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const store = makeStore([])
      const hang = new Promise<never>(() => {})
      const cache = { ...makeCache().cache, list: () => hang }
      const t0 = Date.now()
      await sweepSourceCache(
        { store: store.store, cache },
        { now: Date.now, sweepDeadlineMs: 150, requestBudgetMs: 5, sweepMaxFolderRequests: 8 },
        t0,
      )
      expect(Date.now() - t0).toBeLessThan(1_000)
      expect(spy).toHaveBeenCalledWith(expect.stringMatching(/deadline/))
      spy.mockRestore()
    })

    it('a sweep failure never changes document results', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const t = setup()
      const cache = { ...t.cache.cache, list: async () => { throw new Error('storage down') } }
      const res = await processRagBatch(t.deps({ cache }), t.cfg())
      expect(res.map((r) => r.status)).toEqual(['ready'])
      expect(t.row().status).toBe('ready')
      spy.mockRestore()
    })

    it('document progress is persisted first; a run that used up its budget skips the sweep', async () => {
      const t = setup({ ...DOC, totalPages: 12 })
      const slowDownload: Deps['download'] = async (url, key, deadlineAt) => {
        t.clock.t += 40_000 // origin was slow: 40s of the 60s are gone
        return t.pdf.download(url, key, deadlineAt)
      }
      const [r] = await processRagBatch(t.deps({ download: slowDownload }), t.cfg({ pagesPerRun: 4 }))
      expect(r.status).toBe('extracting')
      expect(t.row().extractedPages).toBe(4) // progress saved
      expect(t.cache.stats.lists).toBe(0) // housekeeping skipped: <3 requests of budget left
    })
  })

  describe('extraction cursor', () => {
    it('advances only over pages actually returned when the deadline cuts parsing short', async () => {
      const t = setup({ ...DOC, totalPages: 12 }, { pagesPerCall: 4 })
      const cfg = t.cfg({ pagesPerRun: 10 })
      const seen: number[] = []
      for (let i = 0; i < 4; i++) {
        await processRagBatch(t.deps(), cfg)
        seen.push(t.row().extractedPages)
        t.tick()
      }
      expect(seen.slice(0, 3)).toEqual([4, 8, 12])
      expect(t.pdf.extractCalls.slice(0, 3)).toEqual([[0, 10], [4, 12], [8, 12]])
      expect([...t.store.pages.get('doc-1')!.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1))
    })

    it('rejects a PDF with fewer pages than the document expects, saving nothing', async () => {
      const t = setup({ ...DOC, totalPages: 10 }, { pdfPageCount: 3 })
      const [r] = await processRagBatch(t.deps(), t.cfg())
      expect(r.status).toBe('retry_scheduled')
      expect(r.detail).toMatch(/Page count mismatch/)
      expect(t.store.pages.get('doc-1')).toBeUndefined()
      expect(t.row().extractedPages).toBe(0)
    })

    it('rejects non-contiguous pages from the extractor', async () => {
      const t = setup()
      const extract = async () => ({ pdfPageCount: 5, pages: [{ pageNumber: 1, content: 'a' }, { pageNumber: 3, content: 'c' }] })
      const [r] = await processRagBatch(t.deps({ extract }), t.cfg())
      expect(r.detail).toMatch(/page 3 where page 2 was expected/)
      expect(t.store.pages.get('doc-1')).toBeUndefined()
    })

    it('re-extracting after a crash between savePages and setState neither duplicates nor skips pages', async () => {
      const t = setup({ ...DOC, totalPages: 25 })
      const cfg = t.cfg({ pagesPerRun: 10 })
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const realSet = t.store.store.setState
      t.store.store.setState = vi.fn(async () => { throw new Error('connection lost') })
      await processRagBatch(t.deps(), cfg)
      t.store.store.setState = realSet
      for (let i = 0; i < 6; i++) { t.tick(); await processRagBatch(t.deps(), cfg) }
      expect([...t.store.pages.get('doc-1')!.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1))
      expect(t.pdf.extractCalls[0]).toEqual([0, 10])
      expect(t.pdf.extractCalls[1]).toEqual([0, 10])
      spy.mockRestore()
    })
  })

  it('resumes an interrupted embedding run without duplicates or re-embedding', async () => {
    const t = setup(DOC, { text: para(60) })
    const cfg = t.cfg({ chunksPerRun: 2 })
    expect((await processRagBatch(t.deps(), cfg))[0].status).toBe('embedding')
    expect(t.store.chunks.size).toBe(2)
    for (let g = 0; g++ < 50;) {
      t.tick()
      if ((await processRagBatch(t.deps(), cfg))[0].status === 'ready') break
    }
    const idx = [...t.store.chunks.values()].map((c) => c.chunkIndex).sort((a, b) => a - b)
    expect(new Set(idx).size).toBe(idx.length)
    expect(idx).toEqual(idx.map((_, i) => i))
    expect(t.provider.calls.flat()).toHaveLength(t.store.chunks.size)
    expect(t.pdf.extractCalls).toHaveLength(1)
  })

  it('does not insert duplicates if a run is replayed after a lost state update', async () => {
    const t = setup()
    await processRagBatch(t.deps(), t.cfg())
    const n = t.store.chunks.size
    Object.assign(t.row(), { status: 'embedding', embeddedChunks: 0 })
    t.tick()
    await processRagBatch(t.deps(), t.cfg())
    expect(t.store.chunks.size).toBe(n)
  })

  it('does not process a document that another run has leased', async () => {
    const t = setup()
    expect(await t.store.store.claim(currentEmbeddingVersion(t.provider), 5, 120)).toHaveLength(1)
    expect(await processRagBatch(t.deps(), t.cfg())).toEqual([])
  })

  it.each(['rate_limit', 'transient', 'auth', 'config'] as const)(
    'provider %s errors schedule a retry and never fail the document', async (kind) => {
      const t = setup()
      const provider = fakeProvider({ embedTexts: async () => { throw new EmbeddingProviderError(kind, 'down') } })
      for (let i = 0; i < 6; i++) {
        const res = await processRagBatch(t.deps({ provider }), t.cfg({ maxDocumentFailures: 2 }))
        if (i === 0) expect(res[0].status).toBe('retry_scheduled')
        t.tick()
      }
      expect(t.row().status).not.toBe('failed')
      expect(t.row().lastError).toBe('down')
      expect(t.store.docStatus.get('doc-1')).toBe('processing')
      expect(t.store.pages.get('doc-1')!.size).toBe(5)
    })

  it('backs off: not due again before next_attempt_at', async () => {
    const t = setup()
    const provider = fakeProvider({ embedTexts: async () => { throw new EmbeddingProviderError('rate_limit', 'x') } })
    await processRagBatch(t.deps({ provider }), t.cfg())
    t.clock.t += 10_000
    expect(await processRagBatch(t.deps({ provider }), t.cfg())).toEqual([])
    expect(retryDelayMs(1)).toBe(60_000)
    expect(retryDelayMs(50)).toBe(30 * 60_000)
  })

  it('fails permanently only after repeated non-provider errors (e.g. origin 5xx)', async () => {
    const t = setup()
    const download = async () => { throw new Error('Source download failed (HTTP 503).') }
    const statuses: string[] = []
    for (let i = 0; i < 3; i++) {
      statuses.push((await processRagBatch(t.deps({ download }), t.cfg({ maxDocumentFailures: 3 })))[0].status)
      t.tick()
    }
    expect(statuses).toEqual(['retry_scheduled', 'retry_scheduled', 'failed'])
    expect(t.store.docStatus.get('doc-1')).toBe('failed')
  })

  it('fails immediately when the file is not a PDF', async () => {
    const t = setup()
    const download = async () => { throw new NotAPdfError('Downloaded file is not a PDF.') }
    const [r] = await processRagBatch(t.deps({ download }), t.cfg())
    expect(r).toMatchObject({ status: 'failed', detail: 'Downloaded file is not a PDF.' })
  })

  it('fails a PDF without extractable text permanently, with a clear reason', async () => {
    const t = setup(DOC, { text: '  \n ' })
    const extract = async (_b: Uint8Array, from: number, to: number) => ({ pdfPageCount: 5, pages: Array.from({ length: to - from }, (_, i) => ({ pageNumber: from + i + 1, content: '  \n ' })) })
    const [r] = await processRagBatch(t.deps({ extract }), t.cfg())
    expect(r.status).toBe('failed')
    expect(r.detail).toMatch(/No extractable text/)
  })

  it('rejects wrong-dimension vectors before any database insertion', async () => {
    const t = setup()
    const provider = fakeProvider({ embedTexts: async (x) => x.map(() => [0.1, 0.2]) })
    const [r] = await processRagBatch(t.deps({ provider }), t.cfg())
    expect(r.status).toBe('retry_scheduled')
    expect(t.store.chunks.size).toBe(0)
    expect(t.store.writes.insertChunkCalls).toBe(0)
  })

  it('keeps provider and database errors distinguishable', async () => {
    const t = setup()
    t.store.store.insertChunks = vi.fn(async () => { throw new Error('store chunks: duplicate key') })
    const [r] = await processRagBatch(t.deps(), t.cfg())
    expect(r.detail).toMatch(/store chunks/)
    expect(r.detail).not.toMatch(/Cloudflare|provider/i)
  })

  it('never mixes versions: a different model gets its own state and chunks', async () => {
    const t = setup()
    await processRagBatch(t.deps(), t.cfg())
    const b = fakeProvider({ model: '@cf/other/model' })
    expect(currentEmbeddingVersion(b)).not.toBe(currentEmbeddingVersion(t.provider))
    const claimed = await t.store.store.claim(currentEmbeddingVersion(b), 5, 60)
    expect(claimed[0].extractedPages).toBe(0)
    expect(await t.store.store.embeddedChunkIndexes('doc-1', currentEmbeddingVersion(b))).toEqual(new Set())
  })

  it('stops cleanly at the time budget, keeps progress, and does not count a failure', async () => {
    const t = setup(DOC, { text: para(600) })
    const provider = fakeProvider({
      embedTexts: async (x, o) => {
        if (o?.deadlineAt !== undefined && t.clock.t + 15_000 > o.deadlineAt + 5_000) throw new EmbeddingDeadlineError()
        t.clock.t += 15_000
        return x.map(() => Array.from({ length: 1024 }, () => 0.01))
      },
    })
    const start = t.clock.t
    const [r] = await processRagBatch(t.deps({ provider }), t.cfg({ timeBudgetMs: 40_000 }))
    expect(r.status).toBe('embedding')
    expect(t.row().consecutiveFailures).toBe(0)
    expect(t.row().embeddedChunks).toBe(t.store.chunks.size)
    expect(t.store.chunks.size).toBeGreaterThan(0)
    expect(t.clock.t - start).toBeLessThanOrEqual(40_000 + 15_000)
  })

  it('does not start a second document once the budget is spent', async () => {
    const t = setup()
    const docs = [DOC, { ...DOC, id: 'doc-2' }]
    const store = makeStore(docs, () => t.clock.t)
    const provider = fakeProvider({ embedTexts: async (x) => { t.clock.t += 50_000; return x.map(() => Array.from({ length: 1024 }, () => 0.01)) } })
    const res = await processRagBatch({ ...t.deps({ provider }), store: store.store }, t.cfg())
    expect(res).toHaveLength(1)
  })

  it('embedded_chunks reflects the table even when inserts ignore existing rows', async () => {
    const t = setup()
    const realList = t.store.store.embeddedChunkIndexes
    let first = true
    t.store.store.embeddedChunkIndexes = async (d, v) => { if (first) { first = false; return new Set<number>() } return realList(d, v) }
    const realInsert = t.store.store.insertChunks
    let seeded = false
    t.store.store.insertChunks = async (rows) => { if (!seeded) { seeded = true; await realInsert([rows[0]]) } return realInsert(rows) }
    const [r] = await processRagBatch(t.deps(), t.cfg())
    expect(r.status).toBe('ready')
    expect(t.row().embeddedChunks).toBe(t.store.chunks.size)
    expect(t.row().embeddedChunks).toBe(t.row().chunkCount)
  })
})

