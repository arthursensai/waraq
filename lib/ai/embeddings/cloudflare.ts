import {
  EmbeddingDeadlineError,
  EmbeddingProvider,
  EmbeddingProviderError,
  EmbedOptions,
} from "./types";

export const CLOUDFLARE_BGE_M3_MODEL = "@cf/baai/bge-m3";
export const CLOUDFLARE_BGE_M3_DIMENSIONS = 1024;

// Conservative defaults. Cloudflare documents a 60k-token context window and
// a 3000 requests/minute limit for text embeddings but no maximum batch size,
// so batches stay small to keep each request fast and failures cheap to retry.
const DEFAULT_BATCH_SIZE = 16;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BASE_DELAY_MS = 500;
const DEFAULT_MAX_DELAY_MS = 8_000;
const DEFAULT_TIMEOUT_MS = 15_000;

export type CloudflareBGEOptions = {
  accountId?: string;
  apiToken?: string;
  batchSize?: number;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  timeoutMs?: number;
  /** Injectable for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
  /** Test seam; defaults to the Cloudflare API. */
  baseUrl?: string;
};

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export class CloudflareBGEProvider implements EmbeddingProvider {
  readonly provider = "cloudflare";
  readonly model = CLOUDFLARE_BGE_M3_MODEL;
  readonly dimensions = CLOUDFLARE_BGE_M3_DIMENSIONS;

  private readonly accountId: string;
  private readonly apiToken: string;
  private readonly batchSize: number;
  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly baseUrl: string;

  constructor(options: CloudflareBGEOptions = {}) {
    const accountId = (options.accountId ?? process.env.CLOUDFLARE_ACCOUNT_ID)?.trim();
    const apiToken = (options.apiToken ?? process.env.CLOUDFLARE_API_TOKEN)?.trim();

    const missing = [
      !accountId && "CLOUDFLARE_ACCOUNT_ID",
      !apiToken && "CLOUDFLARE_API_TOKEN",
    ].filter(Boolean);
    if (missing.length > 0) {
      throw new EmbeddingProviderError(
        "config",
        `Cloudflare embeddings are not configured: missing ${missing.join(" and ")}.`,
      );
    }

    this.accountId = accountId!;
    this.apiToken = apiToken!;
    this.batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
    this.maxDelayMs = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.sleep = options.sleep ?? defaultSleep;
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
    this.baseUrl = options.baseUrl ?? "https://api.cloudflare.com";
  }

  get endpoint(): string {
    return `${this.baseUrl}/client/v4/accounts/${encodeURIComponent(
      this.accountId,
    )}/ai/run/${this.model}`;
  }

  async embedTexts(texts: string[], options: EmbedOptions = {}): Promise<number[][]> {
    for (const t of texts) {
      if (typeof t !== "string" || t.trim().length === 0) {
        throw new EmbeddingProviderError(
          "input",
          "Cannot embed empty text.",
        );
      }
    }

    const results: number[][] = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      const batch = texts.slice(i, i + this.batchSize);
      results.push(...(await this.embedBatchWithRetry(batch, options.deadlineAt)));
    }
    return results;
  }

  private async embedBatchWithRetry(
    batch: string[],
    deadlineAt?: number,
  ): Promise<number[][]> {
    let lastError: EmbeddingProviderError | undefined;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        if (deadlineAt !== undefined && this.now() >= deadlineAt) {
          throw new EmbeddingDeadlineError();
        }
        return await this.embedBatchOnce(batch, deadlineAt);
      } catch (err) {
        if (err instanceof EmbeddingDeadlineError) throw err;
        const error =
          err instanceof EmbeddingProviderError
            ? err
            : new EmbeddingProviderError(
                "transient",
                `Embedding request failed: ${(err as Error)?.message ?? "unknown"}`,
              );
        lastError = error;
        if (!error.isRetryable || attempt === this.maxAttempts) throw error;
        const delay = this.backoffMs(attempt, error.retryAfterSeconds);
        if (deadlineAt !== undefined && this.now() + delay >= deadlineAt) {
          throw new EmbeddingDeadlineError();
        }
        await this.sleep(delay);
      }
    }
    // Unreachable, but keeps the type checker honest.
    throw lastError!;
  }

  /** Exponential backoff with full jitter, honouring Retry-After. */
  private backoffMs(attempt: number, retryAfterSeconds?: number): number {
    const exp = Math.min(this.maxDelayMs, this.baseDelayMs * 2 ** (attempt - 1));
    const jittered = Math.floor(this.random() * exp) + Math.floor(exp / 2);
    const floor = retryAfterSeconds ? retryAfterSeconds * 1000 : 0;
    return Math.min(Math.max(jittered, floor), this.maxDelayMs * 4);
  }

  private async embedBatchOnce(
    batch: string[],
    deadlineAt?: number,
  ): Promise<number[][]> {
    const timeoutMs =
      deadlineAt === undefined
        ? this.timeoutMs
        : Math.max(1, Math.min(this.timeoutMs, deadlineAt - this.now()));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const timedOut = () =>
      new EmbeddingProviderError(
        "transient",
        `Cloudflare request timed out after ${timeoutMs}ms.`,
      );

    // The timer covers the WHOLE exchange: connect, headers, and reading and
    // parsing the body (success or error). It is cleared only in `finally`,
    // after the body has been consumed, so a response that sends headers and
    // then stalls cannot hang the run.
    try {
      let response: Response;
      try {
        response = await this.fetchImpl(this.endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.apiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ text: batch }),
          signal: controller.signal,
        });
      } catch {
        if (controller.signal.aborted) throw timedOut();
        throw new EmbeddingProviderError(
          "transient",
          "Network error while calling Cloudflare Workers AI.",
        );
      }

      if (!response.ok) throw await this.errorFromResponse(response);

      let json: unknown;
      try {
        json = await response.json();
      } catch {
        if (controller.signal.aborted) throw timedOut();
        throw new EmbeddingProviderError(
          "invalid_response",
          "Cloudflare returned a non-JSON response.",
          { status: response.status },
        );
      }
      return this.parseAndValidate(json, batch.length);
    } catch (err) {
      if (controller.signal.aborted && !(err instanceof EmbeddingProviderError)) {
        throw timedOut();
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  private async errorFromResponse(
    response: Response,
  ): Promise<EmbeddingProviderError> {
    const status = response.status;
    // Never include request headers/body here; only Cloudflare's own message.
    let detail = "";
    try {
      const body = (await response.json()) as {
        errors?: { code?: number; message?: string }[];
      };
      detail = (body.errors ?? [])
        .map((e) => `${e.code ?? ""} ${e.message ?? ""}`.trim())
        .filter(Boolean)
        .join("; ");
    } catch {
      /* body not JSON */
    }
    const suffix = detail ? `: ${detail}` : "";
    const retryAfter = Number(response.headers.get("retry-after"));
    const retryAfterSeconds =
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined;

    if (status === 401 || status === 403) {
      return new EmbeddingProviderError(
        "auth",
        `Cloudflare rejected the credentials (HTTP ${status})${suffix}`,
        { status },
      );
    }
    if (status === 429) {
      return new EmbeddingProviderError(
        "rate_limit",
        `Cloudflare rate limit or quota reached (HTTP 429)${suffix}`,
        { status, retryAfterSeconds },
      );
    }
    if (status >= 500 || status === 408) {
      return new EmbeddingProviderError(
        "transient",
        `Cloudflare server error (HTTP ${status})${suffix}`,
        { status, retryAfterSeconds },
      );
    }
    return new EmbeddingProviderError(
      "input",
      `Cloudflare rejected the request (HTTP ${status})${suffix}`,
      { status },
    );
  }

  private parseAndValidate(json: unknown, expectedCount: number): number[][] {
    const invalid = (msg: string) =>
      new EmbeddingProviderError("invalid_response", msg);

    const body = json as {
      success?: boolean;
      result?: { data?: unknown; shape?: unknown };
    } | null;

    if (!body || typeof body !== "object" || body.success === false) {
      throw invalid("Cloudflare reported an unsuccessful result.");
    }
    const data = body.result?.data;
    if (!Array.isArray(data)) {
      throw invalid("Cloudflare response is missing result.data.");
    }
    if (data.length !== expectedCount) {
      throw invalid(
        `Expected ${expectedCount} embeddings but received ${data.length}.`,
      );
    }
    data.forEach((vec, i) => {
      if (!Array.isArray(vec) || vec.length !== this.dimensions) {
        throw invalid(
          `Embedding ${i} has ${Array.isArray(vec) ? vec.length : "no"} dimensions; expected ${this.dimensions}.`,
        );
      }
      if (!vec.every((n) => typeof n === "number" && Number.isFinite(n))) {
        throw invalid(`Embedding ${i} contains non-numeric values.`);
      }
    });
    return data as number[][];
  }
}
