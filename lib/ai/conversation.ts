import type { LlmMessage } from "./llm";

export type StoredTurn = { role: "user" | "ai"; content: string };

export type ContextBudget = {
  /** Max number of past messages (a Q/A exchange is 2). */
  maxMessages: number;
  /** Max total characters of past messages. */
  maxChars: number;
  /** Max characters kept from any single past message. */
  maxCharsPerMessage: number;
};

export const DEFAULT_BUDGET: ContextBudget = {
  maxMessages: 8,
  maxChars: 6_000,
  maxCharsPerMessage: 1_500,
};

const int = (v: string | undefined, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

export const getContextBudget = (env: Record<string, string | undefined> = process.env): ContextBudget => ({
  maxMessages: int(env.AI_CONTEXT_MAX_MESSAGES, 0, 40, DEFAULT_BUDGET.maxMessages),
  maxChars: int(env.AI_CONTEXT_MAX_CHARS, 0, 40_000, DEFAULT_BUDGET.maxChars),
  maxCharsPerMessage: DEFAULT_BUDGET.maxCharsPerMessage,
});

/**
 * Turns stored history (oldest first, ONE user + ONE document only: the caller
 * filters by user_id and document_id) into model messages within a budget.
 * Newest messages win. The result always starts with a user message and
 * strictly alternates, which every provider accepts.
 */
export const buildHistoryMessages = (
  rows: StoredTurn[],
  budget: ContextBudget = DEFAULT_BUDGET,
): LlmMessage[] => {
  const picked: LlmMessage[] = [];
  let chars = 0;
  for (let i = rows.length - 1; i >= 0 && picked.length < budget.maxMessages; i--) {
    const content = rows[i].content.trim().slice(0, budget.maxCharsPerMessage);
    if (!content) continue;
    if (chars + content.length > budget.maxChars) break;
    chars += content.length;
    picked.unshift({ role: rows[i].role === "ai" ? "assistant" : "user", content });
  }
  // Enforce user-first and strict alternation (drop orphans after trimming).
  const out: LlmMessage[] = [];
  for (const m of picked) {
    if (out.length === 0 && m.role !== "user") continue;
    if (out.length > 0 && out[out.length - 1].role === m.role) {
      out[out.length - 1] = m; // keep the newer of two consecutive same-role turns
      continue;
    }
    out.push(m);
  }
  // The caller appends the new user turn, so history must end on an assistant turn.
  while (out.length > 0 && out[out.length - 1].role === "user") out.pop();
  return out;
};

const SHORT_QUESTION = 60;

/**
 * Follow-ups like "explain that further" embed poorly on their own. When the
 * question is short, prepend the previous user question to the text used for
 * embedding. Only the QUERY changes; thresholds and filters are untouched, and
 * retrieval stays scoped to the same document.
 */
export const buildRetrievalQuery = (question: string, rows: StoredTurn[]) => {
  if (question.length > SHORT_QUESTION) return question;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].role === "user" && rows[i].content.trim()) {
      return `${rows[i].content.trim().slice(0, 300)}\n${question}`;
    }
  }
  return question;
};
