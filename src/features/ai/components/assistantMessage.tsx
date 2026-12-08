import { BookOpen } from "lucide-react";
import { Markdown } from "./markdown/markdown";
import { MessageActions } from "./messageActions";
import { formatPageRanges } from "../lib/format";
import { retrievalNote } from "../lib/notices";
import type { AnswerMeta, Feedback } from "../aiHook";

/** A finished (or at least displayable) answer, with sources, notes and actions. */
export function AssistantMessage({
  content,
  meta,
  streaming = false,
  feedback,
  onFeedback,
  onRegenerate,
  actionsDisabled,
  showActions = true,
  unsavedNote = false,
}: {
  content: string;
  meta?: AnswerMeta;
  streaming?: boolean;
  feedback?: Feedback;
  onFeedback?: (value: Feedback) => void;
  onRegenerate?: () => void;
  actionsDisabled?: boolean;
  showActions?: boolean;
  unsavedNote?: boolean;
}) {
  const note = retrievalNote(meta?.retrieval ?? null);
  return (
    <div className="max-w-full">
      <Markdown content={content} streaming={streaming} />

      {!streaming && meta && meta.sources.length > 0 && (
        <p className="mt-3 flex items-start gap-1.5 text-xs text-muted-foreground">
          <BookOpen size={13} className="mt-px shrink-0" aria-hidden />
          <span>Retrieved passages: {formatPageRanges(meta.sources)}</span>
        </p>
      )}
      {!streaming && meta && meta.unsupportedPages.length > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">
          This answer mentions {formatPageRanges(meta.unsupportedPages)}, which was not in the retrieved passages.
          Check it against the document.
        </p>
      )}
      {!streaming && note && <p className="mt-2 text-xs text-muted-foreground">{note}</p>}
      {!streaming && unsavedNote && (
        <p className="mt-2 text-xs text-muted-foreground">This answer couldn&apos;t be saved to your history.</p>
      )}

      {!streaming && showActions && onFeedback && (
        <MessageActions
          content={content}
          feedback={feedback}
          onFeedback={onFeedback}
          onRegenerate={onRegenerate}
          disabled={actionsDisabled}
        />
      )}
    </div>
  );
}
