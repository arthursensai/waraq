// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ChatStreamError, parseNdjson, type ChatStreamEvent } from "./stream";
import { formatPageRanges } from "./format";
import { initialLive, liveReducer, type LiveState } from "./chatState";

const body = (chunks: (string | Uint8Array)[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      const enc = new TextEncoder();
      chunks.forEach((x) => c.enqueue(typeof x === "string" ? enc.encode(x) : x));
      c.close();
    },
  });

const collect = async (b: ReadableStream<Uint8Array>) => {
  const out: ChatStreamEvent[] = [];
  for await (const e of parseNdjson(b)) out.push(e);
  return out;
};

describe("parseNdjson", () => {
  it("parses events split across arbitrary chunk boundaries", async () => {
    const lines =
      '{"type":"status","phase":"retrieving"}\n{"type":"meta","retrieval":"used","phase":"generating"}\n{"type":"delta","text":"Hi"}\n{"type":"done","persisted":true,"sources":[3],"unsupportedPages":[]}\n';
    const events = await collect(body([lines.slice(0, 17), lines.slice(17, 61), lines.slice(61)]));
    expect(events.map((e) => e.type)).toEqual(["status", "meta", "delta", "done"]);
    expect(events[3]).toMatchObject({ persisted: true, sources: [3] });
  });

  it("does not corrupt multi-byte characters split between chunks", async () => {
    const bytes = new TextEncoder().encode('{"type":"delta","text":"مرحبا ü"}\n');
    const events = await collect(body([bytes.slice(0, 22), bytes.slice(22)]));
    expect(events).toEqual([{ type: "delta", text: "مرحبا ü" }]);
  });

  it("handles a final event without trailing newline and ignores unknown/blank lines", async () => {
    const events = await collect(body(['\n{"type":"future"}\n{"type":"delta","text":"x"}']));
    expect(events).toEqual([{ type: "delta", text: "x" }]);
  });

  it("reports a corrupt stream as an interruption", async () => {
    await expect(collect(body(["{not json}\n"]))).rejects.toBeInstanceOf(ChatStreamError);
  });

  it("sanitises malformed field types", async () => {
    const events = await collect(body(['{"type":"done","persisted":"yes","sources":["a",2],"unsupportedPages":null}\n{"type":"delta","text":5}\n']));
    expect(events).toEqual([{ type: "done", persisted: false, sources: [2], unsupportedPages: [] }]);
  });
});

describe("formatPageRanges", () => {
  it.each([
    [[], ""],
    [[4], "p. 4"],
    [[4, 5, 6, 9], "pp. 4–6, 9"],
    [[10, 4, 4, 5], "pp. 4–5, 10"],
  ])("%j → %s", (pages, text) => expect(formatPageRanges(pages)).toBe(text));
});

describe("liveReducer", () => {
  const run = (...actions: Parameters<typeof liveReducer>[1][]) =>
    actions.reduce<LiveState>(liveReducer, initialLive);

  it("walks connecting → retrieving → generating → saved", () => {
    const s = run(
      { type: "start", mode: "ask", question: "q" },
      { type: "event", event: { type: "status", phase: "retrieving" } },
      { type: "event", event: { type: "meta", retrieval: "used", phase: "generating" } },
      { type: "event", event: { type: "delta", text: "He" } },
      { type: "event", event: { type: "delta", text: "llo" } },
      { type: "event", event: { type: "done", persisted: true, sources: [2], unsupportedPages: [] } },
    );
    expect(s).toMatchObject({ phase: "idle", outcome: "saved", answer: "Hello", retrieval: "used", sources: [2] });
  });

  it("marks completed-but-not-saved answers", () => {
    const s = run(
      { type: "start", mode: "ask", question: "q" },
      { type: "event", event: { type: "delta", text: "A" } },
      { type: "event", event: { type: "done", persisted: false, sources: [], unsupportedPages: [] } },
    );
    expect(s.outcome).toBe("unsaved");
  });

  it("keeps partial text on Stop and ignores late events", () => {
    const s = run(
      { type: "start", mode: "ask", question: "q" },
      { type: "event", event: { type: "delta", text: "part" } },
      { type: "stopped" },
      { type: "event", event: { type: "delta", text: "LATE" } },
      { type: "event", event: { type: "done", persisted: true, sources: [], unsupportedPages: [] } },
    );
    expect(s).toMatchObject({ phase: "idle", outcome: "stopped", answer: "part" });
  });

  it("records stream errors with their code and the partial text", () => {
    const s = run(
      { type: "start", mode: "ask", question: "q" },
      { type: "event", event: { type: "delta", text: "part" } },
      { type: "event", event: { type: "error", code: "rate_limited" } },
    );
    expect(s).toMatchObject({ outcome: "error", error: "rate_limited", answer: "part" });
  });

  it("failed() before any event and reset()", () => {
    const f = run({ type: "start", mode: "regenerate", question: "" }, { type: "failed", code: "network" });
    expect(f).toMatchObject({ outcome: "error", error: "network", mode: "regenerate" });
    expect(liveReducer(f, { type: "reset" })).toEqual(initialLive);
  });
});
