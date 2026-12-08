import { createHash } from "node:crypto";
import { chunkPages } from "@/lib/ai/chunk";
import {
  EmbeddingDeadlineError,
  EmbeddingProvider,
  EmbeddingProviderError,
  currentEmbeddingVersion,
} from "@/lib/ai/embeddings";
import { NotAPdfError } from "./pdfDownload";
import type { PageExtractor } from "./pdfExtractor";
import { sourceCachePathFor, type SourceCache } from "./sourceCache";
import type { ClaimedDocument, RagStore } from "./store";

export type { PageExtractor } from "./pdfExtractor";

export type Deps = {
  store: RagStore;
  provider: EmbeddingProvider;
  /** Fetches the source PDF from its origin (validated, deadline-bound). */
  download: (url: string, key: string | null, deadlineAt: number) => Promise<Uint8Array>;
  extract: PageExtractor;
  /** Durable cross-invocation copy of the PDF. Optional: without it every
   *  extraction run re-downloads from the origin. */
  cache?: SourceCache;
};

export type ProcessorConfig = {
  documentsPerRun: number;
  pagesPerRun: number;
  chunksPerRun: number;
  leaseSeconds: number;
  /**
   * Budget for WORK (download, parse, embed), measured from the run's start.
   * maxDuration is 60s. The time between this budget and the Supabase hard
   * deadline (55s, see boundedFetch.ts) is the persistence reserve for saving
   * state and releasing leases; past the hard deadline Supabase calls fail
   * immediately, so a chain of them cannot extend the run. The deadline is
   * passed into the downloader, extractor and provider, so none of them can
   * cross it.
   */
  timeBudgetMs: number;
  /**
   * The cache sweep (pure housekeeping) must be completely finished this long
   * after the run's start. Keep it below the Supabase hard deadline.
   */
  sweepDeadlineMs: number;
  /** Worst-case duration of ONE Storage/DB request (= the bounded-fetch op timeout). */
  requestBudgetMs: number;
  /** Strict cap on sequential per-folder Storage list requests per run. */
  sweepMaxFolderRequests: number;
  /** Consecutive non-provider failures before a document is marked failed. */
  maxDocumentFailures: number;
  /**
   * Epoch-ms the invocation really started at, when the caller knows it (the
   * route records it on arrival). Defaults to the moment processRagBatch is
   * entered. All budgets are measured from this instant.
   */
  startedAt?: number;
  now: () => number;
};

export const DEFAULT_CONFIG: ProcessorConfig = {
  documentsPerRun: 2,
  pagesPerRun: 200,
  chunksPerRun: 96,
  leaseSeconds: 120,
  timeBudgetMs: 35_000,
  sweepDeadlineMs: 52_000,
  requestBudgetMs: 6_000,
  sweepMaxFolderRequests: 8,
  maxDocumentFailures: 5,
  now: () => Date.now(),
};

/** How long an unreferenced cache object must exist before it may be swept. */
const SWEEP_MIN_AGE_MS = 15 * 60_000;
const SWEEP_LIST_LIMIT = 50;

export type DocumentResult = {
  documentId: string;
  status: "pending" | "extracting" | "embedding" | "ready" | "failed" | "retry_scheduled";
  detail?: string;
};

/** Chunks embedded and persisted per provider call (matches its batch size). */
const GROUP_SIZE = 16;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** 1m, 2m, 4m ... capped at 30m. Provider outages retry forever at the cap. */
export const retryDelayMs = (failures: number) =>
  Math.min(30 * 60_000, 60_000 * 2 ** Math.max(0, failures - 1));

/** Thrown for problems no retry can fix (e.g. a PDF with no text layer). */
export class PermanentDocumentError extends Error {}

type DocContext = { cachePath: string | null };

