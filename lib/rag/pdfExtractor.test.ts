// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { extractPdfPages } from './pdfExtractor'

/** Minimal valid 3-page PDF with one line of text per page. */
const buildPdf = (pages: string[]) => {
  const objs: string[] = []
  const kids = pages.map((_, i) => `${3 + i * 2} 0 R`).join(' ')
  objs.push('<< /Type /Catalog /Pages 2 0 R >>')
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`)
  pages.forEach((text, i) => {
    const contentId = 4 + i * 2
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents ${contentId} 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>`)
    const stream = `BT /F1 14 Tf 20 150 Td (${text}) Tj ET`
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
  })
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new Uint8Array(Buffer.from(out, 'latin1'))
}

const pdf = buildPdf(['Erste Seite', 'Zweite Seite', 'Dritte Seite'])

describe('extractPdfPages (real MuPDF)', () => {
  it('extracts text with 1-based page numbers and reports the PDF page count', async () => {
    const r = await extractPdfPages(pdf, 0, 3, Date.now() + 60_000)
    expect(r.pdfPageCount).toBe(3)
    expect(r.pages.map((p) => p.pageNumber)).toEqual([1, 2, 3])
    expect(r.pages[1].content).toContain('Zweite Seite')
  })

  it('resumes from a page index', async () => {
    const r = await extractPdfPages(pdf, 2, 3, Date.now() + 60_000)
    expect(r.pages.map((p) => p.pageNumber)).toEqual([3])
  })

  it('stops at the deadline but always returns at least one page (progress guarantee)', async () => {
    const r = await extractPdfPages(pdf, 0, 3, Date.now() - 1)
    expect(r.pages.map((p) => p.pageNumber)).toEqual([1])
    expect(r.pdfPageCount).toBe(3)
  })

  it('returns no pages when asked beyond the end (caller detects the mismatch)', async () => {
    const r = await extractPdfPages(pdf, 5, 8, Date.now() + 60_000)
    expect(r.pages).toEqual([])
  })
})
