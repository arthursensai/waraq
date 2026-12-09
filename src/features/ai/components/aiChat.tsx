"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowLeft, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { useAiChat, useClearChatHistory, useDocumentRagStatus } from "../aiHook";
import { errorMessage, SUGGESTED_QUESTIONS } from "../lib/notices";
import { AssistantMessage } from "./assistantMessage";
import { Composer } from "./composer";
import { TypingIndicator } from "./typingIndicator";
import { Markdown } from "./markdown/markdown";

const NEAR_BOTTOM_PX = 120;

const UserMessage = ({ content }: { content: string }) => (
  <div className="flex justify-end">
    <div
      dir="auto"
      className="max-w-[88%] whitespace-pre-wrap break-words rounded-2xl bg-muted px-4 py-2.5 text-[15px] leading-relaxed sm:max-w-[75%]"
    >
      {content}
    </div>
  </div>
);

const phaseAnnouncement = (phase: string, outcome: string) =>
  phase === "retrieving"
    ? "Searching the document"
    : phase === "generating"
      ? "Writing the answer"
      : outcome === "stopped"
        ? "Stopped"
        : outcome === "error"
          ? "The answer failed"
          : "";

const AiChat = ({ documentId }: { documentId: string }) => {
  const chat = useAiChat(documentId);
  const { history, live, busy, meta, feedback } = chat;
  const { data: ragStatus } = useDocumentRagStatus(documentId);
  const { mutate: clearHistory, isPending: isClearing } = useClearChatHistory();
  const [input, setInput] = useState("");
  const [atBottom, setAtBottom] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);

  const rows = history.data ?? [];
  const regenerating = live.mode === "regenerate" && busy;
  // While regenerating, the old answer is replaced by the new one as it streams.
  const visibleRows = regenerating && rows.at(-1)?.role === "ai" ? rows.slice(0, -1) : rows;
  const lastRow = visibleRows.at(-1);
  const hasLive = busy || live.outcome !== "none";
  const isEmpty = !history.isLoading && rows.length === 0 && !hasLive;

  const scrollToBottom = useCallback((smooth: boolean) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    nearBottom.current = near;
    setAtBottom(near);
  };

  // Follow new content only if the reader hasn't scrolled up to read.
  useEffect(() => {
    if (nearBottom.current) scrollToBottom(!busy);
  }, [rows.length, live.answer, live.phase, live.outcome, busy, scrollToBottom]);

  const send = (q: string) => {
    nearBottom.current = true;
    chat.send(q);
  };

  const submit = () => {
    const q = input.trim();
    if (!q || busy) return;
    setInput("");
    send(q);
  };

  const retry = () => (live.mode === "regenerate" ? chat.regenerate() : send(live.question));

  const liveFailed = live.outcome === "stopped" || live.outcome === "error";

  return (
    <div className="flex h-full w-full flex-col">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon-sm" asChild>
            <Link href={`/dashboard/documents/${documentId}/read`} aria-label="Back to document">
              <ArrowLeft size={16} />
            </Link>
          </Button>
          <div className="flex min-w-0 items-center gap-2">
            <Sparkles size={16} className="shrink-0 text-muted-foreground" />
            <span className="truncate text-sm font-medium">Ask AI about this document</span>
          </div>
        </div>

        {(rows.length > 0 || hasLive) && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={isClearing}
                title="Clear chat history"
                aria-label="Clear chat history"
              >
                <Trash2 size={16} />
              </Button>
            </AlertDialogTrigger>

            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Clear chat history?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will permanently delete your conversation about this document. This action cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => clearHistory(documentId, { onSuccess: chat.resetSession })}
                  disabled={isClearing}
                >
                  Clear
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>

      {(ragStatus === "pending" || ragStatus === "processing") && (
        <div className="border-b border-border bg-muted/50 px-4 py-2 text-xs text-muted-foreground">
          Indexing this document&apos;s content for deeper answers. You can keep chatting in the meantime using its
          title and description.
        </div>
      )}

      {ragStatus === "failed" && (
        <div className="border-b border-border bg-muted/50 px-4 py-2 text-xs text-muted-foreground">
          Couldn&apos;t fully index this document&apos;s content; answers will rely on its title and description only.
        </div>
      )}

      {/* Messages */}
      <div className="relative min-h-0 flex-1">
        <div ref={scrollRef} onScroll={onScroll} className="h-full overflow-y-auto overscroll-contain px-4 py-6 sm:py-8">
          <p className="sr-only" role="status" aria-live="polite">
            {phaseAnnouncement(live.phase, live.outcome)}
          </p>

          {history.isLoading && (
            <div className="flex justify-center py-6">
              <Spinner className="size-4" />
            </div>
          )}

          {history.isError && (
            <p className="mx-auto max-w-md py-6 text-center text-sm text-muted-foreground">
              Couldn&apos;t load your previous messages.{" "}
              <button className="underline underline-offset-2" onClick={() => history.refetch()}>
                Try again
              </button>
            </p>
          )}

          {isEmpty && (
            <div className="mx-auto flex max-w-md flex-col items-center pt-6 text-center sm:pt-12">
              <h2 className="font-serif text-2xl font-semibold">Ask this document anything</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Answers come from the document&apos;s own text, with page references where they&apos;re available.
              </p>
              <ul className="mt-8 w-full divide-y divide-border border-y border-border text-start">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <li key={q}>
                    <button
                      type="button"
                      onClick={() => send(q)}
                      className="w-full px-1 py-3 text-start text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
                    >
                      {q}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mx-auto flex max-w-3xl flex-col gap-7">
            {visibleRows.map((m) =>
              m.role === "user" ? (
                <UserMessage key={m.id} content={m.content} />
              ) : (
                <AssistantMessage
                  key={m.id}
                  content={m.content}
                  meta={meta[m.id]}
                  feedback={feedback[m.id]}
                  onFeedback={(v) => chat.setFeedback(m.id, v)}
                  onRegenerate={m.id === lastRow?.id && !busy ? chat.regenerate : undefined}
                  actionsDisabled={busy}
                />
              ),
            )}

            {hasLive && (
              <>
                {live.mode === "ask" && live.question && <UserMessage content={live.question} />}

                {live.mode === "ask" ||
                regenerating ||
                (live.mode === "regenerate" && live.outcome === "unsaved") ? (
                  <div className={cn(liveFailed && !live.answer && "hidden")}>
                    {busy && !live.answer && <TypingIndicator phase={live.phase} />}

                    {live.answer && (live.mode === "ask" || busy || live.outcome === "unsaved") &&
                      (busy ? (
                        <Markdown content={live.answer} streaming />
                      ) : live.outcome === "unsaved" ? (
                        <AssistantMessage
                          content={live.answer}
                          meta={{ retrieval: live.retrieval, sources: live.sources, unsupportedPages: live.unsupportedPages }}
                          feedback={feedback.live}
                          onFeedback={(v) => chat.setFeedback("live", v)}
                          unsavedNote
                        />
                      ) : (
                        // Stopped or failed: show what arrived, clearly marked as not saved.
                        <Markdown content={live.answer} />
                      ))}
                  </div>
                ) : null}

                {liveFailed && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground"
                  >
                    <span>
                      {live.outcome === "stopped" ? "Stopped." : errorMessage(live.error)}
                      {live.mode === "ask" && live.answer ? " This partial answer isn't saved." : ""}
                    </span>
                    <Button variant="outline" size="xs" onClick={retry}>
                      Try again
                    </Button>
                    {live.mode === "ask" && (
                      <Button variant="ghost" size="xs" onClick={chat.dismissLive}>
                        Dismiss
                      </Button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {!atBottom && (
          <Button
            variant="outline"
            size="icon-sm"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-background shadow-sm"
            onClick={() => {
              nearBottom.current = true;
              scrollToBottom(true);
            }}
            aria-label="Jump to latest message"
          >
            <ArrowDown />
          </Button>
        )}
      </div>

      <Composer value={input} onChange={setInput} onSend={submit} onStop={chat.stop} busy={busy} />
    </div>
  );
};

export default AiChat;