const processDocument = async (
  doc: ClaimedDocument,
  deps: Deps,
  cfg: ProcessorConfig,
  startedAt: number,
  ctx: DocContext,
): Promise<DocumentResult> => {
  const { store, provider, cache } = deps;
  const version = currentEmbeddingVersion(provider);
  const deadlineAt = startedAt + cfg.timeBudgetMs;
  let extracted = doc.extractedPages;

  // Phase 1: extraction. Persisted per page, so it is never repeated, and
  // the source PDF is fetched from its origin at most once (then reused from
  // the durable cache by later invocations).
  if (extracted < doc.totalPages) {
    if (!doc.fileUrl) throw new PermanentDocumentError("Document has no associated file");

    let bytes: Uint8Array | null = null;
    if (cache && ctx.cachePath) {
      try {
        bytes = await cache.get(ctx.cachePath);
      } catch {
        bytes = null; // unreadable cache is never fatal: use the origin
      }
      if (!bytes) {
        ctx.cachePath = null; // stale pointer; will be re-recorded below
      }
    }
    if (!bytes) {
      try {
        bytes = await deps.download(doc.fileUrl, doc.fileKey, deadlineAt);
      } catch (err) {
        if (err instanceof NotAPdfError) throw new PermanentDocumentError(err.message);
        throw err;
      }
      if (cache) {
        const path = sourceCachePathFor(doc.documentId);
        try {
          await cache.put(path, bytes);
          await store.setSourceCachePath(doc.documentId, version, path);
          ctx.cachePath = path;
        } catch (err) {
          // Degrade, do not fail: the next run just downloads again.
          console.error("process-rag: could not cache source PDF", err);
        }
      }
    }

    const to = Math.min(extracted + cfg.pagesPerRun, doc.totalPages);
    const { pages, pdfPageCount } = await deps.extract(bytes, extracted, to, deadlineAt);

    if (pdfPageCount < doc.totalPages) {
      throw new Error(
        `Page count mismatch: the PDF has ${pdfPageCount} pages but the document expects ${doc.totalPages}.`,
      );
    }
    if (pages.length === 0) throw new Error("PDF extraction returned no pages.");
    // Pages must be exactly extracted+1, extracted+2, ...: the cursor only
    // ever advances over pages that were actually returned and are saved.
    pages.forEach((p, k) => {
      if (p.pageNumber !== extracted + 1 + k) {
        throw new Error(
          `PDF extraction returned page ${p.pageNumber} where page ${extracted + 1 + k} was expected.`,
        );
      }
    });

    await store.savePages(doc.documentId, doc.userId, pages);
    extracted += pages.length; // may be < `to` if the deadline cut parsing short
    const finished = extracted >= doc.totalPages;

    if (finished && ctx.cachePath && cache) {
      try {
        await cache.remove([ctx.cachePath]);
        ctx.cachePath = null;
      } catch (err) {
        console.error("process-rag: could not remove cached PDF (will be swept)", err);
      }
    }
    await store.setState(doc.documentId, version, {
      status: finished ? "embedding" : "extracting",
      extractedPages: extracted,
      consecutiveFailures: 0,
      nextAttemptAt: new Date(cfg.now()),
      lastError: null,
      ...(finished && ctx.cachePath === null ? { sourceCachePath: null } : {}),
    });
    if (!finished) return { documentId: doc.documentId, status: "extracting" };
    if (cfg.now() >= deadlineAt) return { documentId: doc.documentId, status: "embedding" };
  }

  // Phase 2: deterministic chunking, then embed only what is missing.
  const pages = await store.loadPages(doc.documentId);
  const chunks = chunkPages(pages);
  if (chunks.length === 0) {
    throw new PermanentDocumentError(
      "No extractable text found (the PDF may be a scan without a text layer).",
    );
  }

  const done = await store.embeddedChunkIndexes(doc.documentId, version);
  const todo = chunks
    .filter((c) => !done.has(c.chunkIndex))
    .slice(0, cfg.chunksPerRun);
  // Embed and persist group by group so progress survives a mid-run stop.
  for (let i = 0; i < todo.length; i += GROUP_SIZE) {
    const group = todo.slice(i, i + GROUP_SIZE);
    if (cfg.now() >= deadlineAt) break;

    let vectors: number[][];
    try {
      vectors = await provider.embedTexts(
        group.map((c) => c.content),
        { deadlineAt },
      );
    } catch (err) {
      if (err instanceof EmbeddingDeadlineError) break; // budget, not failure
      throw err;
    }
    if (vectors.length !== group.length) {
      throw new EmbeddingProviderError(
        "invalid_response",
        `Provider returned ${vectors.length} vectors for ${group.length} chunks.`,
      );
    }
    const rows = group.map((c, j) => {
      if (vectors[j].length !== provider.dimensions) {
        throw new EmbeddingProviderError(
          "invalid_response",
          `Vector ${j} has ${vectors[j].length} dimensions; expected ${provider.dimensions}.`,
        );
      }
      return {
        documentId: doc.documentId,
        userId: doc.userId,
        embeddingVersion: version,
        embeddingProvider: provider.provider,
        embeddingModel: provider.model,
        embeddingDimensions: provider.dimensions,
        chunkIndex: c.chunkIndex,
        pageStart: c.pageStart,
        pageEnd: c.pageEnd,
        content: c.content,
        contentHash: sha256(c.content),
        tokenEstimate: c.tokenEstimate,
        embedding: vectors[j],
      };
    });
    await store.insertChunks(rows);
  }

  // The source of truth is the table, not our arithmetic: inserts ignore
  // rows that already exist, so recount instead of adding up batch sizes.
  const embedded = (await store.embeddedChunkIndexes(doc.documentId, version)).size;
  const complete = embedded >= chunks.length;
  await store.setState(doc.documentId, version, {
    status: complete ? "ready" : "embedding",
    extractedPages: extracted,
    chunkCount: chunks.length,
    embeddedChunks: embedded,
    consecutiveFailures: 0,
    nextAttemptAt: new Date(cfg.now()),
    lastError: null,
  });
  return { documentId: doc.documentId, status: complete ? "ready" : "embedding" };
};

