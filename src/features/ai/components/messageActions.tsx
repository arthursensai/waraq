"use client";

import { useEffect, useState } from "react";
import { Check, Copy, RefreshCw, ThumbsDown, ThumbsUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { copyText } from "../lib/clipboard";
import type { Feedback } from "../aiHook";

export function MessageActions({
  content,
  feedback,
  onFeedback,
  onRegenerate,
  disabled,
}: {
  content: string;
  feedback?: Feedback;
  onFeedback: (value: Feedback) => void;
  /** Only provided for the latest answer. */
  onRegenerate?: () => void;
  disabled?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  const btn = "text-muted-foreground hover:text-foreground";
  return (
    <div className="mt-2 flex flex-wrap items-center gap-0.5" role="group" aria-label="Answer actions">
      <Button
        variant="ghost"
        size="icon-sm"
        className={btn}
        onClick={async () => setCopied(await copyText(content))}
        aria-label={copied ? "Answer copied" : "Copy answer"}
        title="Copy answer"
      >
        {copied ? <Check /> : <Copy />}
      </Button>
      {onRegenerate && (
        <Button
          variant="ghost"
          size="icon-sm"
          className={btn}
          onClick={onRegenerate}
          disabled={disabled}
          aria-label="Regenerate answer"
          title="Regenerate answer"
        >
          <RefreshCw />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        className={cn(btn, feedback === "up" && "text-primary")}
        onClick={() => onFeedback("up")}
        aria-pressed={feedback === "up"}
        aria-label="Helpful"
        title="Helpful"
      >
        <ThumbsUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        className={cn(btn, feedback === "down" && "text-primary")}
        onClick={() => onFeedback("down")}
        aria-pressed={feedback === "down"}
        aria-label="Not helpful"
        title="Not helpful"
      >
        <ThumbsDown />
      </Button>
      <span className="sr-only" role="status">
        {copied ? "Answer copied to clipboard" : ""}
      </span>
      {feedback && (
        <span className="ms-2 text-xs text-muted-foreground" role="status">
          Thanks. Feedback isn&apos;t saved; it only lasts for this session.
        </span>
      )}
    </div>
  );
}
