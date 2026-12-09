// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  generateWithFallback,
  getFallbackOptions,
  getProviderChain,
  streamWithFallback,
  LlmProviderError,
  type LlmProvider,
  type LlmRequest,
} from "./index";
import { OpenAiCompatibleProvider } from "./openaiCompatible";

const REQ: LlmRequest = { messages: [{ role: "user", content: "hi" }] };
const OPTS = { timeoutMs: 1_000 };

const fake = (
  name: string,
  impl: {
    generate?: (r: LlmRequest) => Promise<string>;
    stream?: (r: LlmRequest) => AsyncGenerator<string, void, void>;
  },
): LlmProvider => ({
  name,
  generate: impl.generate ?? (async () => "ok"),
  stream: impl.stream ?? (async function* () { yield "ok"; }),
});

const collect = async (g: AsyncGenerator<string>) => {
  const out: string[] = [];
  for await (const d of g) out.push(d);
  return out;
};

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("provider selection", () => {
  const names = (env: Record<string, string | undefined>) =>
    getProviderChain(env).length;

  it("defaults to Gemini only", () => {
    expect(names({ GEMINI_API_KEY: "k" })).toBe(1);
    const p = getProviderChain({ GEMINI_API_KEY: "k" })[0]();
    expect(p.name).toBe("gemini");
  });

  it("honours LLM_PROVIDER and ordered, de-duplicated fallbacks", () => {
    const env = {
      LLM_PROVIDER: "groq",
      LLM_FALLBACK_PROVIDERS: "gemini, groq ,gemini",
      GROQ_API_KEY: "g",
      GROQ_MODEL: "m",
      GEMINI_API_KEY: "k",
    };
    expect(getProviderChain(env).map((f) => f())).toHaveLength(2);
    expect(getProviderChain(env).map((f) => f().name)).toEqual(["groq", "gemini"]);
  });

  it("rejects an unknown primary provider", () => {
    expect(() => getProviderChain({ LLM_PROVIDER: "nope" })).toThrow(/Unsupported LLM_PROVIDER/);
  });

  it("skips an unknown fallback with a warning", () => {
    expect(names({ LLM_FALLBACK_PROVIDERS: "nope" })).toBe(1);
    expect(console.warn).toHaveBeenCalled();
  });

  it("requires explicit keys and models (no secrets or model defaults for Groq)", () => {
    expect(() => getProviderChain({ LLM_PROVIDER: "gemini" })[0]()).toThrow(/GEMINI_API_KEY/);
    expect(() => getProviderChain({ LLM_PROVIDER: "groq", GROQ_API_KEY: "g" })[0]()).toThrow(/GROQ_MODEL/);
  });

  it("keeps OpenRouter disabled unless explicitly enabled", () => {
    const env = { LLM_PROVIDER: "openrouter", OPENROUTER_API_KEY: "o", OPENROUTER_MODEL: "m" };
    expect(() => getProviderChain(env)[0]()).toThrow(/disabled/);
    expect(getProviderChain({ ...env, LLM_ENABLE_OPENROUTER: "true" })[0]().name).toBe("openrouter");
  });

  it("bounds the timeout setting", () => {
    expect(getFallbackOptions({}).timeoutMs).toBe(30_000);
    expect(getFallbackOptions({ LLM_TIMEOUT_MS: "5000" }).timeoutMs).toBe(5_000);
    expect(getFallbackOptions({ LLM_TIMEOUT_MS: "5" }).timeoutMs).toBe(30_000);
    expect(getFallbackOptions({ LLM_TIMEOUT_MS: "abc" }).timeoutMs).toBe(30_000);
  });
});