/**
 * One cron tick. Never throws for per-document problems: each failure is
 * classified and persisted so the next tick can resume.
 *
 *  - provider config/auth/rate-limit/transient errors  -> keep the document
 *    queued and retry with backoff, indefinitely (an outage or a missing
 *    secret must never permanently fail a user's book);
 *  - PermanentDocumentError                             -> failed;
 *  - anything else (parse/DB errors, bad provider payloads) -> retry with
 *    backoff and fail only after maxDocumentFailures consecutive attempts.
 */
export const processRagBatch = async (
  deps: Deps,
  config: Partial<ProcessorConfig> = {},
): Promise<DocumentResult[]> => {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const startedAt = cfg.startedAt ?? cfg.now();
  const version = currentEmbeddingVersion(deps.provider);
  const claimed = await deps.store.claim(version, cfg.documentsPerRun, cfg.leaseSeconds);
  const results: DocumentResult[] = [];

  for (const doc of claimed) {
    if (results.length > 0 && cfg.now() - startedAt > cfg.timeBudgetMs) {
      break; // lease expires on its own; picked up next tick
    }
    const ctx: DocContext = { cachePath: doc.sourceCachePath };
    try {
      results.push(await processDocument(doc, deps, cfg, startedAt, ctx));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      try {
        results.push(await handleFailure(doc, err, message, ctx));
      } catch (persistError) {
        // Could not even record the failure (e.g. database unreachable).
        // The lease expires on its own and the document is retried; do not
        // abort the rest of the batch.
        console.error("process-rag: could not persist failure state", persistError);
        results.push({
          documentId: doc.documentId,
          status: "retry_scheduled",
          detail: `${message} (state not saved)`,
        });
      }
    }
  }
  await sweepSourceCache(deps, cfg, startedAt);
  return results;

  async function failDocument(
    doc: ClaimedDocument,
    failures: number,
    message: string,
    ctx: DocContext,
  ) {
    let cleared = false;
    if (deps.cache && ctx.cachePath) {
      try {
        await deps.cache.remove([ctx.cachePath]);
        cleared = true;
      } catch {
        /* left for the sweeper */
      }
    }
    await deps.store.setState(doc.documentId, version, {
      status: "failed",
      consecutiveFailures: failures,
      lastError: message,
      ...(cleared ? { sourceCachePath: null } : {}),
    });
  }

  async function handleFailure(
    doc: ClaimedDocument,
    err: unknown,
    message: string,
    ctx: DocContext,
  ): Promise<DocumentResult> {
    {
      const failures = doc.consecutiveFailures + 1;
      const backoff = new Date(cfg.now() + retryDelayMs(failures));

      if (err instanceof PermanentDocumentError) {
        await failDocument(doc, failures, message, ctx);
        return { documentId: doc.documentId, status: "failed", detail: message };
      }

      const providerOutage =
        err instanceof EmbeddingProviderError &&
        ["config", "auth", "rate_limit", "transient"].includes(err.kind);

      if (!providerOutage && failures >= cfg.maxDocumentFailures) {
        await failDocument(doc, failures, message, ctx);
        return { documentId: doc.documentId, status: "failed", detail: message };
      }

      await deps.store.setState(doc.documentId, version, {
        status: doc.status,
        consecutiveFailures: failures,
        nextAttemptAt: backoff,
        lastError: message,
      });
      return { documentId: doc.documentId, status: "retry_scheduled", detail: message };
    }
  }
};

