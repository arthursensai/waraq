/**
 * Provider-independent embedding contract. Documents and questions MUST be
 * embedded with the same provider/model/dimensions; `embeddingVersion()` is
 * the single string used to tag stored vectors and to filter retrieval.
 */
export interface EmbeddingProvider {
  readonly provider: string;
  readonly model: string;
  readonly dimensions: number;

  /** Returns exactly one validated vector per input text, in input order. */
  embedTexts(texts: string[], options?: EmbedOptions): Promise<number[][]>;
}

export type EmbedOptions = {
  /**
   * Absolute epoch-ms deadline. The provider must not start a request or a
   * retry sleep that cannot finish before it, and must clamp request
   * timeouts to it, so a serverless time budget is never exceeded. Hitting
   * the deadline throws EmbeddingDeadlineError (not a provider failure).
   */
  deadlineAt?: number;
};

export type EmbeddingErrorKind =
  | "config" // credentials / provider selection missing or invalid
  | "auth" // provider rejected the credentials (401/403)
  | "rate_limit" // 429 or provider quota exhausted
  | "transient" // network failure, timeout, 5xx
  | "invalid_response" // 2xx but payload is not what we expect
  | "input"; // request rejected because of the input itself (4xx)

/**
 * Raised for every embedding-provider failure so callers can tell provider
 * problems apart from database problems and decide whether to retry.
 */
export class EmbeddingProviderError extends Error {
  readonly kind: EmbeddingErrorKind;
  readonly status?: number;
  /** Seconds the provider asked us to wait (Retry-After), if any. */
  readonly retryAfterSeconds?: number;

  constructor(
    kind: EmbeddingErrorKind,
    message: string,
    options: { status?: number; retryAfterSeconds?: number } = {},
  ) {
    super(message);
    this.name = "EmbeddingProviderError";
    this.kind = kind;
    this.status = options.status;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }

  /** True when waiting and trying again can plausibly succeed. */
  get isRetryable(): boolean {
    return (
      this.kind === "rate_limit" ||
      this.kind === "transient" ||
      this.kind === "invalid_response"
    );
  }
}

/** The caller's time budget ran out. Not an outage: save progress and stop. */
export class EmbeddingDeadlineError extends EmbeddingProviderError {
  constructor() {
    super("transient", "Embedding time budget exhausted for this run.");
    this.name = "EmbeddingDeadlineError";
  }
}

export const embeddingVersion = (p: EmbeddingProvider, schemeVersion: string) =>
  `${p.provider}:${p.model}:${p.dimensions}:${schemeVersion}`;

/** pgvector text input format, e.g. "[0.1,0.2]". */
export const toVectorLiteral = (v: number[]): string => `[${v.join(",")}]`;
