import { createClient } from "@/lib/supabase/client";
import { ChatStreamError, parseNdjson, type ChatStreamEvent } from "./lib/stream";

export type ChatMessageRow = {
  id: string;
  role: "user" | "ai";
  content: string;
  created_at: string;
};

export const fetchChatHistory = async (
  documentId: string,
): Promise<ChatMessageRow[]> => {
  const supabase = createClient();

  const { data, error } = await supabase
    .from("ai_chat_messages")
    .select("id, role, content, created_at")
    .eq("document_id", documentId)
    .order("created_at", { ascending: true });

  if (error) throw new Error("Error fetching chat history");

  return data;
};

export type RagStatus = "pending" | "processing" | "ready" | "failed";

export const fetchDocumentRagStatus = async (
  documentId: string,
): Promise<RagStatus> => {
  const supabase = createClient();

  const { data, error } = await supabase
    .from("documents")
    .select("rag_status")
    .eq("id", documentId)
    .single();

  if (error) throw new Error("Error fetching document indexing status");

  return data.rag_status as RagStatus;
};

export const clearChatHistory = async (documentId: string) => {
  const supabase = createClient();

  const { error } = await supabase
    .from("ai_chat_messages")
    .delete()
    .eq("document_id", documentId);

  if (error) throw new Error("Error clearing chat history");

  return documentId;
};

export class AiRequestError extends Error {
  constructor(
    readonly code: string,
    readonly status?: number,
  ) {
    super(code);
    this.name = "AiRequestError";
  }
}

export type AskAiArgs = {
  documentId: string;
  /** Ignored when regenerate is true: the server re-answers its stored last question. */
  question?: string;
  regenerate?: boolean;
  signal?: AbortSignal;
};

const authedPost = async (body: Record<string, unknown>, signal?: AbortSignal) => {
  const supabase = createClient();

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError || !session?.access_token) {
    throw new AiRequestError("unauthorized", 401);
  }

  let res: Response;
  try {
    res = await fetch("/api/ai", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw err;
    throw new AiRequestError("network");
  }

  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new AiRequestError(
      typeof data?.code === "string" ? data.code : res.status === 401 ? "unauthorized" : "unavailable",
      res.status,
    );
  }
  return res;
};

export type AskAiResult = {
  answer: string;
  retrieval: string;
  persisted: boolean;
  sources: number[];
  unsupportedPages: number[];
};

/** Non-streaming request (fallback when the browser or a proxy can't stream). */
export const askAi = async ({ documentId, question, regenerate, signal }: AskAiArgs): Promise<AskAiResult> => {
  const res = await authedPost({ documentId, question, regenerate }, signal);
  const data = await res.json().catch(() => null);
  if (typeof data?.answer !== "string") throw new AiRequestError("unavailable");
  return {
    answer: data.answer,
    retrieval: typeof data.retrieval === "string" ? data.retrieval : "unavailable",
    persisted: data.persisted === true,
    sources: Array.isArray(data.sources) ? data.sources : [],
    unsupportedPages: Array.isArray(data.unsupportedPages) ? data.unsupportedPages : [],
  };
};

/**
 * Streaming request: yields events as they arrive. Throws AiRequestError
 * (code "no_stream" when the response has no readable body) or AbortError.
 */
export async function* streamAi({
  documentId,
  question,
  regenerate,
  signal,
}: AskAiArgs): AsyncGenerator<ChatStreamEvent, void, void> {
  const res = await authedPost({ documentId, question, regenerate, stream: true }, signal);
  if (!res.body) throw new AiRequestError("no_stream");
  try {
    yield* parseNdjson(res.body);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw err;
    if (err instanceof ChatStreamError) throw new AiRequestError(err.code);
    // Connection dropped mid-stream.
    throw new AiRequestError("interrupted");
  }
}
