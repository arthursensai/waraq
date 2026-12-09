export type LlmRole = "user" | "assistant";

export type LlmMessage = { role: LlmRole; content: string };

export type LlmRequest = {
  /** System / developer instructions. Kept separate from the conversation. */
  system?: string;
  /** Conversation turns, oldest first. Must contain at least one message. */
  messages: LlmMessage[];
  /** Cancels the upstream request (client Stop button, request timeout). */
  signal?: AbortSignal;
};

/**
 * A text-generation backend. Embeddings are deliberately NOT part of this
 * interface: they live in `lib/ai/embeddings` and are never mixed with
 * answer generation.
 */
export interface LlmProvider {
  readonly name: string;
  generate(req: LlmRequest): Promise<string>;
  /** Yields text deltas. Throws LlmProviderError on failure. */
  stream(req: LlmRequest): AsyncGenerator<string, void, void>;
}

export type LlmErrorKind =
  | "config" // missing key / model / unknown provider
  | "auth" // provider rejected our credentials
  | "rate_limit" // quota or rate limit (HTTP 429)
  | "timeout" // no response / no tokens within the allowed time
  | "network" // could not reach the provider
  | "upstream" // provider 5xx or other non-retryable HTTP error
  | "bad_response" // malformed or empty provider output
  | "aborted"; // the caller cancelled; never retried on another provider

/**
 * Errors never carry provider response bodies, prompts or keys, so they are
 * safe to log.
 */
export class LlmProviderError extends Error {
  constructor(
    readonly kind: LlmErrorKind,
    message: string,
    readonly provider?: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "LlmProviderError";
  }
}

/** Only a deliberate cancellation must not be retried on another provider. */
export const isFallbackable = (err: LlmProviderError) => err.kind !== "aborted";
