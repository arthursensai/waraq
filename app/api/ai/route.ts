import { NextResponse } from "next/server";
import { checkAuth } from "@/handlers/checkAuth";
import { generateChat, streamChat } from "@/lib/ai";
import {
  currentEmbeddingVersion,
  getEmbeddingProvider,
  toVectorLiteral,
} from "@/lib/ai/embeddings";
import { retrieveContext, type RetrievalOutcome } from "@/lib/rag/retrieval";
import {
  buildHistoryMessages,
  buildRetrievalQuery,
  getContextBudget,
  type StoredTurn,
} from "@/lib/ai/conversation";
import { buildSystemPrompt, buildUserTurn } from "@/lib/ai/prompt";
import { pagesFromContextBlock, unsupportedCitations } from "@/lib/ai/citations";
import { chatErrorStatus, toChatErrorCode } from "@/lib/ai/chatErrors";

// Streaming answers can outlast the default serverless limit.
export const maxDuration = 60;

const MAX_QUESTION_LENGTH = 1000;
const HISTORY_FETCH_LIMIT = 40;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type HistoryRow = StoredTurn & { id: string };

export const POST = checkAuth(async ({ req, supabase, user }) => {
  const body = await req.json().catch(() => null);
  const documentId = body?.documentId;
  const regenerate = body?.regenerate === true;
  const wantsStream = body?.stream === true;
  let question = typeof body?.question === "string" ? body.question.trim() : "";

  if (typeof documentId !== "string" || !UUID.test(documentId) || (!regenerate && !question)) {
    return NextResponse.json(
      { error: "documentId and question are required" },
      { status: 400 },
    );
  }

  if (question.length > MAX_QUESTION_LENGTH) {
    return NextResponse.json(
      { error: `Question must be at most ${MAX_QUESTION_LENGTH} characters.` },
      { status: 400 },
    );
  }

  // Going through the user's own Supabase client (not a service-role
  // client) means RLS still applies here — a user can only ask about
  // documents they're actually allowed to read.
  const { data: document, error } = await supabase
    .from("documents_view")
    .select("title, description, author_name, content_type, content_language")
    .eq("id", documentId)
    .single();

  if (error || !document) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  // Conversation context is read on the server for THIS user and THIS
  // document only. The client never supplies past turns, so it cannot inject
  // fake assistant messages or pull in another document's conversation.
  const { data: recent, error: historyReadError } = await supabase
    .from("ai_chat_messages")
    .select("id, role, content")
    .eq("user_id", user.id)
    .eq("document_id", documentId)
    .order("created_at", { ascending: false })
    .limit(HISTORY_FETCH_LIMIT);
  if (historyReadError) {
    console.error("Failed to read AI chat history:", historyReadError.message);
  }
  let history = ((recent ?? []) as HistoryRow[]).slice().reverse();

  // Regenerate = answer the last stored question again and replace its answer.
  let replaceId: string | null = null;
  if (regenerate) {
    const lastAi = history[history.length - 1];
    const lastUser = history[history.length - 2];
    if (lastAi?.role !== "ai" || lastUser?.role !== "user") {
      return NextResponse.json({ error: "Nothing to regenerate" }, { status: 400 });
    }
    question = lastUser.content;
    replaceId = lastAi.id;
    history = history.slice(0, -2);
  }

  const system = buildSystemPrompt();
  const pastMessages = buildHistoryMessages(history, getContextBudget());

  // Retrieval only ever uses chunks embedded by the CURRENT provider/model
  // (the version string is part of the RPC filter), and the question is
  // embedded by that same provider. Failures are surfaced, not hidden: the
  // model is told why it has no excerpts and the response reports it.
  const retrieve = (): Promise<RetrievalOutcome> =>
    retrieveContext({
      supabase,
      documentId,
      question: buildRetrievalQuery(question, history),
      getProvider: getEmbeddingProvider,
      versionOf: currentEmbeddingVersion,
      toVectorLiteral,
    });

  const buildMessages = (retrieval: RetrievalOutcome) => [
    ...pastMessages,
    {
      role: "user" as const,
      content: buildUserTurn({
        document,
        question,
        contextBlock: retrieval.contextBlock,
        promptNote: retrieval.promptNote,
      }),
    },
  ];

  // Persist each new exchange as one atomic multi-row INSERT. PostgreSQL
  // applies a single INSERT statement atomically, so a failed answer insert
  // cannot leave an orphaned user message. Regeneration uses the existing
  // INSERT/DELETE permissions: insert the replacement first, then remove the
  // old answer. If removal fails, roll back the replacement so the old answer
  // remains authoritative. No new UPDATE policy or migration is required.
  const persist = async (answer: string): Promise<boolean> => {
    try {
      if (replaceId) {
        const { data: inserted, error: insertError } = await supabase
          .from("ai_chat_messages")
          .insert({ user_id: user.id, document_id: documentId, role: "ai", content: answer })
          .select("id")
          .single();
        if (insertError || !inserted) throw new Error(insertError?.message ?? "Replacement answer was not inserted");

        const { error: deleteError } = await supabase
          .from("ai_chat_messages")
          .delete()
          .eq("id", replaceId)
          .eq("user_id", user.id)
          .eq("document_id", documentId)
          .eq("role", "ai");
        if (deleteError) {
          const { error: rollbackError } = await supabase
            .from("ai_chat_messages")
            .delete()
            .eq("id", inserted.id)
            .eq("user_id", user.id)
            .eq("document_id", documentId)
            .eq("role", "ai");
          if (rollbackError) {
            console.error("Failed to roll back replacement AI answer:", rollbackError.message);
          }
          throw new Error(deleteError.message);
        }
        return true;
      }

      const userCreatedAt = new Date();
      const aiCreatedAt = new Date(userCreatedAt.getTime() + 1);
      const { error: insertError } = await supabase.from("ai_chat_messages").insert([
        {
          user_id: user.id,
          document_id: documentId,
          role: "user",
          content: question,
          created_at: userCreatedAt.toISOString(),
        },
        {
          user_id: user.id,
          document_id: documentId,
          role: "ai",
          content: answer,
          created_at: aiCreatedAt.toISOString(),
        },
      ]);
      if (insertError) throw new Error(insertError.message);
      return true;
    } catch (err) {
      console.error("Failed to save AI chat history:", err instanceof Error ? err.message : "unknown");
      return false;
    }
  };

  const verification = (answer: string, retrieval: RetrievalOutcome) => ({
    sources: pagesFromContextBlock(retrieval.contextBlock),
    unsupportedPages: unsupportedCitations(answer, retrieval.contextBlock),
  });

  // ---- Non-streaming fallback (unchanged response shape, plus verification) ----
  if (!wantsStream) {
    const retrieval = await retrieve();
    try {
      const { text: answer } = await generateChat({
        system,
        messages: buildMessages(retrieval),
        signal: req.signal,
      });
      const persisted = await persist(answer);
      return NextResponse.json(
        { answer, retrieval: retrieval.status, persisted, ...verification(answer, retrieval) },
        { status: 200 },
      );
    } catch (err) {
      const code = toChatErrorCode(err);
      console.error("AI request failed:", err instanceof Error ? err.name : "unknown", code);
      return NextResponse.json({ error: "AI request failed", code }, { status: chatErrorStatus(code) });
    }
  }

  // ---- Streaming: newline-delimited JSON events ----
  const encoder = new TextEncoder();
  const abort = new AbortController();
  if (req.signal.aborted) abort.abort();
  req.signal.addEventListener("abort", () => abort.abort(), { once: true });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          /* client already gone */
        }
      };
      try {
        send({ type: "status", phase: "retrieving" });
        const retrieval = await retrieve();
        if (abort.signal.aborted) return;
        send({ type: "meta", retrieval: retrieval.status, phase: "generating" });

        let answer = "";
        for await (const delta of streamChat({
          system,
          messages: buildMessages(retrieval),
          signal: abort.signal,
        })) {
          if (abort.signal.aborted) return; // Stop pressed: never persist or send more
          answer += delta;
          send({ type: "delta", text: delta });
        }
        // A provider that ignores the abort signal must still not get its
        // (unwanted) answer saved.
        if (abort.signal.aborted) return;

        const persisted = await persist(answer);
        send({ type: "done", persisted, ...verification(answer, retrieval) });
      } catch (err) {
        const code = toChatErrorCode(err);
        if (code !== "cancelled") {
          console.error("AI stream failed:", err instanceof Error ? err.name : "unknown", code);
          send({ type: "error", code });
        }
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      abort.abort();
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
});