describe("generateWithFallback", () => {
  it("uses the primary when it works", async () => {
    const r = await generateWithFallback([() => fake("a", {}), () => fake("b", {})], REQ, OPTS);
    expect(r).toEqual({ text: "ok", provider: "a" });
  });

  it.each(["rate_limit", "upstream", "network", "bad_response", "auth"] as const)(
    "falls back after a %s error",
    async (kind) => {
      const bad = fake("a", { generate: async () => { throw new LlmProviderError(kind, "x", "a"); } });
      const r = await generateWithFallback([() => bad, () => fake("b", { generate: async () => "from b" })], REQ, OPTS);
      expect(r).toEqual({ text: "from b", provider: "b" });
    },
  );

  it("skips a provider that cannot be constructed (missing key)", async () => {
    const r = await generateWithFallback(
      [() => { throw new LlmProviderError("config", "no key", "a"); }, () => fake("b", {})],
      REQ, OPTS,
    );
    expect(r.provider).toBe("b");
  });

  it("throws the last error when every provider fails", async () => {
    const mk = (n: string, kind: "rate_limit" | "upstream") =>
      () => fake(n, { generate: async () => { throw new LlmProviderError(kind, "x", n); } });
    await expect(generateWithFallback([mk("a", "rate_limit"), mk("b", "upstream")], REQ, OPTS))
      .rejects.toMatchObject({ kind: "upstream", provider: "b" });
  });

  it("fails with a config error when the chain is empty", async () => {
    await expect(generateWithFallback([], REQ, OPTS)).rejects.toMatchObject({ kind: "config" });
  });

  it("times out a hanging provider and falls back", async () => {
    const hang = fake("a", {
      generate: (r) => new Promise((_, rej) => r.signal!.addEventListener("abort", () =>
        rej(new LlmProviderError("aborted", "x", "a")))),
    });
    const r = await generateWithFallback([() => hang, () => fake("b", {})], REQ, { timeoutMs: 20 });
    expect(r.provider).toBe("b");
  });

  it("reports a timeout when the only provider hangs", async () => {
    const hang = fake("a", {
      generate: (r) => new Promise((_, rej) => r.signal!.addEventListener("abort", () =>
        rej(new LlmProviderError("aborted", "x", "a")))),
    });
    await expect(generateWithFallback([() => hang], REQ, { timeoutMs: 20 }))
      .rejects.toMatchObject({ kind: "timeout" });
  });

  it("does not fall back when the caller cancels", async () => {
    const ctrl = new AbortController();
    const b = vi.fn(() => fake("b", {}));
    const a = fake("a", { generate: async () => { ctrl.abort(); throw new LlmProviderError("aborted", "x", "a"); } });
    await expect(generateWithFallback([() => a, b], { ...REQ, signal: ctrl.signal }, OPTS))
      .rejects.toMatchObject({ kind: "aborted" });
    expect(b).not.toHaveBeenCalled();
  });
});

describe("streamWithFallback", () => {
  it("streams deltas from the primary", async () => {
    const a = fake("a", { stream: async function* () { yield "he"; yield "llo"; } });
    expect(await collect(streamWithFallback([() => a], REQ, OPTS))).toEqual(["he", "llo"]);
  });

  it("falls back when the primary fails before any token", async () => {
    const a = fake("a", { stream: async function* () { throw new LlmProviderError("rate_limit", "x", "a", 429); } });
    const b = fake("b", { stream: async function* () { yield "B"; } });
    expect(await collect(streamWithFallback([() => a, () => b], REQ, OPTS))).toEqual(["B"]);
  });

  it("treats an empty stream as a failure and falls back", async () => {
    const a = fake("a", { stream: async function* () { /* nothing */ } });
    const b = fake("b", { stream: async function* () { yield "B"; } });
    expect(await collect(streamWithFallback([() => a, () => b], REQ, OPTS))).toEqual(["B"]);
  });

  it("does NOT switch provider after tokens were emitted; surfaces the interruption", async () => {
    const a = fake("a", { stream: async function* () { yield "partial"; throw new LlmProviderError("network", "x", "a"); } });
    const b = vi.fn(() => fake("b", {}));
    const got: string[] = [];
    await expect(async () => {
      for await (const d of streamWithFallback([() => a, b], REQ, OPTS)) got.push(d);
    }).rejects.toMatchObject({ kind: "network" });
    expect(got).toEqual(["partial"]);
    expect(b).not.toHaveBeenCalled();
  });

  it("times out silence between tokens", async () => {
    const a = fake("a", {
      stream: async function* (r) {
        yield "x";
        await new Promise((_, rej) => r.signal!.addEventListener("abort", () => rej(new LlmProviderError("aborted", "x", "a"))));
      },
    });
    await expect(collect(streamWithFallback([() => a], REQ, { timeoutMs: 20 })))
      .rejects.toMatchObject({ kind: "timeout" });
  });

  it("cancellation aborts the upstream request and is not retried", async () => {
    const ctrl = new AbortController();
    let upstreamAborted = false;
    const a = fake("a", {
      stream: async function* (r) {
        r.signal!.addEventListener("abort", () => { upstreamAborted = true; });
        yield "x";
        yield "never delivered";
      },
    });
    const b = vi.fn(() => fake("b", {}));
    const got: string[] = [];
    await expect(async () => {
      for await (const d of streamWithFallback([() => a, b], { ...REQ, signal: ctrl.signal }, OPTS)) {
        got.push(d);
        ctrl.abort(); // user pressed Stop
      }
    }).rejects.toMatchObject({ kind: "aborted" });
    expect(got).toEqual(["x"]);
    expect(upstreamAborted).toBe(true);
    expect(b).not.toHaveBeenCalled();
  });

  it("releases the upstream connection when the consumer stops early", async () => {
    let signal: AbortSignal | undefined;
    const a = fake("a", { stream: async function* (r) { signal = r.signal; yield "1"; yield "2"; } });
    for await (const _ of streamWithFallback([() => a], REQ, OPTS)) { void _; break; }
    expect(signal?.aborted).toBe(true);
  });
});

