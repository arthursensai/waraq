/** [4, 5, 6, 9] → "pp. 4–6, 9". Pages must be unique integers; order is normalised. */
export const formatPageRanges = (pages: number[]): string => {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  if (sorted.length === 0) return "";
  const parts: string[] = [];
  let start = sorted[0];
  let prev = start;
  const flush = () => parts.push(start === prev ? `${start}` : `${start}–${prev}`);
  for (const p of sorted.slice(1)) {
    if (p === prev + 1) {
      prev = p;
      continue;
    }
    flush();
    start = prev = p;
  }
  flush();
  return `${sorted.length === 1 ? "p." : "pp."} ${parts.join(", ")}`;
};
