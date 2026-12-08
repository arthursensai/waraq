import { describe, expect, it } from 'vitest'
import { MAX_TOKENS, chunkPages, estimateTokens } from './chunk'

const sentence = 'Der Prüfungsteilnehmer liest den Text und beantwortet danach die Fragen.'
const paragraph = (n: number) => Array.from({ length: n }, () => sentence).join(' ')

describe('chunkPages', () => {
  it('returns nothing for empty pages', () => {
    expect(chunkPages([{ pageNumber: 1, content: '  \n ' }])).toEqual([])
  })

  it('keeps a short page as one chunk with its page number', () => {
    const [c] = chunkPages([{ pageNumber: 7, content: 'Kurzer Text.' }])
    expect(c).toMatchObject({ chunkIndex: 0, pageStart: 7, pageEnd: 7, content: 'Kurzer Text.' })
  })

  it('never exceeds the max token estimate, even for one giant paragraph', () => {
    const chunks = chunkPages([{ pageNumber: 1, content: paragraph(400) }])
    expect(chunks.length).toBeGreaterThan(1)
    for (const c of chunks) expect(c.tokenEstimate).toBeLessThanOrEqual(MAX_TOKENS)
  })

  it('does not split normal paragraphs and records page spans', () => {
    const pages = [1, 2, 3].map((n) => ({
      pageNumber: n,
      content: `${paragraph(6)}\n\n${paragraph(6)}`,
    }))
    const chunks = chunkPages(pages)
    for (const c of chunks) {
      for (const part of c.content.split('\n\n')) expect(part.trim().endsWith('.')).toBe(true)
      expect(c.pageStart).toBeLessThanOrEqual(c.pageEnd)
    }
    expect(chunks[0].pageStart).toBe(1)
    expect(chunks[chunks.length - 1].pageEnd).toBe(3)
  })

  it('overlaps consecutive chunks', () => {
    const content = Array.from({ length: 30 }, (_, i) => `Absatz ${i}: ${paragraph(2)}`).join('\n\n')
    const chunks = chunkPages([{ pageNumber: 1, content }])
    expect(chunks.length).toBeGreaterThan(1)
    const lastParaOfFirst = chunks[0].content.split('\n\n').pop()!
    expect(chunks[1].content).toContain(lastParaOfFirst)
  })

  it('keeps a heading together with the text that follows it', () => {
    const content = `${paragraph(14)}\n\nKapitel 2 Lesen\n\n${paragraph(3)}`
    const chunks = chunkPages([{ pageNumber: 1, content }])
    const withHeading = chunks.find((c) => c.content.includes('Kapitel 2 Lesen'))!
    expect(withHeading.content.trim().endsWith('Kapitel 2 Lesen')).toBe(false)
  })

  it('rejoins hard-wrapped and hyphenated lines', () => {
    const [c] = chunkPages([{ pageNumber: 1, content: 'Das ist ein Prüfungs-\nteil mit\numgebrochenen Zeilen.' }])
    expect(c.content).toBe('Das ist ein Prüfungsteil mit umgebrochenen Zeilen.')
  })

  it('handles Arabic text and estimates more tokens than characters/4', () => {
    const ar = 'هذا كتاب عن اللغة الألمانية والامتحانات. '.repeat(120)
    const chunks = chunkPages([{ pageNumber: 3, content: ar }])
    expect(chunks.length).toBeGreaterThanOrEqual(1)
    for (const c of chunks) expect(c.tokenEstimate).toBeLessThanOrEqual(MAX_TOKENS)
    expect(estimateTokens(ar)).toBeGreaterThan(ar.length / 4)
  })

  it('is deterministic (required for idempotent resume)', () => {
    const pages = [1, 2, 3, 4].map((n) => ({ pageNumber: n, content: paragraph(20) }))
    expect(chunkPages(pages)).toEqual(chunkPages(pages))
  })
})
