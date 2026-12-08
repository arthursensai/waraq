import {
  LlmProviderError,
  type LlmProvider,
  type LlmRequest,
} from "./types";

export type OpenAiCompatibleOptions = {
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Extra JSON body fields (e.g. OpenRouter's provider data-collection policy). */
  extraBody?: Record<string, unknown>;
  extraHeaders?: Record<string, string>;
  fetchImpl?: typeof fetch;
};

const statusToKind = (status: number) => {
  if (status === 401 || status === 403) return "auth" as const;
  if (status === 429) return "rate_limit" as const;
  if (status === 408 || status === 504) return "timeout" as const;
  return "upstream" as const;
};

const isAbort = (err: unknown) =>
  err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");

/**
 * Minimal client for any OpenAI-compatible /chat/completions endpoint
 * (Groq, OpenRouter). Uses plain fetch: no extra dependency.
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly name: string;
  private readonly o: OpenAiCompatibleOptions;

  constructor(options: OpenAiCompatibleOptions) {
    this.o = options;
    this.name = options.name;
  }

  private body(req: LlmRequest, stream: boolean) {
    const messages = [
      ...(req.system ? [{ role: "system", content: req.system }] : []),
      ...req.messages.map((m) => ({ role: m.role, content: m.content })),
    ];
    return JSON.stringify({
      ...this.o.extraBody,
      model: this.o.model,
      messages,
      stream,
    });
  }

  private async request(req: LlmRequest, stream: boolean): Promise<Response> {
    const doFetch = this.o.fetchImpl ?? fetch;
    let res: Response;
    try {
      res = await doFetch(`${this.o.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.o.apiKey}`,
          ...this.o.extraHeaders,
        },
        body: this.body(req, stream),
        signal: req.signal,
      });
    } catch (err) {
      if (isAbort(err) || req.signal?.aborted) {
        throw new LlmProviderError("aborted", "Request aborted", this.name);
      }
      throw new LlmProviderError("network", "Could not reach the provider", this.name);
    }
    if (!res.ok) {
      // The error body is intentionally not read into the message.
      await res.body?.cancel().catch(() => {});
      throw new LlmProviderError(
        statusToKind(res.status),
        `Provider returned HTTP ${res.status}`,
        this.name,
        res.status,
      );
    }
    return res;
  }

  async generate(req: LlmRequest): Promise<string> {
    const res = await this.request(req, false);
    let json: unknown;
    try {
      json = await res.json();
    } catch (err) {
      if (isAbort(err) || req.signal?.aborted) {
        throw new LlmProviderError("aborted", "Request aborted", this.name);
      }
      throw new LlmProviderError("bad_response", "Provider returned invalid JSON", this.name);
    }
    const content = (json as { choices?: { message?: { content?: unknown } }[] })
      ?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new LlmProviderError("bad_response", "Provider returned no text", this.name);
    }
    return content;
  }

  async *stream(req: LlmRequest): AsyncGenerator<string, void, void> {
    const res = await this.request(req, true);
    if (!res.body) {
      throw new LlmProviderError("bad_response", "Provider returned no stream", this.name);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await reader.read();
        } catch (err) {
          if (isAbort(err) || req.signal?.aborted) {
            throw new LlmProviderError("aborted", "Request aborted", this.name);
          }
          throw new LlmProviderError("network", "Stream interrupted", this.name);
        }
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const delta = this.parseLine(line);
          if (delta === null) return; // [DONE]
          if (delta) yield delta;
        }
      }
      // A final line without trailing newline.
      const tail = this.parseLine(buffer);
      if (tail) yield tail;
    } finally {
      await reader.cancel().catch(() => {});
    }
  }

  /** Returns the text delta, "" to skip the line, or null at [DONE]. */
  private parseLine(rawLine: string): string | null {
    const line = rawLine.trim();
    // Blank lines and SSE comments (": OPENROUTER PROCESSING") carry no data.
    if (!line || line.startsWith(":") || !line.startsWith("data:")) return "";
    const data = line.slice(5).trim();
    if (data === "[DONE]") return null;
    let json: {
      error?: unknown;
      choices?: { delta?: { content?: unknown } }[];
    };
    try {
      json = JSON.parse(data);
    } catch {
      throw new LlmProviderError("bad_response", "Malformed stream event", this.name);
    }
    if (json.error) {
      throw new LlmProviderError("upstream", "Provider reported a stream error", this.name);
    }
    const content = json.choices?.[0]?.delta?.content;
    return typeof content === "string" ? content : "";
  }
}
