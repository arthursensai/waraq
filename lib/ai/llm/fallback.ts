import {
  LlmProviderError,
  isFallbackable,
  type LlmProvider,
  type LlmRequest,
} from "./types";

/** Providers are built lazily so a missing key on a fallback never breaks the primary. */
export type ProviderFactory = () => LlmProvider;

export type FallbackOptions = {
  /** generate(): total time allowed per provider. stream(): max silence (first token or between tokens). */
  timeoutMs: number;
};

const normalize = (err: unknown, provider?: string): LlmProviderError => {
  if (err instanceof LlmProviderError) return err;
  if (err instanceof Error && err.name === "AbortError") {
    return new LlmProviderError("aborted", "Request aborted", provider);
  }
  return new LlmProviderError("upstream", "Unexpected provider failure", provider);
};

const warn = (err: LlmProviderError) =>
  // Names, kinds and HTTP status only: never prompts, answers or keys.
  console.warn(
    `[llm] provider "${err.provider ?? "unknown"}" failed (${err.kind}${err.status ? ` ${err.status}` : ""}); trying next`,
  );

const cancelled = () => new LlmProviderError("aborted", "Request aborted");

const link = (outer: AbortSignal | undefined, inner: AbortSignal) =>
  outer ? AbortSignal.any([outer, inner]) : inner;

export async function generateWithFallback(
  chain: ProviderFactory[],
  req: LlmRequest,
  opts: FallbackOptions,
): Promise<{ text: string; provider: string }> {
  let last: LlmProviderError | undefined;
  for (const make of chain) {
    if (req.signal?.aborted) throw cancelled();
    let provider: LlmProvider;
    try {
      provider = make();
    } catch (e) {
      last = normalize(e);
      warn(last);
      continue;
    }
    const attempt = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      attempt.abort();
    }, opts.timeoutMs);
    try {
      const text = await provider.generate({ ...req, signal: link(req.signal, attempt.signal) });
      return { text, provider: provider.name };
    } catch (e) {
      if (req.signal?.aborted) throw cancelled();
      let err = normalize(e, provider.name);
      if (err.kind === "aborted" && timedOut) {
        err = new LlmProviderError("timeout", "Provider timed out", provider.name);
      }
      if (!isFallbackable(err)) throw err;
      last = err;
      warn(err);
    } finally {
      clearTimeout(timer);
    }
  }
  throw last ?? new LlmProviderError("config", "No LLM provider is configured");
}

/**
 * Streams from the first provider that produces output. A fallback is only
 * possible BEFORE the first token is emitted; once text has reached the caller,
 * a failure is surfaced as an error so a half-written answer is never
 * silently continued by a different model.
 */
export async function* streamWithFallback(
  chain: ProviderFactory[],
  req: LlmRequest,
  opts: FallbackOptions,
): AsyncGenerator<string, void, void> {
  let last: LlmProviderError | undefined;
  for (const make of chain) {
    if (req.signal?.aborted) throw cancelled();
    let provider: LlmProvider;
    try {
      provider = make();
    } catch (e) {
      last = normalize(e);
      warn(last);
      continue;
    }
    const attempt = new AbortController();
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        attempt.abort();
      }, opts.timeoutMs);
    };
    let emitted = 0;
    try {
      arm();
      for await (const delta of provider.stream({ ...req, signal: link(req.signal, attempt.signal) })) {
        if (!delta) continue;
        emitted += delta.length;
        // Don't count the consumer's own slowness against the provider.
        clearTimeout(timer);
        yield delta;
        // The caller may have cancelled while it was handling this token.
        if (req.signal?.aborted) throw cancelled();
        arm();
      }
      if (emitted === 0) {
        throw new LlmProviderError("bad_response", "Provider returned no text", provider.name);
      }
      return;
    } catch (e) {
      if (req.signal?.aborted) throw cancelled();
      let err = normalize(e, provider.name);
      if (err.kind === "aborted" && timedOut) {
        err = new LlmProviderError("timeout", "Provider timed out", provider.name);
      }
      if (emitted > 0 || !isFallbackable(err)) throw err;
      last = err;
      warn(err);
    } finally {
      clearTimeout(timer);
      attempt.abort(); // release the upstream connection if the consumer stopped early
    }
  }
  throw last ?? new LlmProviderError("config", "No LLM provider is configured");
}
