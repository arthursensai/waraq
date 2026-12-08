import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ChatStreamEvent } from "./lib/stream";

const DOC = "doc-1";

const api = vi.hoisted(() => ({
  stream: null as unknown as (a: { signal?: AbortSignal; regenerate?: boolean; question?: string }) => AsyncGenerator<ChatStreamEvent>,
  ask: vi.fn(),
  history: [] as unknown[],
  calls: [] as { regenerate?: boolean; question?: string }[],
}));

vi.mock("./aiApi", async () => {
  const actual = await vi.importActual<typeof import("./aiApi")>("./aiApi");
  return {
    ...actual,
    streamAi: (a: { signal?: AbortSignal; regenerate?: boolean; question?: string }) => {
      api.calls.push({ regenerate: a.regenerate, question: a.question });
      return api.stream(a);
    },
    askAi: (a: unknown) => api.ask(a),
    fetchChatHistory: async () => api.history,
    fetchDocumentRagStatus: async () => "ready",
    clearChatHistory: async (id: string) => id,
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { useAiChat } from "./aiHook";
import { AiRequestError } from "./aiApi";

const ev = {
  status: { type: "status", phase: "retrieving" } as ChatStreamEvent,
  meta: (retrieval = "used") => ({ type: "meta", retrieval, phase: "generating" }) as ChatStreamEvent,
  delta: (text: string) => ({ type: "delta", text }) as ChatStreamEvent,
  done: (persisted = true, sources = [3], unsupportedPages: number[] = []) =>
    ({ type: "done", persisted, sources, unsupportedPages }) as ChatStreamEvent,
};

let qc: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={qc}>{children}</QueryClientProvider>
);

const setup = async () => {
  const hook = renderHook(() => useAiChat(DOC), { wrapper });
  await waitFor(() => expect(hook.result.current.history.isSuccess).toBe(true));
  return hook;
};
const cached = () => qc.getQueryData<{ role: string; content: string; id: string }[]>(["ai-chat", DOC]) ?? [];

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  api.history = [];
  api.calls = [];
  api.ask.mockReset();
  api.stream = async function* () { yield ev.status; yield ev.meta(); yield ev.delta("Hello"); yield ev.done(); };
});
afterEach(() => vi.restoreAllMocks());

describe("useAiChat — streaming", () => {
  it("streams, then moves the saved exchange into history with verified sources", async () => {
    const { result } = await setup();
    await act(async () => result.current.send("  What is this?  "));
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(api.calls).toEqual([{ regenerate: false, question: "What is this?" }]);
    expect(cached().map((m) => [m.role, m.content])).toEqual([["user", "What is this?"], ["ai", "Hello"]]);
    expect(result.current.live.answer).toBe("");
    const aiId = cached()[1].id;
    expect(result.current.meta[aiId]).toEqual({ retrieval: "used", sources: [3], unsupportedPages: [] });
  });

  it("exposes distinct phases while waiting", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    api.stream = async function* () { yield ev.status; await gate; yield ev.meta(); yield ev.delta("x"); await gate; yield ev.done(); };
    const { result } = await setup();
    act(() => result.current.send("q"));
    await waitFor(() => expect(result.current.live.phase).toBe("retrieving"));
    release();
    await waitFor(() => expect(result.current.live.phase).toBe("idle"));
  });

  it("ignores empty input and a second send while busy", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    api.stream = async function* () { await gate; yield ev.delta("a"); yield ev.done(); };
    const { result } = await setup();
    act(() => result.current.send("   "));
    expect(api.calls).toHaveLength(0);
    act(() => result.current.send("one"));
    act(() => result.current.send("two"));
    expect(api.calls).toHaveLength(1);
    release();
    await waitFor(() => expect(result.current.busy).toBe(false));
  });
});

