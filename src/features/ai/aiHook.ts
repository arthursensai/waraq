import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AiRequestError,
  askAi,
  clearChatHistory,
  fetchChatHistory,
  fetchDocumentRagStatus,
  streamAi,
  type ChatMessageRow,
} from "./aiApi";
import { initialLive, isBusy, liveReducer } from "./lib/chatState";
import type { ChatStreamEvent } from "./lib/stream";

export const useChatHistory = (documentId: string) => {
  return useQuery({
    queryKey: ["ai-chat", documentId],
    queryFn: () => fetchChatHistory(documentId),
    enabled: !!documentId,
  });
};

export const useDocumentRagStatus = (documentId: string) => {
  return useQuery({
    queryKey: ["ai-chat-rag-status", documentId],
    queryFn: () => fetchDocumentRagStatus(documentId),
    enabled: !!documentId,
    // Indexing runs in the background (pg_cron, ~1/min); poll gently while
    // it's not done yet so the banner clears on its own.
    refetchInterval: (query) =>
      query.state.data === "pending" || query.state.data === "processing"
        ? 15_000
        : false,
  });
};

export type AnswerMeta = {
  retrieval: string | null;
  sources: number[];
  unsupportedPages: number[];
};

export type Feedback = "up" | "down";

const isAbort = (e: unknown) => e instanceof Error && e.name === "AbortError";

/** Non-streaming fallback expressed as the same events the stream produces. */
async function* viaJson(args: Parameters<typeof askAi>[0]): AsyncGenerator<ChatStreamEvent, void, void> {
  const r = await askAi(args);
  yield { type: "meta", retrieval: r.retrieval, phase: "generating" };
  yield { type: "delta", text: r.answer };
  yield { type: "done", persisted: r.persisted, sources: r.sources, unsupportedPages: r.unsupportedPages };
}

/**
 * Owns the live conversation state: streaming, Stop, regenerate and the
 * session-only feedback. Only COMPLETE, saved answers are written into the
 * history cache; stopped or failed streams never touch it.
 */
export const useAiChat = (documentId: string) => {
  const queryClient = useQueryClient();
  const history = useChatHistory(documentId);
  const [live, dispatch] = useReducer(liveReducer, initialLive);
  const [meta, setMeta] = useState<Record<string, AnswerMeta>>({});
  // Session-only: feedback is deliberately not persisted anywhere.
  const [feedback, setFeedbackState] = useState<Record<string, Feedback>>({});
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const runIdRef = useRef(0);
  const key = useMemo(() => ["ai-chat", documentId], [documentId]);

  // A mounted chat can be reused for another document. Invalidate and abort
  // the previous run before the new document's conversation becomes active.
  useEffect(() => {
    runIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    busyRef.current = false;
    dispatch({ type: "reset" });
    setMeta({});
    setFeedbackState({});

    return () => {
      runIdRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      busyRef.current = false;
    };
  }, [documentId]);

  const run = useCallback(
    async (mode: "ask" | "regenerate", question: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      const runId = ++runIdRef.current;
      const controller = new AbortController();
      abortRef.current = controller;
      dispatch({ type: "start", mode, question });

      let text = "";
      let finished = false;
      let liveRetrieval: string | null = null;
      const args = { documentId, question: mode === "ask" ? question : undefined, regenerate: mode === "regenerate", signal: controller.signal };

      const consume = async (events: AsyncGenerator<ChatStreamEvent, void, void>) => {
        for await (const event of events) {
          if (controller.signal.aborted || runId !== runIdRef.current) return;
          if (event.type === "delta") text += event.text;
          if (event.type === "done" || event.type === "error") finished = true;
          if (event.type === "done" && event.persisted && text) {
            const answerId = crypto.randomUUID();
            const userCreatedAt = new Date();
            const aiCreatedAt = new Date(userCreatedAt.getTime() + 1);
            queryClient.setQueryData<ChatMessageRow[]>(key, (rows = []) => {
              if (mode === "ask") {
                return [
                  ...rows,
                  { id: crypto.randomUUID(), role: "user", content: question, created_at: userCreatedAt.toISOString() },
                  { id: answerId, role: "ai", content: text, created_at: aiCreatedAt.toISOString() },
                ];
              }
              return rows.map((r, i) =>
                i === rows.length - 1 && r.role === "ai"
                  ? { ...r, id: answerId, content: text, created_at: aiCreatedAt.toISOString() }
                  : r,
              );
            });
            setMeta((m) => ({ ...m, [answerId]: { retrieval: liveRetrieval, sources: event.sources, unsupportedPages: event.unsupportedPages } }));
            dispatch({ type: "reset" });
            continue;
          }
          if (event.type === "meta") liveRetrieval = event.retrieval;
          dispatch({ type: "event", event });
        }
      };
      try {
        try {
          await consume(streamAi(args));
        } catch (err) {
          if (err instanceof AiRequestError && err.code === "no_stream") {
            text = "";
            await consume(viaJson(args));
          } else {
            throw err;
          }
        }
        if (runId !== runIdRef.current) return;
        if (controller.signal.aborted) {
          dispatch({ type: "stopped" });
        } else if (!finished) {
          // The connection closed without a terminal event.
          dispatch({ type: "failed", code: "interrupted" });
        }
      } catch (err) {
        if (runId !== runIdRef.current) return;
        if (isAbort(err) || controller.signal.aborted) dispatch({ type: "stopped" });
        else dispatch({ type: "failed", code: err instanceof AiRequestError ? err.code : "unavailable" });
      } finally {
        if (runId === runIdRef.current) {
          busyRef.current = false;
          if (abortRef.current === controller) abortRef.current = null;
        }
      }
    },
    [documentId, key, queryClient],
  );

  const send = useCallback((question: string) => {
    const q = question.trim();
    if (q) void run("ask", q);
  }, [run]);

  const regenerate = useCallback(() => void run("regenerate", ""), [run]);

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const setFeedback = useCallback((id: string, value: Feedback) => {
    setFeedbackState((f) => {
      const next = { ...f };
      if (next[id] === value) delete next[id];
      else next[id] = value;
      return next;
    });
  }, []);

  const resetSession = useCallback(() => {
    runIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    busyRef.current = false;
    dispatch({ type: "reset" });
    setMeta({});
    setFeedbackState({});
  }, []);

  return {
    history,
    live,
    busy: isBusy(live),
    meta,
    feedback,
    send,
    stop,
    regenerate,
    setFeedback,
    resetSession,
    /** Drops a stopped/failed attempt from view (it was never saved). */
    dismissLive: useCallback(() => dispatch({ type: "reset" }), []),
  };
};

export const useClearChatHistory = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (documentId: string) => clearChatHistory(documentId),
    onSuccess: (documentId) => {
      queryClient.setQueryData(["ai-chat", documentId], []);
      toast.success("Chat history cleared");
    },
    onError: () => {
      toast.error("Couldn't clear the chat history");
    },
  });
};
