import type { SupabaseClient } from '@supabase/supabase-js'
import type { EmbeddingProvider } from '@/lib/ai/embeddings'
import type { ChunkRow, ClaimedDocument, IndexState, RagStore } from '../store'
import { createSupabaseSourceCache, type CacheEntry, type SourceCache } from '../sourceCache'
import type { ExtractedPages } from '../pdfExtractor'

export type FakeDoc = { id: string; userId: string; totalPages: number; fileUrl: string | null; fileKey?: string | null }

type IndexRow = Required<Omit<IndexState, 'nextAttemptAt'>> & { nextAttemptAt: Date; lockedUntil: number | null }

/** In-memory RagStore mirroring the SQL semantics (unique chunk key, leases). */
export const makeStore = (docs: FakeDoc[], now: () => number = () => Date.now()) => {
  const index = new Map<string, IndexRow>()
  const pages = new Map<string, Map<number, string>>()
  const chunks = new Map<string, ChunkRow>()
  const docStatus = new Map<string, string>()
  const key = (d: string, v: string) => `${d}|${v}`
  const writes = { insertChunkCalls: 0 }

  const store: RagStore = {
    async claim(version, limit, leaseSeconds) {
      for (const d of docs) {
        if (!index.has(key(d.id, version))) {
          index.set(key(d.id, version), { status: 'pending', extractedPages: 0, chunkCount: null, embeddedChunks: 0, consecutiveFailures: 0, nextAttemptAt: new Date(now()), lastError: null, sourceCachePath: null, lockedUntil: null })
        }
      }
      const out: ClaimedDocument[] = []
      for (const d of docs) {
        const r = index.get(key(d.id, version))!
        const open = ['pending', 'extracting', 'embedding'].includes(r.status)
        if (!open || r.nextAttemptAt.getTime() > now() || (r.lockedUntil ?? 0) > now()) continue
        if (out.length >= limit) break
        r.lockedUntil = now() + leaseSeconds * 1000
        out.push({ documentId: d.id, userId: d.userId, totalPages: d.totalPages, status: r.status as ClaimedDocument['status'], extractedPages: r.extractedPages, consecutiveFailures: r.consecutiveFailures, fileUrl: d.fileUrl, fileKey: d.fileKey ?? 'key', sourceCachePath: r.sourceCachePath })
      }
      return out
    },
    async savePages(documentId, _u, rows) {
      const m = pages.get(documentId) ?? new Map()
      rows.forEach((p) => m.set(p.pageNumber, p.content))
      pages.set(documentId, m)
    },
    async loadPages(documentId) {
      return [...(pages.get(documentId) ?? new Map()).entries()].sort((a, b) => a[0] - b[0]).map(([pageNumber, content]) => ({ pageNumber, content }))
    },
    async embeddedChunkIndexes(documentId, version) {
      return new Set([...chunks.values()].filter((c) => c.documentId === documentId && c.embeddingVersion === version).map((c) => c.chunkIndex))
    },
    async insertChunks(rows) {
      writes.insertChunkCalls++
      for (const r of rows) {
        const k = `${r.documentId}|${r.embeddingVersion}|${r.chunkIndex}`
        if (!chunks.has(k)) chunks.set(k, r) // ON CONFLICT DO NOTHING
      }
    },
    async setSourceCachePath(documentId, version, path) {
      index.get(key(documentId, version))!.sourceCachePath = path
    },
    async referencedCachePaths(paths) {
      return new Set([...index.values()].filter((r) => ['pending', 'extracting', 'embedding'].includes(r.status) && r.sourceCachePath && paths.includes(r.sourceCachePath)).map((r) => r.sourceCachePath as string))
    },
    async setState(documentId, version, s) {
      const r = index.get(key(documentId, version))!
      Object.assign(r, Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)))
      r.lockedUntil = null
      docStatus.set(documentId, s.status === 'ready' ? 'ready' : s.status === 'failed' ? 'failed' : 'processing')
    },
  }
  return { store, index, pages, chunks, docStatus, writes, key }
}

export const fakeProvider = (overrides: Partial<EmbeddingProvider> = {}): EmbeddingProvider & { calls: string[][] } => {
  const calls: string[][] = []
  return {
    provider: 'cloudflare',
    model: '@cf/baai/bge-m3',
    dimensions: 1024,
    calls,
    async embedTexts(texts) {
      calls.push(texts)
      return texts.map(() => Array.from({ length: 1024 }, () => 0.01))
    },
    ...overrides,
  }
}