describe("OpenAiCompatibleProvider", () => {
  const make = (fetchImpl: typeof fetch, extra: Partial<ConstructorParameters<typeof OpenAiCompatibleProvider>[0]> = {}) =>
    new OpenAiCompatibleProvider({
      name: "groq", baseUrl: "https://x.test/v1", apiKey: "SECRET", model: "m", fetchImpl, ...extra,
    });
  const sse = (lines: string[]) =>
    new Response(new ReadableStream({
      start(c) { const e = new TextEncoder(); lines.forEach((l) => c.enqueue(e.encode(l))); c.close(); },
    }), { status: 200 });
  const delta = (t: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`;

  it("sends system + turns, auth header and model, never in the URL", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "answer" } }] })));
    const out = await make(f as unknown as typeof fetch, { extraBody: { provider: { data_collection: "deny" } } })
      .generate({ system: "sys", messages: [{ role: "user", content: "q" }] });
    expect(out).toBe("answer");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://x.test/v1/chat/completions");
    expect(url).not.toContain("SECRET");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer SECRET");
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("m");
    expect(body.stream).toBe(false);
    expect(body.messages).toEqual([{ role: "system", content: "sys" }, { role: "user", content: "q" }]);
    expect(body.provider).toEqual({ data_collection: "deny" });
  });

  it.each([[401, "auth"], [403, "auth"], [429, "rate_limit"], [504, "timeout"], [500, "upstream"]] as const)(
    "maps HTTP %i to %s without leaking the body", async (status, kind) => {
      const f = async () => new Response("secret prompt echo", { status });
      const err = await make(f as unknown as typeof fetch).generate(REQ).catch((e) => e);
      expect(err).toMatchObject({ kind, status });
      expect(err.message).not.toContain("secret prompt echo");
    });

  it("reports malformed or empty JSON as bad_response", async () => {
    for (const body of ["not json", JSON.stringify({ choices: [] }), JSON.stringify({ choices: [{ message: { content: "  " } }] })]) {
      const f = async () => new Response(body);
      await expect(make(f as unknown as typeof fetch).generate(REQ)).rejects.toMatchObject({ kind: "bad_response" });
    }
  });

  it("maps fetch failures to network and aborts to aborted", async () => {
    await expect(make((async () => { throw new TypeError("fail"); }) as unknown as typeof fetch).generate(REQ))
      .rejects.toMatchObject({ kind: "network" });
    const ctrl = new AbortController(); ctrl.abort();
    await expect(make((async () => { throw new DOMException("x", "AbortError"); }) as unknown as typeof fetch)
      .generate({ ...REQ, signal: ctrl.signal })).rejects.toMatchObject({ kind: "aborted" });
  });

  it("parses SSE deltas split across network chunks, comments and [DONE]", async () => {
    const full = delta("Hel") + ": OPENROUTER PROCESSING\n\n" + delta("lo") + "data: [DONE]\n\n";
    const mid = Math.floor(full.length / 2);
    const f = async () => sse([full.slice(0, mid), full.slice(mid)]);
    expect(await collect(make(f as unknown as typeof fetch).stream(REQ))).toEqual(["Hel", "lo"]);
  });

  it("reports malformed stream events and stream errors", async () => {
    await expect(collect(make((async () => sse(["data: {oops\n\n"])) as unknown as typeof fetch).stream(REQ)))
      .rejects.toMatchObject({ kind: "bad_response" });
    await expect(collect(make((async () => sse(['data: {"error":{"message":"x"}}\n\n'])) as unknown as typeof fetch).stream(REQ)))
      .rejects.toMatchObject({ kind: "upstream" });
  });

  it("reports a connection drop mid-stream as network", async () => {
    const f = async () => new Response(new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode(delta("a"))); },
      pull() { throw new Error("socket closed"); },
    }));
    const got: string[] = [];
    await expect(async () => { for await (const d of make(f as unknown as typeof fetch).stream(REQ)) got.push(d); })
      .rejects.toMatchObject({ kind: "network" });
    expect(got).toEqual(["a"]);
  });
});
