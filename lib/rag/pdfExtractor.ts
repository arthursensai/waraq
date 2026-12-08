import MuPDF from "mupdf";

export type ExtractedPages = {
  /** Contiguous pages starting at `from + 1`; may stop early at the deadline. */
  pages: { pageNumber: number; content: string }[];
  /** Page count according to the PDF itself. */
  pdfPageCount: number;
};

export type PageExtractor = (
  pdf: Uint8Array,
  fromPageIndex: number,
  toPageIndexExclusive: number,
  deadlineAt: number,
) => Promise<ExtractedPages>;

/**
 * Extracts text for pages [from, to). Page numbers are 1-based and match the
 * reader. Always returns at least one page when any remain, but checks the
 * deadline before every further page, so a run can never overshoot its
 * execution budget by more than one page of parsing. (Opening a very large
 * PDF is not interruptible; the 50 MB upload cap bounds that.)
 */
export const extractPdfPages: PageExtractor = async (bytes, from, to, deadlineAt) => {
  const pdf = MuPDF.Document.openDocument(bytes, "application/pdf");
  try {
    const pdfPageCount = pdf.countPages();
    const pages: ExtractedPages["pages"] = [];
    for (let i = from; i < Math.min(to, pdfPageCount); i++) {
      if (pages.length > 0 && Date.now() >= deadlineAt) break;
      const page = pdf.loadPage(i);
      try {
        const text = page.toStructuredText("preserve-whitespace").asText();
        // Empty pages are stored too: that is what marks them as extracted.
        pages.push({ pageNumber: i + 1, content: text });
      } finally {
        page.destroy();
      }
    }
    return { pages, pdfPageCount };
  } finally {
    pdf.destroy();
  }
};
