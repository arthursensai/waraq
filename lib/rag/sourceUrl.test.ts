// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { SourceUrlError, assertSafeSourceUrl, isPublicIp, safeLookup, type SourceUrlPolicy } from './sourceUrl'

const policy: SourceUrlPolicy = { supabaseUrl: 'https://abcdefgh.supabase.co', extraHosts: ['files.example.org'] }
const ok = (u: string, key: string | null = 'KEY123') => assertSafeSourceUrl(u, key, policy)
const bad = (u: string, key: string | null = 'KEY123') => expect(() => assertSafeSourceUrl(u, key, policy)).toThrow(SourceUrlError)

describe('assertSafeSourceUrl', () => {
  it('accepts UploadThing URLs whose path ends in the stored key', () => {
    expect(ok('https://abc123.ufs.sh/f/KEY123').hostname).toBe('abc123.ufs.sh')
    ok('https://utfs.io/f/KEY123')
    ok('https://www.utfs.io/f/KEY123')
    ok('https://uploadthing.com/f/KEY123')
  })

  it('preserves signed query strings untouched', () => {
    const signed = 'https://abc123.ufs.sh/f/KEY123?x-ut-identifier=app&expires=1900000000&signature=hmac-sha256%3Dabc'
    expect(ok(signed).href).toBe(signed)
    const sb = 'https://abcdefgh.supabase.co/storage/v1/object/sign/books/a.pdf?token=eyJ.abc.def'
    expect(ok(sb, null).href).toBe(sb)
  })

  it('accepts Supabase Storage object URLs of the configured project only', () => {
    ok('https://abcdefgh.supabase.co/storage/v1/object/public/books/a.pdf', null)
    ok('https://abcdefgh.supabase.co/storage/v1/object/authenticated/books/a.pdf', null)
    bad('https://abcdefgh.supabase.co/rest/v1/documents', null) // not a storage object path
    bad('https://other.supabase.co/storage/v1/object/public/books/a.pdf', null) // another project
  })

  it('accepts explicitly configured extra hosts', () => ok('https://files.example.org/any/path.pdf', null))

  it.each([
    ['http scheme', 'http://abc123.ufs.sh/f/KEY123'],
    ['file scheme', 'file:///etc/passwd'],
    ['credentials', 'https://user:pw@abc123.ufs.sh/f/KEY123'],
    ['custom port', 'https://abc123.ufs.sh:8443/f/KEY123'],
    ['IPv4 literal', 'https://169.254.169.254/f/KEY123'],
    ['IPv4 literal (decimal)', 'https://2852039166/f/KEY123'],
    ['IPv4 literal (hex)', 'https://0xA9FEA9FE/f/KEY123'],
    ['IPv6 literal', 'https://[::1]/f/KEY123'],
    ['IPv6 mapped literal', 'https://[::ffff:169.254.169.254]/f/KEY123'],
    ['localhost', 'https://localhost/f/KEY123'],
    ['unlisted host', 'https://evil.example.com/f/KEY123'],
    ['suffix trick', 'https://abc123.ufs.sh.evil.com/f/KEY123'],
    ['prefix trick', 'https://evilufs.sh/f/KEY123'],
    ['userinfo trick', 'https://abc123.ufs.sh@evil.com/f/KEY123'],
    ['wrong key', 'https://abc123.ufs.sh/f/OTHERKEY'],
    ['empty', ''],
    ['garbage', 'not a url'],
    ['too long', `https://abc123.ufs.sh/f/${'a'.repeat(3000)}`],
  ])('rejects %s', (_n, url) => bad(url))

  it('requires the key for UploadThing hosts', () => bad('https://abc123.ufs.sh/f/KEY123', null))
})

describe('isPublicIp', () => {
  it.each([
    '8.8.8.8', '1.1.1.1', '93.184.216.34', '151.101.1.69', '2606:4700:4700::1111', '2a00:1450:4001:81b::200e',
  ])('allows public %s', (ip) => expect(isPublicIp(ip)).toBe(true))

  it.each([
    '127.0.0.1', '127.255.255.254', '10.0.0.5', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254',
    '100.64.0.1', '0.0.0.0', '224.0.0.1', '240.0.0.1', '255.255.255.255', '198.18.0.1', '192.0.2.1',
    '::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', '2001:db8::1', 'not-an-ip',
  ])('blocks non-public %s', (ip) => expect(isPublicIp(ip)).toBe(false))

  it('does not over-block neighbours of private ranges', () => {
    expect(isPublicIp('172.15.255.255')).toBe(true)
    expect(isPublicIp('172.32.0.1')).toBe(true)
    expect(isPublicIp('100.63.255.255')).toBe(true)
    expect(isPublicIp('100.128.0.1')).toBe(true)
  })
})

describe('safeLookup (real resolver)', () => {
  const run = (host: string, all = false) =>
    new Promise<{ err: NodeJS.ErrnoException | null; res: unknown }>((resolve) =>
      safeLookup(host, { all } as never, (err, address) => resolve({ err, res: address })))

  it('refuses a hostname that resolves to loopback (connect-time SSRF check)', async () => {
    const { err } = await run('localhost')
    expect(err?.code).toBe('ESSRF')
    expect((await run('localhost', true)).err?.code).toBe('ESSRF')
  })
})
