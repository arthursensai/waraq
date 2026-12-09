import type { SupabaseClient } from "@supabase/supabase-js";
import type { EmbeddingProvider } from "@/lib/ai/embeddings";

const MATCH_COUNT = 8;
const DEFAULT_MIN_SIMILARITY = 0.2;

export type RetrievalStatus =
  | "used" // excerpts were found and included
  | "no_matches" // indexed, but nothing above the similarity threshold
  | "indexing" // still being indexed (or queued)
  | "failed" // indexing permanently failed
  | "unavailable"; // provider/database problem while retrieving

export type RetrievalOutcome = {
  status: RetrievalStatus;
  contextBlock: string;
  promptNote: string;
  pages: number[];
};

type Match = {
  content: string;
  page_start: number;
  page_end: number;
};

export const formatPages = (start: number, end: number) =>
  start === end ? `Page ${start}` : `Pages ${start}-${end}`;

const minSimilarity = () => {
  const v = Number(process.env.RAG_MIN_SIMILARITY);
  return Number.isFinite(v) && v >= 0 && v < 1 ? v : DEFAULT_MIN_SIMILARITY;
};

/**
 * Runs through the caller's own (RLS-bound) Supabase client: the index-state
 * read and the match RPC both filter on auth.uid(), so another user's
 * document yields no state row / no chunks.
 */
export const retrieveContext = async (args: {
  supabase: SupabaseClient;
  documentId: string;
  question: string;
  getProvider: () => EmbeddingProvider;
  versionOf: (p: EmbeddingProvider) => string;
  toVectorLiteral: (v: number[]) => string;
}): Promise<RetrievalOutcome> => {
  const { supabase, documentId, question } = args;
  const outcome = (
    status: RetrievalStatus,
    promptNote: string,
    contextBlock = "",
    pages: number[] = [],
  ) => ({ status, promptNote, contextBlock, pages }) satisfies RetrievalOutcome;

  try {
    const provider = args.getProvider();
    const version = args.versionOf(provider);

    const { data: state, error: stateError } = await supabase
      .from("document_rag_index")
      .select("status")
      .eq("document_id", documentId)
      .eq("embedding_version", version)
      .maybeSingle();
    if (stateError) throw new Error(stateError.message);

    if (!state || ["pending", "extracting", "embedding"].includes(state.status)) {
      return outcome(
        "indexing",
        "The document's text is still being indexed, so its contents can't be searched yet.",
      );
    }
    if (state.status === "failed") {
      return outcome("failed", "Indexing this document's text failed, so its contents can't be searched.");
    }

    const [embedding] = await provider.embedTexts([question]);
    const { data: matches, error } = await supabase.rpc("match_rag_chunks", {
      query_embedding: args.toVectorLiteral(embedding),
      match_document_id: documentId,
      p_embedding_version: version,
      match_count: MATCH_COUNT,
      min_similarity: minSimilarity(),
    });
    if (error) throw new Error(error.message);

    if (!matches || matches.length === 0) {
      return outcome("no_matches", "No passages in the document were similar enough to the question.");
    }
    const structuredMatches = matches as Match[];
    const block = structuredMatches
      .map((m) => `[${formatPages(m.page_start, m.page_end)}]\n${m.content}`)
      .join("\n\n");
    const pages = [...new Set(structuredMatches.flatMap(({ page_start, page_end }) =>
      Number.isInteger(page_start) && Number.isInteger(page_end) &&
      page_start > 0 && page_end >= page_start && page_end - page_start <= 500
        ? Array.from({ length: page_end - page_start + 1 }, (_, i) => page_start + i)
        : [],
    ))].sort((a, b) => a - b);
    return outcome("used", "", block, pages);
  } catch (err) {
    console.error("Retrieval failed, falling back to metadata only:", err);
    return outcome("unavailable", "Searching the document's text failed temporarily.");
  }
};
