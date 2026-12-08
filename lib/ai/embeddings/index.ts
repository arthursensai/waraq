import { CloudflareBGEProvider } from "./cloudflare";
import {
  EmbeddingProvider,
  EmbeddingProviderError,
  embeddingVersion,
} from "./types";

export * from "./types";
export { CloudflareBGEProvider } from "./cloudflare";

/**
 * Bump when the chunking scheme changes in a way that makes old chunks
 * incomparable (it is part of the stored embedding version).
 */
export const CHUNKING_SCHEME_VERSION = "c1";

/**
 * Resolves the configured provider. There is deliberately NO default and NO
 * fallback: a missing or unknown EMBEDDING_PROVIDER is a hard configuration
 * error, so vectors from different providers can never be mixed silently.
 */
export const getEmbeddingProvider = (): EmbeddingProvider => {
  const name = process.env.EMBEDDING_PROVIDER?.trim().toLowerCase();
  switch (name) {
    case "cloudflare":
      return new CloudflareBGEProvider();
    case undefined:
    case "":
      throw new EmbeddingProviderError(
        "config",
        "EMBEDDING_PROVIDER is not set (expected 'cloudflare').",
      );
    default:
      throw new EmbeddingProviderError(
        "config",
        `Unsupported EMBEDDING_PROVIDER '${name}' (expected 'cloudflare').`,
      );
  }
};

export const currentEmbeddingVersion = (p: EmbeddingProvider) =>
  embeddingVersion(p, CHUNKING_SCHEME_VERSION);
