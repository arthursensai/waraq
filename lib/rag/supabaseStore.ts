import type { SupabaseClient } from "@supabase/supabase-js";
import { toVectorLiteral } from "@/lib/ai/embeddings/types";
import type { ChunkRow, ClaimedDocument, IndexState, RagStore } from "./store";

const PAGE = 1000;

const fail = (what: string, error: { message: string }): never => {
  throw new Error(`${what}: ${error.message}`);
};

/** Maps index status to the legacy documents.rag_status check constraint. */
const mirrorStatus = (s: IndexState["status"]) =>
  s === "ready" ? "ready" : s === "failed" ? "failed" : "processing";

/** Service-role store. Must only ever be built from createAdminClient(). */
export const createSupabaseRagStore = (db: SupabaseClient): RagStore => ({
  async claim(version, limit, leaseSeconds) {
    const { data, error } = await db.rpc("claim_rag_documents", {
      p_embedding_version: version,
      p_limit: limit,
      p_lease_seconds: leaseSeconds,
    });
    if (error) fail("claim_rag_documents", error);
    return ((data ?? []) as Record<string, unknown>[]).map(
      (r): ClaimedDocument => ({
        documentId: r.document_id as string,
        userId: r.user_id as string,
        totalPages: Number(r.total_pages),
        status: r.status as ClaimedDocument["status"],
        extractedPages: Number(r.extracted_pages),
        consecutiveFailures: Number(r.consecutive_failures),
        fileUrl: (r.file_url as string | null) ?? null,
        fileKey: (r.file_key as string | null) ?? null,
        sourceCachePath: (r.source_cache_path as string | null) ?? null,
      }),
    );
  },

  async savePages(documentId, userId, pages) {
    if (pages.length === 0) return;
    const { error } = await db.from("document_pages").upsert(
      pages.map((p) => ({
        document_id: documentId,
        user_id: userId,
        page_number: p.pageNumber,
        content: p.content,
      })),
      { onConflict: "document_id,page_number" },
    );
    if (error) fail("save pages", error);
  },

  async loadPages(documentId) {
    const out: { pageNumber: number; content: string }[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db
        .from("document_pages")
        .select("page_number,content")
        .eq("document_id", documentId)
        .order("page_number")
        .range(from, from + PAGE - 1);
      if (error) fail("load pages", error);
      for (const r of data ?? []) {
        out.push({ pageNumber: r.page_number, content: r.content });
      }
      if (!data || data.length < PAGE) return out;
    }
  },

  async embeddedChunkIndexes(documentId, version) {
    const out = new Set<number>();
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db
        .from("rag_chunks")
        .select("chunk_index")
        .eq("document_id", documentId)
        .eq("embedding_version", version)
        .order("chunk_index")
        .range(from, from + PAGE - 1);
      if (error) fail("list embedded chunks", error);
      for (const r of data ?? []) out.add(r.chunk_index);
      if (!data || data.length < PAGE) return out;
    }
  },

  async insertChunks(rows: ChunkRow[]) {
    if (rows.length === 0) return;
    const { error } = await db.from("rag_chunks").upsert(
      rows.map((r) => ({
        document_id: r.documentId,
        user_id: r.userId,
        embedding_version: r.embeddingVersion,
        embedding_provider: r.embeddingProvider,
        embedding_model: r.embeddingModel,
        embedding_dimensions: r.embeddingDimensions,
        chunk_index: r.chunkIndex,
        page_start: r.pageStart,
        page_end: r.pageEnd,
        content: r.content,
        content_hash: r.contentHash,
        token_estimate: r.tokenEstimate,
        embedding: toVectorLiteral(r.embedding),
      })),
      {
        onConflict: "document_id,embedding_version,chunk_index",
        ignoreDuplicates: true,
      },
    );
    if (error) fail("store chunks", error);
  },

  async setSourceCachePath(documentId, version, path) {
    const { error } = await db
      .from("document_rag_index")
      .update({ source_cache_path: path })
      .eq("document_id", documentId)
      .eq("embedding_version", version);
    if (error) fail("record source cache path", error);
  },

  async referencedCachePaths(paths) {
    if (paths.length === 0) return new Set();
    const { data, error } = await db
      .from("document_rag_index")
      .select("source_cache_path")
      .in("source_cache_path", paths)
      .in("status", ["pending", "extracting", "embedding"]);
    if (error) fail("list referenced cache paths", error);
    return new Set((data ?? []).map((r) => r.source_cache_path as string));
  },

  async setState(documentId, version, s) {
    const patch: Record<string, unknown> = {
      status: s.status,
      locked_until: null, // release the lease
      updated_at: new Date().toISOString(),
    };
    if (s.extractedPages !== undefined) patch.extracted_pages = s.extractedPages;
    if (s.chunkCount !== undefined) patch.chunk_count = s.chunkCount;
    if (s.embeddedChunks !== undefined) patch.embedded_chunks = s.embeddedChunks;
    if (s.consecutiveFailures !== undefined) patch.consecutive_failures = s.consecutiveFailures;
    if (s.nextAttemptAt !== undefined) patch.next_attempt_at = s.nextAttemptAt.toISOString();
    if (s.lastError !== undefined) patch.last_error = s.lastError;
    if (s.sourceCachePath !== undefined) patch.source_cache_path = s.sourceCachePath;

    const { error } = await db
      .from("document_rag_index")
      .update(patch)
      .eq("document_id", documentId)
      .eq("embedding_version", version);
    if (error) fail("update rag index", error);

    // Keep the legacy documents.rag_status/rag_error columns truthful for UI.
    const { error: mirrorError } = await db
      .from("documents")
      .update({
        rag_status: mirrorStatus(s.status),
        rag_error: s.status === "failed" ? (s.lastError ?? "failed") : null,
      })
      .eq("id", documentId);
    if (mirrorError) fail("mirror document status", mirrorError);
  },
});
