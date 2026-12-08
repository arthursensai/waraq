/** Pages present in the retrieved context block (labels like "[Page 4]" / "[Pages 4-6]"). */
export const pagesFromContextBlock = (block: string): number[] => {
  const pages = new Set<number>();
  for (const m of block.matchAll(/^\[Pages? (\d+)(?:-(\d+))?\]$/gm)) {
    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : start;
    if (end >= start && end - start <= 500) {
      for (let p = start; p <= end; p++) pages.add(p);
    }
  }
  return [...pages].sort((a, b) => a - b);
};

/** Page numbers an answer cites, e.g. "(p. 12)", "pp. 3-5", "Page 7", "S. 9", "ص 4". */
export const citedPages = (answer: string): number[] => {
  const pages = new Set<number>();
  const re = /(?<![\p{L}\p{N}])(?:pp?\.|pages?|seiten?|s\.|ص|صفحة|صفحات)\s*(\d+)(?:\s*[-–—]\s*(\d+))?/giu;
  for (const m of answer.matchAll(re)) {
    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : start;
    if (end >= start && end - start <= 500) {
      for (let p = start; p <= end; p++) pages.add(p);
    }
  }
  return [...pages].sort((a, b) => a - b);
};

/** Cited pages that were NOT in the retrieved excerpts. */
export const unsupportedCitations = (answer: string, contextBlock: string): number[] => {
  const allowed = new Set(pagesFromContextBlock(contextBlock));
  return citedPages(answer).filter((p) => !allowed.has(p));
};
