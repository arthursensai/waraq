import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ChatStreamEvent } from "../lib/stream";

const api = vi.hoisted(() => ({
  history: [] as { id: string; role: "user" | "ai"; content: string; created_at: string }[],
  stream: null as unknown as (a: { signal?: AbortSignal; regenerate?: boolean; question?: string }) => AsyncGenerator<ChatStreamEvent>,
  calls: [] as { regenerate?: boolean; question?: string }[],
  cleared: 0,
  rag: "ready",
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../aiApi", async () => {
  const actual = await vi.importActual<typeof import("../aiApi")>("../aiApi");
  return {
    ...actual,
    fetchChatHistory: async () => api.history,
    fetchDocumentRagStatus: async () => api.rag,
    clearChatHistory: async (id: string) => { api.cleared++; return id; },
    streamAi: (a: { signal?: AbortSignal; regenerate?: boolean; question?: string }) => {
      api.calls.push({ regenerate: a.regenerate, question: a.question });
      return api.stream(a);
    },
  };
});

import AiChat from "./aiChat";
import { AiRequestError } from "../aiApi";

const ev = {
  status: { type: "status", phase: "retrieving" } as ChatStreamEvent,
  meta: (r = "used") => ({ type: "meta", retrieval: r, phase: "generating" }) as ChatStreamEvent,
  delta: (text: string) => ({ type: "delta", text }) as ChatStreamEvent,
  done: (persisted = true, sources: number[] = [4, 5], unsupportedPages: number[] = []) =>
    ({ type: "done", persisted, sources, unsupportedPages }) as ChatStreamEvent,
};

const renderChat = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AiChat documentId="doc-1" />
    </QueryClientProvider>,
  );
};

const box = () => screen.getByRole("textbox", { name: "Your question" });

beforeEach(() => {
  api.history = [];
  api.calls = [];
  api.cleared = 0;
  api.rag = "ready";
  api.stream = async function* () {
    yield ev.status; yield ev.meta(); yield ev.delta("**Bold** answer (p. 4)"); yield ev.done();
  };
  Element.prototype.scrollTo = vi.fn();
});
afterEach(cleanup);

describe("AiChat — empty state and composer", () => {
  it("shows suggested questions; clicking one sends it", async () => {
    renderChat();
    const suggestion = await screen.findByRole("button", { name: "What is this document about?" });
    await userEvent.click(suggestion);
    await waitFor(() => expect(api.calls).toEqual([{ regenerate: false, question: "What is this document about?" }]));
  });

  it("Enter sends, Shift+Enter adds a newline, and the box clears after sending", async () => {
    renderChat();
    await screen.findByText("Ask this document anything");
    await userEvent.type(box(), "line one{Shift>}{Enter}{/Shift}line two");
    expect(box()).toHaveValue("line one\nline two");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(api.calls[0].question).toBe("line one\nline two"));
    expect(box()).toHaveValue("");
  });

  it("does not send while an IME composition is in progress", async () => {
    renderChat();
    await screen.findByText("Ask this document anything");
    const t = box();
    await userEvent.type(t, "مرحبا");
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    Object.defineProperty(enter, "isComposing", { value: true });
    t.dispatchEvent(enter);
    expect(api.calls).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Send message" })).toBeEnabled();
  });

  it("disables Send for blank input", async () => {
    renderChat();
    await screen.findByText("Ask this document anything");
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
    await userEvent.type(box(), "   ");
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
  });
});

describe("AiChat — answers", () => {
  it("renders the streamed answer as Markdown (no raw asterisks) with retrieved pages", async () => {
    renderChat();
    await screen.findByText("Ask this document anything");
    await userEvent.type(box(), "What?{Enter}");
    expect(await screen.findByText("Bold", { selector: "strong" })).toBeInTheDocument();
    expect(screen.queryByText(/\*\*Bold\*\*/)).toBeNull();
    expect(await screen.findByText(/Retrieved passages: pp\. 4–5/)).toBeInTheDocument();
  });

  it("flags page references that were not in the retrieved passages", async () => {
    api.stream = async function* () { yield ev.meta(); yield ev.delta("See p. 99"); yield ev.done(true, [4], [99]); };
    renderChat();
    await screen.findByText("Ask this document anything");
    await userEvent.type(box(), "q{Enter}");
    expect(await screen.findByText(/p\. 99, which was not in the retrieved passages/)).toBeInTheDocument();
  });

  it("states plainly when the answer is not based on the document text", async () => {
    api.stream = async function* () { yield ev.meta("no_matches"); yield ev.delta("General answer"); yield ev.done(true, []); };
    renderChat();
    await screen.findByText("Ask this document anything");
    await userEvent.type(box(), "q{Enter}");
    expect(await screen.findByText(/No passages in the document matched this question/)).toBeInTheDocument();
    expect(screen.queryByText(/Retrieved passages/)).toBeNull();
  });

  it("shows the typing indicator with the real phase, then Stop while generating", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    api.stream = async function* () { yield ev.status; await gate; yield ev.meta(); yield ev.delta("hi"); await gate; yield ev.done(); };
    renderChat();
    await screen.findByText("Ask this document anything");
    await userEvent.type(box(), "q{Enter}");
    expect(await screen.findByText("Searching the document…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop generating" })).toBeInTheDocument();
    release();
    await screen.findByRole("button", { name: "Send message" });
  });
});

