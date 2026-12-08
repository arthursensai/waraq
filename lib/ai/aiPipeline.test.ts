// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildHistoryMessages,
  buildRetrievalQuery,
  getContextBudget,
  DEFAULT_BUDGET,
} from "./conversation";
import { buildSystemPrompt, buildUserTurn } from "./prompt";
import { citedPages, pagesFromContextBlock, unsupportedCitations } from "./citations";

const turn = (role: "user" | "ai", content: string) => ({ role, content });

describe("conversation context", () => {
  it("maps ai→assistant and keeps order", () => {
    const out = buildHistoryMessages([turn("user", "q1"), turn("ai", "a1")]);
    expect(out).toEqual([
      { role: "user", content: "q1" },
      { role: "assistant", content: "a1" },
    ]);
  });

  it("keeps only the most recent messages within the count budget", () => {
    const rows = Array.from({ length: 12 }, (_, i) => turn(i % 2 ? "ai" : "user", `m${i}`));
    const out = buildHistoryMessages(rows, { ...DEFAULT_BUDGET, maxMessages: 4 });
    expect(out.map((m) => m.content)).toEqual(["m8", "m9", "m10", "m11"].slice(0, out.length));
    expect(out.length).toBeLessThanOrEqual(4);
    expect(out[0].role).toBe("user");
  });

  it("respects the character budget and truncates giant messages", () => {
    const rows = [turn("user", "a".repeat(5000)), turn("ai", "b".repeat(5000)), turn("user", "q"), turn("ai", "r")];
    const out = buildHistoryMessages(rows, { maxMessages: 8, maxChars: 100, maxCharsPerMessage: 50 });
    expect(out.map((m) => m.content)).toEqual(["q", "r"]);
    const big = buildHistoryMessages(rows.slice(0, 2), { maxMessages: 8, maxChars: 1000, maxCharsPerMessage: 50 });
    expect(big.every((m) => m.content.length <= 50)).toBe(true);
  });

  it("starts with a user turn, alternates, and ends on an assistant turn", () => {
    const rows = [turn("ai", "orphan"), turn("user", "q1"), turn("user", "q1b"), turn("ai", "a1"), turn("user", "dangling")];
    const out = buildHistoryMessages(rows);
    expect(out.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(out[0].content).toBe("q1b");
  });

  it("returns nothing for an empty history and a zero budget", () => {
    expect(buildHistoryMessages([])).toEqual([]);
    expect(buildHistoryMessages([turn("user", "q"), turn("ai", "a")], { ...DEFAULT_BUDGET, maxMessages: 0 })).toEqual([]);
  });

  it("reads budget overrides from env and ignores invalid values", () => {
    expect(getContextBudget({ AI_CONTEXT_MAX_MESSAGES: "4", AI_CONTEXT_MAX_CHARS: "2000" })).toMatchObject({ maxMessages: 4, maxChars: 2000 });
    expect(getContextBudget({ AI_CONTEXT_MAX_MESSAGES: "-1", AI_CONTEXT_MAX_CHARS: "x" })).toMatchObject({
      maxMessages: DEFAULT_BUDGET.maxMessages,
      maxChars: DEFAULT_BUDGET.maxChars,
    });
  });

  it("expands short follow-ups with the previous user question for retrieval only", () => {
    const rows = [turn("user", "What is the Hanseatic League?"), turn("ai", "A trade network…")];
    expect(buildRetrievalQuery("explain that further", rows)).toBe("What is the Hanseatic League?\nexplain that further");
    const long = "x".repeat(80);
    expect(buildRetrievalQuery(long, rows)).toBe(long);
    expect(buildRetrievalQuery("explain that", [])).toBe("explain that");
  });
});

describe("prompts", () => {
  const doc = { title: "T", author_name: null, description: "", content_type: "book", content_language: "de" };

  it("keeps trusted instructions static and treats metadata as untrusted JSON data", () => {
    const s = buildSystemPrompt();
    expect(s).not.toContain("Title: T");
    expect(s).toMatch(/Never invent or guess a page number/);
    expect(s).toMatch(/untrusted/i);
    const payload = JSON.parse(buildUserTurn({ document: doc, question: "Q?", contextBlock: "[Page 3]\ntext", promptNote: "" }));
    expect(payload.document.title).toBe("T");
    expect(payload.document.author).toBeNull();
    expect(payload.retrieved_excerpts).toBe("[Page 3]\ntext");
    expect(payload.question).toBe("Q?");
  });

  it("serializes absent excerpts and the retrieval note as data", () => {
    const payload = JSON.parse(buildUserTurn({ document: doc, question: "Q?", contextBlock: "", promptNote: "Still indexing." }));
    expect(payload.retrieved_excerpts).toBe("");
    expect(payload.retrieval_note).toBe("Still indexing.");
    expect(payload).not.toHaveProperty("pages");
  });
});

describe("page citations", () => {
  const block = "[Page 4]\nfoo\n\n[Pages 10-12]\nbar";

  it("reads pages from context labels, expanding ranges", () => {
    expect(pagesFromContextBlock(block)).toEqual([4, 10, 11, 12]);
    expect(pagesFromContextBlock("")).toEqual([]);
  });

  it("extracts cited pages in several notations", () => {
    expect(citedPages("See (p. 4) and (pp. 10-11); also Page 12, S. 3, ص 7.")).toEqual([3, 4, 7, 10, 11, 12]);
    expect(citedPages("In 1999 there were 12 cases.")).toEqual([]);
  });

  it("flags pages the retrieval did not supply", () => {
    expect(unsupportedCitations("(p. 4), (p. 99)", block)).toEqual([99]);
    expect(unsupportedCitations("(pp. 10-12)", block)).toEqual([]);
    expect(unsupportedCitations("(p. 1)", "")).toEqual([1]); // no excerpts → any page is unsupported
  });
});
