export type ClaimedDocument = {
  documentId: string;
  userId: string;
  totalPages: number;
  status: "pending" | "extracting" | "embedding";
  extractedPages: number;
  consecutiveFailures: number;
  fileUrl: string | null;
  fileKey: string | null;
  /** Where the durable copy of the source PDF lives, if one was stored. */
  sourceCachePath: string | null;
};

export type ChunkRow = {
  documentId: string;
  userId: string;
  embeddingVersion: string;
  embeddingProvider: string;
  embeddingModel: string;
  embeddingDimensions: number;
  chunkIndex: number;
  pageStart: number;
  pageEnd: number;
  content: string;
  contentHash: string;
  tokenEstimate: number;
  embedding: number[];
};

export type IndexState = {
  status: "pending" | "extracting" | "embedding" | "ready" | "failed";
  extractedPages?: number;
  chunkCount?: number | null;
  embeddedChunks?: number;
  consecutiveFailures?: number;
  nextAttemptAt?: Date;
  lastError?: string | null;
  sourceCachePath?: string | null;
};

/**
 * Everything the ingestion processor needs from the database. The Supabase
 * implementation lives in supabaseStore.ts; tests use an in-memory fake, the
 * same pattern as lib/account.
 */
export interface RagStore {
  claim(version: string, limit: number, leaseSeconds: number): Promise<ClaimedDocument[]>;
  savePages(
    documentId: string,
    userId: string,
    pages: { pageNumber: number; content: string }[],
  ): Promise<void>;
  loadPages(documentId: string): Promise<{ pageNumber: number; content: string }[]>;
  embeddedChunkIndexes(documentId: string, version: string): Promise<Set<number>>;
  /** Must be idempotent: rows that already exist are ignored. */
  insertChunks(rows: ChunkRow[]): Promise<void>;
  /** Records the cache location WITHOUT releasing the lease. */
  setSourceCachePath(documentId: string, version: string, path: string | null): Promise<void>;
  /** Which of these cache paths are still needed by unfinished documents. */
  referencedCachePaths(paths: string[]): Promise<Set<string>>;
  /** Persists state, releases the lease and mirrors documents.rag_status. */
  setState(documentId: string, version: string, state: IndexState): Promise<void>;
}
