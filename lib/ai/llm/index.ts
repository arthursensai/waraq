import { DEFAULT_GEMINI_MODEL, GeminiProvider } from "./gemini";
import { OpenAiCompatibleProvider } from "./openaiCompatible";
import {
  generateWithFallback,
  streamWithFallback,
  type FallbackOptions,
  type ProviderFactory,
} from "./fallback";
import { LlmProviderError, type LlmProvider, type LlmRequest } from "./types";

export * from "./types";
export { generateWithFallback, streamWithFallback } from "./fallback";

type Env = Record<string, string | undefined>;

export const KNOWN_PROVIDERS = ["gemini", "groq", "openrouter"] as const;
export type ProviderName = (typeof KNOWN_PROVIDERS)[number];

const DEFAULT_TIMEOUT_MS = 30_000;

const need = (env: Env, key: string, provider: string) => {
  const v = env[key]?.trim();
  if (!v) throw new LlmProviderError("config", `${key} is not set`, provider);
  return v;
};

/**
 * Builds one provider from environment variables. Models for Groq and
 * OpenRouter have no default on purpose: free-tier model availability changes
 * often, so the operator picks one explicitly.
 */
export const createProvider = (name: ProviderName, env: Env = process.env): LlmProvider => {
  switch (name) {
    case "gemini":
      return new GeminiProvider({
        apiKey: need(env, "GEMINI_API_KEY", name),
        model: env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
      });
    case "groq":
      return new OpenAiCompatibleProvider({
        name,
        baseUrl: "https://api.groq.com/openai/v1",
        apiKey: need(env, "GROQ_API_KEY", name),
        model: need(env, "GROQ_MODEL", name),
      });
    case "openrouter":
      // Disabled unless explicitly switched on: free OpenRouter endpoints may
      // log or train on prompts, which would include users' document excerpts.
      if (env.LLM_ENABLE_OPENROUTER !== "true") {
        throw new LlmProviderError(
          "config",
          "OpenRouter is disabled (set LLM_ENABLE_OPENROUTER=true to allow it)",
          name,
        );
      }
      return new OpenAiCompatibleProvider({
        name,
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: need(env, "OPENROUTER_API_KEY", name),
        model: need(env, "OPENROUTER_MODEL", name),
        // Ask OpenRouter to route only to endpoints that don't collect data.
        extraBody: { provider: { data_collection: "deny" } },
        extraHeaders: { "X-Title": "Waraq" },
      });
  }
};

const parseNames = (raw: string | undefined): string[] =>
  (raw ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

const isKnown = (n: string): n is ProviderName =>
  (KNOWN_PROVIDERS as readonly string[]).includes(n);

/**
 * LLM_PROVIDER (default "gemini") is tried first, then each entry of
 * LLM_FALLBACK_PROVIDERS (comma separated, default none). An unknown PRIMARY
 * is a hard configuration error; an unknown fallback is skipped with a warning.
 */
export const getProviderChain = (env: Env = process.env): ProviderFactory[] => {
  const primary = env.LLM_PROVIDER?.trim().toLowerCase() || "gemini";
  if (!isKnown(primary)) {
    throw new LlmProviderError(
      "config",
      `Unsupported LLM_PROVIDER '${primary}' (expected one of: ${KNOWN_PROVIDERS.join(", ")}).`,
    );
  }
  const names: ProviderName[] = [primary];
  for (const n of parseNames(env.LLM_FALLBACK_PROVIDERS)) {
    if (!isKnown(n)) {
      console.warn(`[llm] ignoring unknown fallback provider '${n}'`);
    } else if (!names.includes(n)) {
      names.push(n);
    }
  }
  return names.map((n) => () => createProvider(n, env));
};

export const getFallbackOptions = (env: Env = process.env): FallbackOptions => {
  const v = Number(env.LLM_TIMEOUT_MS);
  return {
    timeoutMs: Number.isFinite(v) && v >= 1_000 && v <= 120_000 ? v : DEFAULT_TIMEOUT_MS,
  };
};

export const generateChat = (req: LlmRequest) =>
  generateWithFallback(getProviderChain(), req, getFallbackOptions());

export const streamChat = (req: LlmRequest) =>
  streamWithFallback(getProviderChain(), req, getFallbackOptions());
