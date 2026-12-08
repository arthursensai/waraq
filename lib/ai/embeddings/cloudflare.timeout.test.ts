// @vitest-environment node
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CloudflareBGEProvider } from './cloudflare'
import { EmbeddingProviderError } from './types'

// These tests use the REAL global fetch against a local HTTP server, so the
// abort-through-body behaviour is the runtime's, not a simulation.
const vec = Array.from({ length: 1024 }, () => 0.1)
const seen: { url?: string; auth?: string; body?: string }[] = []
let server: Server
let baseUrl = ''

const readBody = (req: IncomingMessage) => new Promise<string>((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b)) })

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const mode = new URL(req.url!, 'http://x').searchParams.get('mode') ?? req.url!.split('/')[5] ?? ''
    seen.push({ url: req.url, auth: req.headers.authorization, body: await readBody(req) })
    const acct = req.url!.split('/')[4]
    if (acct === 'ok') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ success: true, errors: [], result: { shape: [1, 1024], data: [vec] } }))
    } else if (acct === 'stall-ok-body') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.write('{"success":true,"result":{"data":[[0.1,') // then never finishes
    } else if (acct === 'stall-error-body') {
      res.writeHead(500, { 'content-type': 'application/json' })
      res.write('{"errors":[{"message":"internal') // never finishes
    } else if (acct === 'stall-429-body') {
      res.writeHead(429)
      res.write('{"errors":')
    }
    void mode
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => { server.closeAllConnections(); server.close() })

const provider = (accountId: string, extra = {}) =>
  new CloudflareBGEProvider({ accountId, apiToken: 'tok', baseUrl, timeoutMs: 300, maxAttempts: 1, sleep: async () => {}, ...extra })

describe('CloudflareBGEProvider against a real HTTP server', () => {
  it('sends the documented request and parses the response', async () => {
    const out = await provider('ok').embedTexts(['Guten Tag'])
    expect(out).toHaveLength(1)
    const req = seen.find((s) => s.url?.includes('/accounts/ok/'))!
    expect(req.url).toBe('/client/v4/accounts/ok/ai/run/@cf/baai/bge-m3')
    expect(req.auth).toBe('Bearer tok')
    expect(JSON.parse(req.body!)).toEqual({ text: ['Guten Tag'] })
  })

  it('times out when a 200 response sends headers and then stalls mid-body', async () => {
    const t0 = Date.now()
    const err = await provider('stall-ok-body').embedTexts(['a']).catch((e) => e)
    expect(err).toBeInstanceOf(EmbeddingProviderError)
    expect(err.kind).toBe('transient')
    expect(err.message).toMatch(/timed out/)
    expect(Date.now() - t0).toBeLessThan(2_000)
  })

  it('times out when an ERROR response stalls mid-body, and still classifies by status', async () => {
    const t0 = Date.now()
    const err = await provider('stall-error-body').embedTexts(['a']).catch((e) => e)
    expect(err.kind).toBe('transient') // 500
    expect(Date.now() - t0).toBeLessThan(2_000)
    const rl = await provider('stall-429-body').embedTexts(['a']).catch((e) => e)
    expect(rl.kind).toBe('rate_limit')
  })

  it('a stalled body consumes at most the remaining run budget when a deadline is given', async () => {
    const t0 = Date.now()
    const err = await provider('stall-ok-body', { timeoutMs: 15_000 }).embedTexts(['a'], { deadlineAt: Date.now() + 300 }).catch((e) => e)
    expect(err).toBeInstanceOf(EmbeddingProviderError)
    expect(Date.now() - t0).toBeLessThan(2_000)
  })
})