describe("useAiChat — cancellation and failures never touch history", () => {
  it("Stop aborts the request, keeps the partial text visible, and saves nothing", async () => {
    let signal: AbortSignal | undefined;
    api.stream = async function* (a) {
      signal = a.signal;
      yield ev.meta();
      yield ev.delta("partial");
      await new Promise((_, rej) => a.signal!.addEventListener("abort", () => rej(new DOMException("x", "AbortError"))));
    };
    const { result } = await setup();
    act(() => result.current.send("q"));
    await waitFor(() => expect(result.current.live.answer).toBe("partial"));
    act(() => result.current.stop());
    await waitFor(() => expect(result.current.live.outcome).toBe("stopped"));
    expect(signal?.aborted).toBe(true);
    expect(result.current.live.answer).toBe("partial");
    expect(cached()).toHaveLength(0);
    expect(result.current.busy).toBe(false);
  });

  it("a stream that errors midway reports the code and saves nothing", async () => {
    api.stream = async function* () { yield ev.meta(); yield ev.delta("part"); yield { type: "error", code: "rate_limited" } as ChatStreamEvent; };
    const { result } = await setup();
    await act(async () => result.current.send("q"));
    await waitFor(() => expect(result.current.live.outcome).toBe("error"));
    expect(result.current.live).toMatchObject({ error: "rate_limited", answer: "part" });
    expect(cached()).toHaveLength(0);
  });

  it("a network failure before the first event is reported", async () => {
    api.stream = async function* () { throw new AiRequestError("network"); };
    const { result } = await setup();
    await act(async () => result.current.send("q"));
    await waitFor(() => expect(result.current.live).toMatchObject({ outcome: "error", error: "network" }));
    expect(cached()).toHaveLength(0);
  });

  it("a connection that closes without a terminal event counts as interrupted", async () => {
    api.stream = async function* () { yield ev.meta(); yield ev.delta("cut off"); };
    const { result } = await setup();
    await act(async () => result.current.send("q"));
    await waitFor(() => expect(result.current.live).toMatchObject({ outcome: "error", error: "interrupted" }));
    expect(cached()).toHaveLength(0);
  });

  it("keeps a completed answer visible when the server could not save it", async () => {
    api.stream = async function* () { yield ev.meta(); yield ev.delta("Answer"); yield ev.done(false); };
    const { result } = await setup();
    await act(async () => result.current.send("q"));
    await waitFor(() => expect(result.current.live.outcome).toBe("unsaved"));
    expect(result.current.live.answer).toBe("Answer");
    expect(cached()).toHaveLength(0);
  });

  it("can send again after a failure, and the failed attempt is replaced", async () => {
    api.stream = async function* () { throw new AiRequestError("unavailable"); };
    const { result } = await setup();
    await act(async () => result.current.send("first"));
    await waitFor(() => expect(result.current.live.outcome).toBe("error"));
    api.stream = async function* () { yield ev.meta(); yield ev.delta("ok"); yield ev.done(); };
    await act(async () => result.current.send("second"));
    await waitFor(() => expect(cached()).toHaveLength(2));
    expect(cached()[0].content).toBe("second");
  });
});

describe("useAiChat — regenerate", () => {
  const seed = () => {
    api.history = [
      { id: "u1", role: "user", content: "q", created_at: "t" },
      { id: "a1", role: "ai", content: "old", created_at: "t" },
    ];
  };

  it("replaces only the last answer once the new one is saved", async () => {
    seed();
    const { result } = await setup();
    await act(async () => result.current.regenerate());
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(api.calls).toEqual([{ regenerate: true, question: undefined }]);
    expect(cached().map((m) => m.content)).toEqual(["q", "Hello"]);
    expect(cached()[1].id).not.toBe("a1"); // regeneration replaces the old row
  });

  it("keeps the old answer if regeneration fails or is stopped", async () => {
    seed();
    api.stream = async function* () { throw new AiRequestError("timeout"); };
    const { result } = await setup();
    await act(async () => result.current.regenerate());
    await waitFor(() => expect(result.current.live.outcome).toBe("error"));
    expect(cached().map((m) => m.content)).toEqual(["q", "old"]);
  });
});

describe("useAiChat — document switching", () => {
  it("aborts the previous document request and clears live state and feedback when documentId changes", async () => {
    let currentDocument = DOC;
    let activeSignal: AbortSignal | undefined;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    api.stream = async function* (args) {
      activeSignal = args.signal;
      yield ev.meta();
      yield ev.delta("document one answer");
      await gate;
      yield ev.done();
    };

    const hook = renderHook(() => useAiChat(currentDocument), { wrapper });
    await waitFor(() => expect(hook.result.current.history.isSuccess).toBe(true));
    act(() => {
      hook.result.current.setFeedback("answer-1", "up");
      hook.result.current.send("question for document one");
    });
    await waitFor(() => expect(hook.result.current.live.answer).toBe("document one answer"));

    currentDocument = "doc-2";
    hook.rerender();
    await waitFor(() => expect(activeSignal?.aborted).toBe(true));
    await waitFor(() => expect(hook.result.current.live.answer).toBe(""));
    expect(hook.result.current.feedback).toEqual({});
    await waitFor(() => expect(hook.result.current.history.isSuccess).toBe(true));
    expect(hook.result.current.history.data).toEqual([]);
    release();
  });
});

describe("useAiChat — non-streaming fallback", () => {
  it("uses the JSON endpoint when the response has no readable body", async () => {
    api.stream = async function* () { throw new AiRequestError("no_stream"); };
    api.ask.mockResolvedValue({ answer: "From JSON", retrieval: "used", persisted: true, sources: [1], unsupportedPages: [] });
    const { result } = await setup();
    await act(async () => result.current.send("q"));
    await waitFor(() => expect(cached()).toHaveLength(2));
    expect(cached()[1].content).toBe("From JSON");
    expect(api.ask).toHaveBeenCalledTimes(1);
  });
});

describe("useAiChat — feedback", () => {
  it("toggles per message in session state only (no API call, nothing persisted)", async () => {
    const { result } = await setup();
    act(() => result.current.setFeedback("m1", "up"));
    expect(result.current.feedback).toEqual({ m1: "up" });
    act(() => result.current.setFeedback("m1", "down"));
    expect(result.current.feedback).toEqual({ m1: "down" });
    act(() => result.current.setFeedback("m1", "down"));
    expect(result.current.feedback).toEqual({});
    expect(api.calls).toHaveLength(0);
    expect(api.ask).not.toHaveBeenCalled();
  });

  it("resetSession clears feedback and live state", async () => {
    const { result } = await setup();
    act(() => result.current.setFeedback("m1", "up"));
    act(() => result.current.resetSession());
    expect(result.current.feedback).toEqual({});
  });
});
