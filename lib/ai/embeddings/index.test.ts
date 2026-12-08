import { afterEach, describe, expect, it } from 'vitest'
import { CHUNKING_SCHEME_VERSION, currentEmbeddingVersion, getEmbeddingProvider } from './index'

const saved = { ...process.env }
afterEach(() => { process.env = { ...saved } })

describe('getEmbeddingProvider', () => {
  it('has no default: unset provider is a config error', () => {
    delete process.env.EMBEDDING_PROVIDER
    expect(() => getEmbeddingProvider()).toThrowError(/EMBEDDING_PROVIDER is not set/)
  })

  it('rejects unknown providers instead of falling back', () => {
    process.env.EMBEDDING_PROVIDER = 'google'
    expect(() => getEmbeddingProvider()).toThrowError(/Unsupported EMBEDDING_PROVIDER 'google'/)
  })

  it('builds cloudflare and tags vectors with a full version string', () => {
    process.env.EMBEDDING_PROVIDER = 'Cloudflare'
    process.env.CLOUDFLARE_ACCOUNT_ID = 'a'
    process.env.CLOUDFLARE_API_TOKEN = 't'
    const p = getEmbeddingProvider()
    expect(currentEmbeddingVersion(p)).toBe(`cloudflare:@cf/baai/bge-m3:1024:${CHUNKING_SCHEME_VERSION}`)
  })
})