/** Resolves "timeout" after `ms` (timer cleared as soon as `p` settles). */
const raceDeadline = async <T>(p: Promise<T>, ms: number): Promise<T | "timeout"> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), Math.max(0, ms));
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Removes cached PDFs nobody needs any more: documents that finished or
 * failed whose removal failed earlier, and documents deleted mid-processing.
 *
 * Strictly best-effort housekeeping that runs AFTER all document progress has
 * been persisted, and must never threaten the function's execution deadline:
 *  - it works against one absolute deadline (`startedAt + sweepDeadlineMs`)
 *    and never starts a request that, at worst-case duration, could still be
 *    running after it (so it also needs room for the final lookup + delete);
 *  - folder listing is capped to `sweepMaxFolderRequests` sequential requests
 *    and gets only the part of the budget that leaves room for those two;
 *  - the whole sweep is additionally raced against the deadline, so even a
 *    request that misbehaves cannot hold the run open past it;
 *  - it never throws.
 * Orphans are cleaned up on ticks that have time to spare; a tick whose
 * documents used most of the budget simply skips the sweep.
 */
export const sweepSourceCache = async (
  deps: Pick<Deps, "store" | "cache">,
  cfg: Pick<
    ProcessorConfig,
    "now" | "sweepDeadlineMs" | "requestBudgetMs" | "sweepMaxFolderRequests"
  >,
  startedAt: number,
): Promise<void> => {
  const { cache, store } = deps;
  if (!cache) return;
  const deadlineAt = startedAt + cfg.sweepDeadlineMs;
  const req = cfg.requestBudgetMs;
  // Room for `n` more worst-case requests before the sweep deadline?
  const roomFor = (n: number) => deadlineAt - cfg.now() >= n * req;

  // At least: list + referenced-lookup + remove.
  if (!roomFor(3)) return;

  const sweep = async () => {
    const entries = await cache.list({
      limit: SWEEP_LIST_LIMIT,
      // leave room for the lookup and the delete that follow
      deadlineAt: deadlineAt - 2 * req,
      requestBudgetMs: req,
      maxFolderRequests: cfg.sweepMaxFolderRequests,
      now: cfg.now,
    });
    const old = entries.filter((e) => cfg.now() - e.createdAt > SWEEP_MIN_AGE_MS);
    if (old.length === 0 || !roomFor(2)) return;
    const needed = await store.referencedCachePaths(old.map((e) => e.path));
    const stale = old.filter((e) => !needed.has(e.path)).map((e) => e.path);
    if (stale.length === 0 || !roomFor(1)) return;
    await cache.remove(stale);
  };

  try {
    const outcome = await raceDeadline(sweep(), deadlineAt - cfg.now());
    if (outcome === "timeout") console.error("process-rag: cache sweep hit its deadline; abandoned");
  } catch (err) {
    console.error("process-rag: cache sweep failed", err);
  }
};
