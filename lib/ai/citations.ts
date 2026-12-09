const normalizeDigits = (value: string) =>
  value.replace(/[٠-٩۰-۹]/g, (digit) =>
    String("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹".indexOf(digit) % 10),
  );

/** Extract page references in Latin, German and Arabic notation. */
export const citedPages = (answer: string): number[] => {
  const pages = new Set<number>();
  const normalized = normalizeDigits(answer);
  const re = /(?<![\p{L}\p{N}])(?:pp?\.?|pages?|seiten?|s\.?|ص\.?|صفحة|صفحات)\s*[:：#]?\s*(\d+)(?:\s*[-–—]\s*(\d+))?/giu;
  for (const m of normalized.matchAll(re)) {
    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : start;
    if (start > 0 && end >= start && end - start <= 500) {
      for (let p = start; p <= end; p++) pages.add(p);
    }
  }
  return [...pages].sort((a, b) => a - b);
};

/** Cited pages absent from trusted structured retrieval metadata. */
export const unsupportedCitations = (answer: string, allowedPages: number[]): number[] => {
  const allowed = new Set(allowedPages);
  return citedPages(answer).filter((p) => !allowed.has(p));
};
