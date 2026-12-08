// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { MAX_ROOT_PAGES, MAX_SWEPT_FOLDERS, ROOT_PAGE_SIZE, sweepSchedule, type CacheListOptions } from './sourceCache'
import { fakeStorage } from './__fixtures__/fakes'

const opts = (clock: { t: number }, over: Partial<CacheListOptions> = {}): CacheListOptions => ({
  limit: 50,
  deadlineAt: clock.t + 40_000,
  requestBudgetMs: 6_000,
  maxFolderRequests: 8,
  now: () => clock.t,
  ...over,
})

describe('SourceCache.list is bounded', () => {
  it('with 500 folders it issues the top-level request plus at most maxFolderRequests folder requests', async () => {
    const clock = { t: 1_000_000 }
    const { cache, calls } = fakeStorage(500, clock)
    const entries = await cache.list(opts(clock, { maxFolderRequests: 8 }))
    expect(calls.filter((c) => c.path === '')).toHaveLength(1)
    expect(calls.filter((c) => c.path !== '')).toHaveLength(8)
    expect(entries).toHaveLength(8)
  })

  it('never exceeds `limit` entries', async () => {
    const clock = { t: 1_000_000 }
    const { cache, calls } = fakeStorage(500, clock)
    const entries = await cache.list(opts(clock, { limit: 3, maxFolderRequests: 8 }))
    expect(entries).toHaveLength(3)
    expect(calls.filter((c) => c.path !== '')).toHaveLength(3) // stops listing as soon as the limit is met
  })

  it('maxFolderRequests of 0 makes no request at all', async () => {
    const clock = { t: 1_000_000 }
    const { cache, calls } = fakeStorage(10, clock)
    expect(await cache.list(opts(clock, { maxFolderRequests: 0 }))).toEqual([])
    expect(calls).toHaveLength(0)
  })

  it('makes no request when the remaining budget cannot fit one', async () => {
    const clock = { t: 1_000_000 }
    const { cache, calls } = fakeStorage(500, clock)
    // 5.9s left, one request may take 6s
    expect(await cache.list(opts(clock, { deadlineAt: clock.t + 5_900 }))).toEqual([])
    expect(calls).toHaveLength(0)
  })

  it('stops listing folders as soon as the remaining budget is insufficient for another request', async () => {
    const clock = { t: 1_000_000 }
    const costMs = 4_000 // each request (fake) takes 4s
    const { cache, calls } = fakeStorage(500, clock, { costMs })
    const start = clock.t
    // 20s budget, 6s needed to start a request: starts at +0, +4, +8, +12 (8s left >= 6s)
    // and at +16 only 4s remain -> stop. Top-level + 3 folders = 4 requests.
    const entries = await cache.list(opts(clock, { deadlineAt: start + 20_000, maxFolderRequests: 50 }))
    expect(calls).toHaveLength(4)
    expect(entries).toHaveLength(3) // partial result is returned, not discarded
    // no request was ever started with less than requestBudgetMs remaining
    expect(clock.t - costMs).toBeLessThanOrEqual(start + 20_000 - 6_000 + 0)
  })

  it('a failing folder request ends the scan (no more requests against a degraded Storage)', async () => {
    const clock = { t: 1_000_000 }
    const { cache, calls } = fakeStorage(500, clock, { failFolderAfter: 2 })
    const entries = await cache.list(opts(clock, { maxFolderRequests: 8 }))
    expect(calls.length).toBeLessThanOrEqual(4) // top + 2 ok + 1 failing
    expect(entries).toHaveLength(2)
  })

  it('a failing top-level listing throws (the sweeper treats it as best-effort)', async () => {
    const clock = { t: 1_000_000 }
    const { cache } = fakeStorage(5, clock, { failTop: true })
    await expect(cache.list(opts(clock))).rejects.toThrow(/source cache list/)
  })

  it('a small cache is swept completely on every even minute (no waiting for a rotation)', async () => {
    const clock = { t: 0 }
    const { cache, calls } = fakeStorage(5, clock)
    clock.t = 10 * 60_000 // even minute
    const entries = await cache.list(opts(clock, { deadlineAt: clock.t + 40_000, maxFolderRequests: 8 }))
    expect(entries).toHaveLength(5)
    expect(calls[0]).toMatchObject({ path: '', offset: 0, limit: ROOT_PAGE_SIZE })
    // odd minutes read a deeper page: empty here, so exactly one (root) request and nothing else
    clock.t = 11 * 60_000
    const before = calls.length
    expect(await cache.list(opts(clock, { deadlineAt: clock.t + 40_000 }))).toEqual([])
    expect(calls.length - before).toBe(1)
  })
})