export const para = (n: number, seed = 'Dies ist ein Satz über Prüfungen im ÖSD Mittelbuch.') =>
  Array.from({ length: n }, () => seed).join(' ')

export const makeCache = (now: () => number = () => Date.now()) => {
  const objects = new Map<string, { bytes: Uint8Array; createdAt: number }>()
  const stats = { gets: 0, puts: 0, removes: 0, lists: 0 }
  const behavior = { failPut: false, failGet: false, failRemove: false }
  const cache: SourceCache = {
    async get(path) {
      stats.gets++
      if (behavior.failGet) throw new Error('storage down')
      return objects.get(path)?.bytes ?? null
    },
    async put(path, bytes) {
      stats.puts++
      if (behavior.failPut) throw new Error('storage full')
      objects.set(path, { bytes, createdAt: now() })
    },
    async remove(paths) {
      stats.removes++
      if (behavior.failRemove) throw new Error('storage down')
      paths.forEach((p) => objects.delete(p))
    },
    async list() {
      stats.lists++
      return [...objects.entries()].map(([path, o]): CacheEntry => ({ path, createdAt: o.createdAt }))
    },
  }
  return { cache, objects, stats, behavior }
}

export type PdfFake = {
  download: (url: string, key: string | null, deadlineAt: number) => Promise<Uint8Array>
  extract: (bytes: Uint8Array, from: number, to: number, deadlineAt: number) => Promise<ExtractedPages>
  downloads: string[]
  extractCalls: [number, number][]
}

/** Fake origin + MuPDF. `pagesPerCall` simulates a deadline cutting parsing short. */
export const makePdf = (opts: { text?: string; pdfPageCount?: number; pagesPerCall?: number } = {}): PdfFake => {
  const downloads: string[] = []
  const extractCalls: [number, number][] = []
  return {
    downloads,
    extractCalls,
    async download(url) {
      downloads.push(url)
      return new Uint8Array([0x25, 0x50, 0x44, 0x46])
    },
    async extract(_bytes, from, to) {
      extractCalls.push([from, to])
      const pdfPageCount = opts.pdfPageCount ?? 1000
      const end = Math.min(to, pdfPageCount, from + (opts.pagesPerCall ?? Infinity))
      const text = opts.text ?? para(40)
      return { pdfPageCount, pages: Array.from({ length: Math.max(0, end - from) }, (_, i) => ({ pageNumber: from + i + 1, content: `${text} S${from + i + 1}` })) }
    },
  }
}

export type ListCall = { path: string; limit?: number; offset?: number }

/**
 * Fake Storage bucket behind the REAL createSupabaseSourceCache: `folderCount`
 * folders (doc-00000, doc-00001, ...) holding one old file each. The root listing
 * honours `limit` and `offset` like Storage does, so pagination is really exercised. Every request advances the
 * fake clock by `costMs`, so tests can model slow Storage without waiting.
 */
export const fakeStorage = (
  folderCount: number,
  clock: { t: number },
  { costMs = 0, failFolderAfter = Infinity, failTop = false }: { costMs?: number; failFolderAfter?: number; failTop?: boolean } = {},
) => {
  const calls: ListCall[] = []
  const removed: string[][] = []
  const bucket = {
    async list(path: string, o?: { limit?: number; offset?: number }) {
      calls.push({ path, limit: o?.limit, offset: o?.offset })
      clock.t += costMs
      if (path === '') {
        if (failTop) return { data: null, error: { message: 'storage down' } }
        // real pagination: a page of `limit` names starting at `offset`
        const offset = o?.offset ?? 0
        const end = Math.min(folderCount, offset + (o?.limit ?? folderCount))
        return { data: Array.from({ length: Math.max(0, end - offset) }, (_, i) => ({ name: `doc-${String(offset + i).padStart(5, '0')}` })), error: null }
      }
      if (calls.length - 1 > failFolderAfter) return { data: null, error: { message: 'timeout' } }
      return { data: [{ name: 'source.pdf', created_at: new Date(1_000).toISOString() }], error: null }
    },
    async remove(paths: string[]) {
      removed.push(paths)
      clock.t += costMs
      return { data: [], error: null }
    },
  }
  const db = { storage: { from: () => bucket } } as unknown as SupabaseClient
  return { cache: createSupabaseSourceCache(db), calls, removed }
}
