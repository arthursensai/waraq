// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { lookup as dnsLookup } from 'node:dns'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer as createHttp, type Server as HttpServer } from 'node:http'
import { createServer as createHttps, type Server as HttpsServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { NotAPdfError, SourceDownloadError, downloadPdf, type TransportResponse } from './pdfDownload'
import { SourceUrlError } from './sourceUrl'

const PDF = Buffer.from('%PDF-1.4\n%fake body\n')
const dir = mkdtempSync(join(tmpdir(), 'rag-tls-'))
let haveOpenssl = true
try {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'),
    '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' })
} catch { haveOpenssl = false }

const hits = { redirectTarget: 0 }
let tls: HttpsServer
let target: HttpServer
let port = 0
let cert = ''

beforeAll(async () => {
  if (!haveOpenssl) return
  cert = readFileSync(join(dir, 'c.pem'), 'utf8')
  target = createHttp((_req, res) => { hits.redirectTarget++; res.end('internal secret') })
  await new Promise<void>((r) => target.listen(0, '127.0.0.1', r))
  const targetPort = (target.address() as AddressInfo).port
  tls = createHttps({ key: readFileSync(join(dir, 'k.pem')), cert }, (req, res) => {
    const path = req.url ?? ''
    if (path.startsWith('/ok')) { res.writeHead(200, { 'content-length': PDF.length }); res.end(PDF) }
    else if (path.startsWith('/redirect')) { res.writeHead(302, { location: `http://127.0.0.1:${targetPort}/` }); res.end() }
    else if (path.startsWith('/notfound')) { res.writeHead(404); res.end('nope') }
    else if (path.startsWith('/html')) { res.writeHead(200); res.end('<html>hello</html>') }
    else if (path.startsWith('/big-declared')) { res.writeHead(200, { 'content-length': String(10_000) }); res.end(Buffer.alloc(10_000, 0x41)) }
    else if (path.startsWith('/big-chunked')) { res.writeHead(200); res.write(PDF); res.write(Buffer.alloc(5_000, 0x41)); res.end(Buffer.alloc(5_000, 0x41)) }
    else if (path.startsWith('/stall-body')) { res.writeHead(200, { 'content-length': '100000' }); res.write(PDF) /* never ends */ }
    else if (path.startsWith('/stall-headers')) { /* never responds */ }
    else { res.writeHead(500); res.end() }
  })
  await new Promise<void>((r) => tls.listen(0, '127.0.0.1', r))
  port = (tls.address() as AddressInfo).port
})
afterAll(() => {
  tls?.closeAllConnections(); tls?.close(); target?.closeAllConnections(); target?.close()
  rmSync(dir, { recursive: true, force: true })
})

const dl = (path: string, over: Partial<Parameters<typeof downloadPdf>[1]> = {}) =>
  downloadPdf(`https://localhost:${port}${path}`, {
    key: null,
    deadlineAt: Date.now() + 5_000,
    policy: { extraHosts: ['localhost'], allowedPorts: [String(port)] },
    lookup: dnsLookup as never, // real DNS but WITHOUT the private-IP block, so we can reach 127.0.0.1
    requestOptions: { ca: cert },
    ...over,
  })

describe.skipIf(!haveOpenssl)('downloadPdf over real HTTPS sockets', () => {
  it('downloads a PDF', async () => {
    expect(Buffer.from(await dl('/ok')).equals(PDF)).toBe(true)
  })

  it('REJECTS redirects and never contacts the redirect target', async () => {
    hits.redirectTarget = 0
    await expect(dl('/redirect')).rejects.toThrow(/redirects are not followed/)
    await new Promise((r) => setTimeout(r, 100))
    expect(hits.redirectTarget).toBe(0)
  })

  it('blocks a host that resolves to a private address at connect time (default safeLookup)', async () => {
    await expect(
      downloadPdf(`https://localhost:${port}/ok`, {
        key: null, deadlineAt: Date.now() + 5_000,
        policy: { extraHosts: ['localhost'], allowedPorts: [String(port)] },
        requestOptions: { ca: cert }, // default lookup = safeLookup
      }),
    ).rejects.toMatchObject({ code: 'ESSRF' })
  })

  it('rejects a disallowed URL before any socket is opened', async () => {
    await expect(downloadPdf('https://169.254.169.254/latest/meta-data', { key: null, deadlineAt: Date.now() + 1000 })).rejects.toBeInstanceOf(SourceUrlError)
  })

  it('aborts a response whose BODY stalls after the headers (deadline covers the body)', async () => {
    const t0 = Date.now()
    await expect(dl('/stall-body', { deadlineAt: Date.now() + 400 })).rejects.toThrow(/timed out/)
    expect(Date.now() - t0).toBeLessThan(2_000)
  })

  it('aborts a server that never sends headers', async () => {
    const t0 = Date.now()
    await expect(dl('/stall-headers', { deadlineAt: Date.now() + 400 })).rejects.toThrow(/timed out/)
    expect(Date.now() - t0).toBeLessThan(2_000)
  })

  it('maps HTTP errors, non-PDF content and oversize bodies', async () => {
    await expect(dl('/notfound')).rejects.toMatchObject({ name: 'SourceDownloadError', status: 404 })
    await expect(dl('/html')).rejects.toBeInstanceOf(NotAPdfError)
    await expect(dl('/big-declared', { maxBytes: 1000 })).rejects.toBeInstanceOf(NotAPdfError)
    await expect(dl('/big-chunked', { maxBytes: 1000 })).rejects.toBeInstanceOf(NotAPdfError)
  })

  it('refuses when the deadline has already passed', async () => {
    await expect(dl('/ok', { deadlineAt: Date.now() - 1 })).rejects.toBeInstanceOf(SourceDownloadError)
  })
})

describe('downloadPdf with an injected transport', () => {
  const fake = (statusCode: number, headers: Record<string, string> = {}): TransportResponse => ({
    statusCode, headers, destroy: () => {},
    body: (async function* () { yield new Uint8Array(PDF) })(),
  })
  const opts = { key: 'K', deadlineAt: Date.now() + 5000, policy: { supabaseUrl: undefined, extraHosts: [] } }

  it.each([301, 302, 303, 307, 308])('rejects HTTP %s as a redirect', async (code) => {
    await expect(downloadPdf('https://x.ufs.sh/f/K', { ...opts, transport: async () => fake(code, { location: 'https://evil.example/' }) })).rejects.toThrow(/redirect/)
  })

  it('does not invoke the transport at all for a non-allowlisted URL', async () => {
    let called = false
    await expect(downloadPdf('https://evil.example/f/K', { ...opts, transport: async () => { called = true; return fake(200) } })).rejects.toBeInstanceOf(SourceUrlError)
    expect(called).toBe(false)
  })
})
