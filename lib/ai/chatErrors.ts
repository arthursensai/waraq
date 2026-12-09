import { LlmProviderError } from "./llm";

export type ChatErrorCode = "rate_limited" | "timeout" | "unavailable" | "cancelled";

/** Maps provider failures to a small, client-safe vocabulary (no provider names, keys or bodies). */
export const toChatErrorCode = (err: unknown): ChatErrorCode => {
  if (err instanceof LlmProviderError) {
    if (err.kind === "rate_limit") return "rate_limited";
    if (err.kind === "timeout") return "timeout";
    if (err.kind === "aborted") return "cancelled";
  }
  return "unavailable";
};

export const chatErrorStatus = (code: ChatErrorCode) =>
  code === "rate_limited" ? 429 : code === "timeout" ? 504 : code === "cancelled" ? 499 : 502;