describe("AiChat — Stop, errors and retry", () => {
  it("Stop (button or Esc) aborts, keeps the partial text and says it isn't saved", async () => {
    let signal: AbortSignal | undefined;
    api.stream = async function* (a) {
      signal = a.signal;
      yield ev.meta(); yield ev.delta("Partial text");
      await new Promise((_, rej) => a.signal!.addEventListener("abort", () => rej(new DOMException("x", "AbortError"))));
    };
    renderChat();
    await screen.findByText("Ask this document anything");
    await userEvent.type(box(), "q{Enter}");
    await screen.findByText("Partial text");
    await userEvent.keyboard("{Escape}");
    expect(await screen.findByText(/Stopped\./)).toBeInTheDocument();
    expect(screen.getByText(/This partial answer isn't saved/)).toBeInTheDocument();
    expect(signal?.aborted).toBe(true);
    expect(screen.getByText("Partial text")).toBeInTheDocument();
  });

  it.each([
    ["rate_limited", /busy right now/],
    ["timeout", /took too long/],
    ["network", /Couldn't reach the server/],
    ["interrupted", /connection was interrupted/],
  ])("shows a friendly message for %s without technical details", async (code, text) => {
    api.stream = async function* () { throw new AiRequestError(code); };
    renderChat();
    await screen.findByText("Ask this document anything");
    await userEvent.type(box(), "q{Enter}");
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(text)).toBeInTheDocument();
    expect(alert.textContent).not.toMatch(/gemini|groq|openrouter|api key/i);
  });

  it("Try again resends the same question", async () => {
    api.stream = async function* () { throw new AiRequestError("network"); };
    renderChat();
    await screen.findByText("Ask this document anything");
    await userEvent.type(box(), "my question{Enter}");
    await screen.findByRole("alert");
    api.stream = async function* () { yield ev.meta(); yield ev.delta("ok"); yield ev.done(); };
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(api.calls.map((c) => c.question)).toEqual(["my question", "my question"]));
    expect(await screen.findByText("ok")).toBeInTheDocument();
  });

  it("notes when a completed answer could not be saved to history", async () => {
    api.stream = async function* () { yield ev.meta(); yield ev.delta("Answer"); yield ev.done(false); };
    renderChat();
    await screen.findByText("Ask this document anything");
    await userEvent.type(box(), "q{Enter}");
    expect(await screen.findByText(/couldn't be saved to your history/)).toBeInTheDocument();
  });
});

describe("AiChat — history and message actions", () => {
  const seed = () => {
    api.history = [
      { id: "u1", role: "user", content: "Earlier question", created_at: "1" },
      { id: "a1", role: "ai", content: "Earlier **answer**", created_at: "2" },
    ];
  };

  it("renders stored history; Regenerate exists only on the last answer", async () => {
    api.history = [...[
      { id: "u0", role: "user", content: "First", created_at: "0" },
      { id: "a0", role: "ai", content: "First answer", created_at: "0" },
    ], ...[
      { id: "u1", role: "user", content: "Second", created_at: "1" },
      { id: "a1", role: "ai", content: "Second answer", created_at: "2" },
    ]] as typeof api.history;
    renderChat();
    await screen.findByText("Second answer");
    expect(screen.getAllByRole("button", { name: "Regenerate answer" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Copy answer" })).toHaveLength(2);
  });

  it("Regenerate calls the server's regenerate path and replaces the answer", async () => {
    seed();
    api.stream = async function* () { yield ev.meta(); yield ev.delta("Fresh answer"); yield ev.done(); };
    renderChat();
    await screen.findByText("Earlier question");
    await userEvent.click(screen.getByRole("button", { name: "Regenerate answer" }));
    expect(await screen.findByText("Fresh answer")).toBeInTheDocument();
    expect(api.calls).toEqual([{ regenerate: true, question: undefined }]);
    expect(screen.queryByText(/Earlier/, { selector: "strong" })).toBeNull();
    expect(screen.getByText("Earlier question")).toBeInTheDocument();
  });

  it("shows an unsaved regenerated answer while preserving the previous saved answer", async () => {
    seed();
    api.stream = async function* () {
      yield ev.meta();
      yield ev.delta("New regenerated answer");
      yield ev.done(false);
    };
    renderChat();
    await screen.findByText("Earlier question");
    await userEvent.click(screen.getByRole("button", { name: "Regenerate answer" }));
    expect(await screen.findByText("New regenerated answer")).toBeInTheDocument();
    expect(screen.getByText("answer", { selector: "strong" }).closest("p")?.textContent).toBe("Earlier answer");
    expect(screen.getByText(/couldn't be saved/)).toBeInTheDocument();
  });

  it("Copy answer writes the raw answer text to the clipboard", async () => {
    seed();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderChat();
    await screen.findByText("Earlier question");
    await userEvent.click(screen.getByRole("button", { name: "Copy answer" }));
    expect(writeText).toHaveBeenCalledWith("Earlier **answer**");
    expect(await screen.findByRole("button", { name: "Answer copied" })).toBeInTheDocument();
  });

  it("feedback works, is toggleable, and clearly says it isn't saved", async () => {
    seed();
    renderChat();
    await screen.findByText("Earlier question");
    const up = screen.getByRole("button", { name: "Helpful" });
    await userEvent.click(up);
    expect(up).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/Feedback isn't saved/)).toBeInTheDocument();
    await userEvent.click(up);
    expect(up).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText(/Feedback isn't saved/)).toBeNull();
    expect(api.calls).toHaveLength(0);
  });

  it("clearing history empties the conversation and the session state", async () => {
    seed();
    renderChat();
    await screen.findByText("Earlier question");
    await userEvent.click(screen.getByRole("button", { name: "Clear chat history" }));
    await userEvent.click(await screen.findByRole("button", { name: "Clear" }));
    await waitFor(() => expect(api.cleared).toBe(1));
    expect(await screen.findByText("Ask this document anything")).toBeInTheDocument();
  });

  it("keeps the indexing banners", async () => {
    api.rag = "processing";
    renderChat();
    expect(await screen.findByText(/Indexing this document/)).toBeInTheDocument();
  });
});
