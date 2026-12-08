export type ChatStreamEvent =
  | { type: "status"; phase: "retrieving" }
  | { type: "meta"; retrieval: string; phase: "generating" }
  | { type: "delta"; text: string }
  | { type: "done"; persisted: boolean; sources: number[]; unsupportedPages: number[] }
  | { type: "error"; code: string };

export class ChatStreamError extends Error {
  constructor(
    readonly code: string,
    message = code,
  ) {
    super(message);
    this.name = "ChatStreamError";
  }
}

const numbers = (v: unknown): number[] =>
  Array.isArray(v) ? v.filter((n): n is number => Number.isInteger(n)) : [];

const toEvent = (raw: unknown): ChatStreamEvent | null => {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  switch (e.type) {
    case "status":
      return { type: "status", phase: "retrieving" };
    case "meta":
      return { type: "meta", retrieval: typeof e.retrieval === "string" ? e.retrieval : "unavailable", phase: "generating" };
    case "delta":
      return typeof e.text === "string" ? { type: "delta", text: e.text } : null;
    case "done":
      return {
        type: "done",
        persisted: e.persisted === true,
        sources: numbers(e.sources),
        unsupportedPages: numbers(e.unsupportedPages),
      };
    case "error":
      return { type: "error", code: typeof e.code === "string" ? e.code : "unavailable" };
    default:
      return null; // unknown event types are ignored for forward compatibility
  }
};

/**
 * Parses a newline-delimited JSON body into events, tolerating chunk
 * boundaries anywhere (including inside multi-byte characters). A line that is
 * not valid JSON means the stream is corrupt and is reported as an error.
 */
export async function* parseNdjson(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ChatStreamEvent, void, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const parse = (line: string) => {
    if (!line.trim()) return null;
    try {
      return toEvent(JSON.parse(line));
    } catch {
      throw new ChatStreamError("interrupted", "Malformed stream data");
    }
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const ev = parse(line);
        if (ev) yield ev;
      }
    }
    buffer += decoder.decode();
    const last = parse(buffer);
    if (last) yield last;
  } finally {
    await reader.cancel().catch(() => {});
  }
}