describe('SourceCache.list pagination: folders beyond the first root page are eventually visited', () => {
  const MINUTES = 3_000

  /** Runs one invocation per minute and returns visited paths + per-invocation request counts. */
  const sweepOverTime = async (folderCount: number, maxFolderRequests = 8) => {
    const clock = { t: 0 }
    const { cache, calls } = fakeStorage(folderCount, clock)
    const visited = new Set<string>()
    const rootOffsets = new Set<number>()
    let maxRoot = 0
    let maxFolder = 0
    for (let minute = 0; minute < MINUTES; minute++) {
      clock.t = minute * 60_000
      const from = calls.length
      const entries = await cache.list(opts(clock, { deadlineAt: clock.t + 40_000, maxFolderRequests }))
      const mine = calls.slice(from)
      const roots = mine.filter((c) => c.path === '')
      maxRoot = Math.max(maxRoot, roots.length)
      maxFolder = Math.max(maxFolder, mine.length - roots.length)
      roots.forEach((c) => rootOffsets.add(c.offset ?? 0))
      entries.forEach((e) => visited.add(e.path))
    }
    return { visited, rootOffsets, maxRoot, maxFolder }
  }

  it('with 500 folders, folders past index 99 are visited across invocations, within the per-invocation caps', async () => {
    const { visited, rootOffsets, maxRoot, maxFolder } = await sweepOverTime(500)
    // the real pagination was used: the root listing was asked for offsets 100..400
    expect([...rootOffsets].filter((o) => o > 0).sort((a, b) => a - b).slice(0, 4)).toEqual([100, 200, 300, 400])
    // every folder, in particular those beyond the first 100
    expect(visited.size).toBe(500)
    for (const i of [100, 250, 499]) expect(visited.has(`doc-${String(i).padStart(5, '0')}/source.pdf`)).toBe(true)
    // caps never relaxed: exactly one root request, at most 8 folder requests
    expect(maxRoot).toBe(1)
    expect(maxFolder).toBeLessThanOrEqual(8)
  })

  it('a first-page-only scan would miss them (guards the test itself)', async () => {
    const clock = { t: 0 }
    const { cache } = fakeStorage(500, clock)
    const seen = new Set<string>()
    for (let minute = 0; minute < MINUTES; minute += 2) { // even minutes only = page 0 only
      clock.t = minute * 60_000
      ;(await cache.list(opts(clock, { deadlineAt: clock.t + 40_000 }))).forEach((e) => seen.add(e.path))
    }
    expect(seen.size).toBe(100)
  })

  it('the supported maximum is explicit: nothing beyond MAX_SWEPT_FOLDERS is requested or claimed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { visited, rootOffsets } = await sweepOverTime(MAX_SWEPT_FOLDERS + 500)
    expect(Math.max(...rootOffsets)).toBe(MAX_SWEPT_FOLDERS - ROOT_PAGE_SIZE)
    const indexes = [...visited].map((p) => Number(p.slice(4, 9)))
    expect(Math.max(...indexes)).toBeLessThan(MAX_SWEPT_FOLDERS)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`more than ${MAX_SWEPT_FOLDERS} folders`))
    warn.mockRestore()
  })

  it('pagination does not weaken the budget: no root request without time for it, and none after the deadline', async () => {
    const clock = { t: 11 * 60_000 } // a deep-page minute
    const { cache, calls } = fakeStorage(500, clock, { costMs: 5_000 })
    expect(await cache.list(opts(clock, { deadlineAt: clock.t + 5_900 }))).toEqual([])
    expect(calls).toHaveLength(0)
    const start = clock.t
    await cache.list(opts(clock, { deadlineAt: start + 12_000, maxFolderRequests: 8 })) // root at +0; folders only while >=6s remain
    expect(calls.filter((c) => c.path === '')).toHaveLength(1)
    expect(clock.t - 5_000).toBeLessThanOrEqual(start + 12_000 - 6_000) // last request started with >=6s left
  })

  it('the schedule: even minutes read page 0; odd minutes cycle through pages 1..19', () => {
    const pages = (from: number, n: number) => Array.from({ length: n }, (_, i) => sweepSchedule((from + i) * 60_000, 8).page)
    expect(pages(0, 8).filter((_, i) => i % 2 === 0)).toEqual([0, 0, 0, 0])
    const odd = Array.from({ length: 19 }, (_, k) => sweepSchedule((2 * k + 1) * 60_000, 8).page)
    expect(odd).toEqual(Array.from({ length: 19 }, (_, k) => k + 1))
    expect(Math.max(...Array.from({ length: 400 }, (_, i) => sweepSchedule(i * 60_000, 8).page))).toBe(MAX_ROOT_PAGES - 1)
  })
})
