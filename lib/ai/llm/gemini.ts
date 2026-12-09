import { GoogleGenAI } from "@google/genai";
import {
  LlmProviderError,
  type LlmProvider,
  type LlmRequest,
} from "./types";

export const DEFAULT_GEMINI_MODEL = "gemini-3.6-flash";

type GeminiOptions = { apiKey: string; model: string };

const toContents = (req: LlmRequest) =>
  req.messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

const mapError = (err: unknown, req: LlmRequest): LlmProviderError => {
  if (err instanceof LlmProviderError) return err;
  if (
    req.signal?.aborted ||
    (err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError"))
  ) {
    return new LlmProviderError("aborted", "Request aborted", "gemini");
  }
  const status = (err as { status?: unknown })?.status;
  if (typeof status === "number") {
    const kind =
      status === 401 || status === 403
        ? "auth"
        : status === 429
          ? "rate_limit"
          : status === 408 || status === 504
            ? "timeout"
            : "upstream";
    return new LlmProviderError(kind, `Gemini returned HTTP ${status}`, "gemini", status);
  }
  return new LlmProviderError("network", "Could not reach Gemini", "gemini");
};

export class GeminiProvider implements LlmProvider {
  readonly name = "gemini";
  private client?: GoogleGenAI;

  constructor(private readonly o: GeminiOptions) {}

  private ai() {
    return (this.client ??= new GoogleGenAI({ apiKey: this.o.apiKey }));
  }

  private config(req: LlmRequest) {
    return { systemInstruction: req.system, abortSignal: req.signal };
  }

  async generate(req: LlmRequest): Promise<string> {
    try {
      const response = await this.ai().models.generateContent({
        model: this.o.model,
        contents: toContents(req),
        config: this.config(req),
      });
      const text = response.text;
      if (!text || !text.trim()) {
        throw new LlmProviderError("bad_response", "Gemini returned no text", "gemini");
      }
      return text;
    } catch (err) {
      throw mapError(err, req);
    }
  }

  async *stream(req: LlmRequest): AsyncGenerator<string, void, void> {
    try {
      const chunks = await this.ai().models.generateContentStream({
        model: this.o.model,
        contents: toContents(req),
        config: this.config(req),
      });
      for await (const chunk of chunks) {
        const text = chunk.text;
        if (text) yield text;
      }
    } catch (err) {
      throw mapError(err, req);
    }
  }
}
