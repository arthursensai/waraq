import { describe, expect, it, vi } from 'vitest'
import { CloudflareBGEProvider } from './cloudflare'
import { EmbeddingDeadlineError, EmbeddingProviderError } from './types'

const vec = (n = 1024, v = 0.1) => Array.from({ length: n }, () => v)
const ok = (count: number, dims = 1024) =>
  new Response(
    JSON.stringify({
      success: true,
      errors: [],
      result: { shape: [count, dims], data: Array.from({ length: count }, () => vec(dims)) },
    }),
    { status: 200 },
  )

const make = (fetchImpl: typeof fetch, extra = {}) =>
  new CloudflareBGEProvider({
    accountId: 'acct',
    apiToken: 'secret-token',
    fetchImpl,
    sleep: async () => {},
    random: () => 0.5,
    ...extra,
  })

const kindOf = async (p: Promise<unknown>) =>
  p.then(
    () => 'no-error',
    (e) => (e instanceof EmbeddingProviderError ? e.kind : 'other'),
  )

describe('CloudflareBGEProvider', () => {
  it('exposes provider, model and 1024 dimensions', () => {
    const p = make(vi.fn())
    expect([p.provider, p.model, p.dimensions]).toEqual(['cloudflare', '@cf/baai/bge-m3', 1024])
  })

  it('builds the documented REST request', async () => {
    const f = vi.fn(async () => ok(2))
    await make(f as unknown as typeof fetch).embedTexts(['hallo', 'مرحبا'])
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.cloudflare.com/client/v4/accounts/acct/ai/run/@cf/baai/bge-m3')
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret-token')
    expect(JSON.parse(init.body as string)).toEqual({ text: ['hallo', 'مرحبا'] })
  })

  it('parses a successful response in input order', async () => {
    const f = vi.fn(async () => ok(3))
    const out = await make(f as unknown as typeof fetch).embedTexts(['a', 'b', 'c'])
    expect(out).toHaveLength(3)
    expect(out[0]).toHaveLength(1024)
  })

  it('splits large inputs into batches', async () => {
    const f = vi.fn(async (_u: unknown, init: RequestInit) =>
      ok(JSON.parse(init.body as string).text.length),
    )
    const texts = Array.from({ length: 40 }, (_, i) => `t${i}`)
    const out = await make(f as unknown as typeof fetch, { batchSize: 16 }).embedTexts(texts)
    expect(out).toHaveLength(40)
    expect(f).toHaveBeenCalledTimes(3) // 16 + 16 + 8
  })

  it('fails clearly when credentials are missing (no ADC fallback)', () => {
    const prev = { ...process.env }
    delete process.env.CLOUDFLARE_ACCOUNT_ID
    delete process.env.CLOUDFLARE_API_TOKEN
    try {
      expect(() => new CloudflareBGEProvider()).toThrowError(/CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN/)
    } finally {
      process.env = prev
    }
  })

  it.each([
    ['missing data', { success: true, result: {} }],
    ['unsuccessful', { success: false, result: { data: [] } }],
    ['wrong count', { success: true, result: { data: [vec()] } }],
    ['wrong dimensions', { success: true, result: { data: [vec(768), vec(768)] } }],
    ['non-numeric', { success: true, result: { data: [vec(), [...vec(1023), 'x']] } }],
  ])('rejects invalid response: %s', async (_n, body) => {
    const f = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }))
    const p = make(f as unknown as typeof fetch, { maxAttempts: 1 })
    expect(await kindOf(p.embedTexts(['a', 'b']))).toBe('invalid_response')
  })

  it('rejects empty input before calling the API', async () => {
    const f = vi.fn()
    expect(await kindOf(make(f as unknown as typeof fetch).embedTexts(['  ']))).toBe('input')
    expect(f).not.toHaveBeenCalled()
  })

  it('retries 429 then succeeds, honouring Retry-After', async () => {
    const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {})
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 429, headers: { 'retry-after': '3' } }))
      .mockResolvedValueOnce(ok(1))
    const out = await make(f, { sleep }).embedTexts(['a'])
    expect(out).toHaveLength(1)
    expect(f).toHaveBeenCalledTimes(2)
    expect(sleep.mock.calls[0][0]).toBeGreaterThanOrEqual(3000)
  })

  it('gives up on persistent rate limiting after bounded attempts', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 429 }))
    expect(await kindOf(make(f as unknown as typeof fetch, { maxAttempts: 3 }).embedTexts(['a']))).toBe('rate_limit')
    expect(f).toHaveBeenCalledTimes(3)
  })

  it('retries network failures and 5xx as transient', async () => {
    const f = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(ok(1))
    expect(await make(f).embedTexts(['a'])).toHaveLength(1)
    expect(f).toHaveBeenCalledTimes(3)
  })

  it('does not retry auth or input errors', async () => {
    const f401 = vi.fn(async () => new Response('{}', { status: 401 }))
    expect(await kindOf(make(f401 as unknown as typeof fetch).embedTexts(['a']))).toBe('auth')
    expect(f401).toHaveBeenCalledTimes(1)
    const f400 = vi.fn(async () => new Response('{}', { status: 400 }))
    expect(await kindOf(make(f400 as unknown as typeof fetch).embedTexts(['a']))).toBe('input')
    expect(f400).toHaveBeenCalledTimes(1)
  })

  it('never leaks the API token into error messages', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 401 }))
    const err = await make(f as unknown as typeof fetch).embedTexts(['a']).catch((e) => e)
    expect(String(err.message)).not.toContain('secret-token')
  })

  describe('deadline', () => {
    it('does not call the API once the deadline has passed', async () => {
      const f = vi.fn()
      const p = make(f as unknown as typeof fetch, { now: () => 1000 })
      expect(await kindOf(p.embedTexts(['a'], { deadlineAt: 1000 }))).toBe('transient')
      expect(f).not.toHaveBeenCalled()
      await expect(p.embedTexts(['a'], { deadlineAt: 500 })).rejects.toBeInstanceOf(EmbeddingDeadlineError)
    })

    it('does not sleep past the deadline after a retryable error', async () => {
      const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {})
      const f = vi.fn(async () => new Response('{}', { status: 429, headers: { 'retry-after': '30' } }))
      const p = make(f as unknown as typeof fetch, { sleep, now: () => 0 })
      await expect(p.embedTexts(['a'], { deadlineAt: 10_000 })).rejects.toBeInstanceOf(EmbeddingDeadlineError)
      expect(sleep).not.toHaveBeenCalled()
      expect(f).toHaveBeenCalledTimes(1)
    })

    it('clamps the request timeout to the remaining budget', async () => {
      const timeout = vi.spyOn(globalThis, 'setTimeout')
      const f = vi.fn(async () => ok(1))
      await make(f as unknown as typeof fetch, { now: () => 0 }).embedTexts(['a'], { deadlineAt: 2_000 })
      expect(timeout.mock.calls.some(([, ms]) => ms === 2_000)).toBe(true)
      timeout.mockRestore()
    })
  })
})
