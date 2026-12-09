import type { Phase } from "../lib/chatState";

const LABEL: Record<Phase, string> = {
  idle: "",
  connecting: "",
  retrieving: "Searching the document…",
  generating: "Writing the answer…",
};

/**
 * Three quiet dots, plus a label only where the server has actually reported
 * that phase (retrieval, then generation). No invented progress.
 */
export function TypingIndicator({ phase }: { phase: Phase }) {
  const label = LABEL[phase];
  return (
    <div className="flex items-center gap-2.5 py-1 text-sm text-muted-foreground" aria-hidden="true">
      <span className="flex items-center gap-1">
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            className="size-1.5 rounded-full bg-muted-foreground/60 motion-safe:animate-pulse"
            style={{ animationDelay: `${delay}ms`, animationDuration: "1.2s" }}
          />
        ))}
      </span>
      {label && <span>{label}</span>}
    </div>
  );
}
