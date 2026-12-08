export type PageText = { pageNumber: number; content: string };

export type TextChunk = {
  chunkIndex: number;
  content: string;
  pageStart: number;
  pageEnd: number;
  tokenEstimate: number;
};

// Targets from the migration brief: 500-800 tokens per chunk with 80-120
// tokens of overlap. There is no tokenizer dependency, so tokens are
// estimated (see estimateTokens) and the numbers below are deliberately
// conservative relative to BGE-M3's 60k-token context.
export const TARGET_TOKENS = 600;
export const MAX_TOKENS = 800;
export const OVERLAP_TOKENS = 100;

/**
 * Heuristic token estimate for mixed German/Arabic/English text. Takes the
 * larger of a character-based and a word-based estimate, because Arabic and
 * long German compounds tokenize into more pieces than English per character.
 * It is an estimate, not a tokenizer: never use it for hard provider limits.
 */
export const estimateTokens = (text: string): number => {
  const chars = text.length;
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(Math.ceil(chars / 3.2), Math.ceil(words * 1.5));
};

type Unit = { text: string; page: number; tokens: number; heading: boolean };

const TERMINAL = /[.!?:;…؟۔»"”)]$/;

const isHeading = (para: string): boolean =>
  !para.includes("\n") &&
  para.length <= 90 &&
  para.split(/\s+/).length <= 12 &&
  !TERMINAL.test(para);

/** Rejoins hard-wrapped lines inside a paragraph (incl. hyphenated breaks). */
const unwrap = (para: string): string =>
  para
    .replace(/([\p{L}])-\n(?=\p{Ll})/gu, "$1")
    .replace(/[ \t]*\n[ \t]*/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();

const splitParagraphs = (pageText: string): string[] => {
  const normalized = pageText.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
  const blocks = normalized.split(/\n[ \t]*\n+/);
  if (blocks.length > 1) return blocks.map((b) => b.trim()).filter(Boolean);
  // No blank lines at all (typical MuPDF output): the text is hard-wrapped, so
  // a short line is NOT automatically a heading. A line counts as a heading
  // only if it is clearly shorter than the page's typical line, starts a
  // sentence (previous line ended one) and is not a hyphenated break.
  const lines = normalized.split("\n").map((l) => l.trim()).filter(Boolean);
  const sorted = lines.map((l) => l.length).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const out: string[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (buf.length) out.push(buf.join("\n"));
    buf = [];
  };
  lines.forEach((line, i) => {
    const prev = i === 0 ? "" : lines[i - 1];
    const startsSentence = i === 0 || TERMINAL.test(prev);
    const headingLike =
      isHeading(line) &&
      startsSentence &&
      !line.endsWith("-") &&
      line.length < median * 0.6;
    if (headingLike) {
      flush();
      out.push(line);
    } else {
      buf.push(line);
    }
  });
  flush();
  return out;
};

/** Splits an over-long paragraph at sentence, then word, boundaries. */
const splitOversize = (text: string, limit: number): string[] => {
  const sentences =
    text.match(/[^.!?؟۔\n]+(?:[.!?؟۔]+["”»)]*\s*|$)/gu)?.map((s) => s.trim()) ??
    [text];
  const pieces: string[] = [];
  let cur = "";
  const push = () => {
    if (cur.trim()) pieces.push(cur.trim());
    cur = "";
  };
  for (const s of sentences.filter(Boolean)) {
    if (estimateTokens(s) > limit) {
      push();
      let words: string[] = [];
      for (const w of s.split(/\s+/)) {
        const next = [...words, w].join(" ");
        if (words.length && estimateTokens(next) > limit) {
          pieces.push(words.join(" "));
          words = [w];
        } else words.push(w);
      }
      if (words.length) pieces.push(words.join(" "));
      continue;
    }
    const next = cur ? `${cur} ${s}` : s;
    if (cur && estimateTokens(next) > limit) {
      push();
      cur = s;
    } else cur = next;
  }
  push();
  return pieces;
};

const toUnits = (pages: PageText[]): Unit[] => {
  const units: Unit[] = [];
  for (const page of [...pages].sort((a, b) => a.pageNumber - b.pageNumber)) {
    for (const raw of splitParagraphs(page.content)) {
      const heading = isHeading(raw);
      const text = unwrap(raw);
      if (!text) continue;
      const tokens = estimateTokens(text);
      if (tokens > MAX_TOKENS) {
        for (const piece of splitOversize(text, TARGET_TOKENS)) {
          units.push({
            text: piece,
            page: page.pageNumber,
            tokens: estimateTokens(piece),
            heading: false,
          });
        }
      } else {
        units.push({ text, page: page.pageNumber, tokens, heading });
      }
    }
  }
  return units;
};

/**
 * Structure-aware chunking over a whole document. Paragraphs are never split
 * unless a single paragraph exceeds MAX_TOKENS; a heading never ends a chunk
 * (it starts the next one); each chunk records the first and last page it
 * draws from. Output is a pure function of the input pages, which is what
 * makes re-running ingestion idempotent (same chunkIndex => same content).
 */
export const chunkPages = (pages: PageText[]): TextChunk[] => {
  const units = toUnits(pages);
  const chunks: TextChunk[] = [];
  let cur: Unit[] = [];
  let curTokens = 0;

  const emit = () => {
    if (cur.length === 0) return;
    const content = cur.map((u) => u.text).join("\n\n");
    chunks.push({
      chunkIndex: chunks.length,
      content,
      pageStart: cur[0].page,
      pageEnd: cur[cur.length - 1].page,
      tokenEstimate: estimateTokens(content),
    });
  };

  const startNext = (carry: Unit[]) => {
    cur = carry;
    curTokens = carry.reduce((n, u) => n + u.tokens, 0);
  };

  /** Trailing paragraphs worth <= OVERLAP_TOKENS, never a lone heading. */
  const overlapFrom = (units: Unit[]): Unit[] => {
    const carry: Unit[] = [];
    let total = 0;
    for (let i = units.length - 1; i >= 0; i--) {
      if (total + units[i].tokens > OVERLAP_TOKENS) break;
      carry.unshift(units[i]);
      total += units[i].tokens;
    }
    return carry.length === units.length ? [] : carry;
  };

  for (const unit of units) {
    const wouldOverflow = curTokens + unit.tokens > MAX_TOKENS;
    const reachedTarget = curTokens >= TARGET_TOKENS;
    const headingBreak = unit.heading && curTokens >= TARGET_TOKENS / 2;

    if (cur.length > 0 && (wouldOverflow || reachedTarget || headingBreak)) {
      // Keep a trailing heading with the text it introduces.
      const trailingHeading = cur[cur.length - 1].heading ? cur.pop()! : null;
      const closed = cur;
      emit();
      const carry = headingBreak ? [] : overlapFrom(closed);
      startNext(trailingHeading ? [trailingHeading] : carry);
      if (trailingHeading && carry.length && curTokens + unit.tokens <= MAX_TOKENS) {
        startNext([...carry, trailingHeading]);
      }
      if (curTokens + unit.tokens > MAX_TOKENS) startNext([]);
    }
    cur.push(unit);
    curTokens += unit.tokens;
  }
  emit();
  return chunks;
};
