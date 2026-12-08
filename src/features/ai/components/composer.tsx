"use client";

import { useRef, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUp, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export const MAX_QUESTION_LENGTH = 1000;

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  busy,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  onStop: () => void;
  busy: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const canSend = !busy && value.trim().length > 0;

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (canSend) {
      onSend();
      ref.current?.focus();
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Don't send while an IME (Arabic, CJK, …) is still composing a word.
    if (e.nativeEvent.isComposing || e.key === "Process") return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape" && busy) {
      onStop();
    }
  };

  return (
    <form onSubmit={submit} className="px-3 pb-3 pt-2 sm:px-4 sm:pb-4">
      <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-xl border border-border bg-card p-2 focus-within:border-ring/60">
        <Textarea
          ref={ref}
          dir="auto"
          value={value}
          onChange={(e) => onChange(e.target.value.slice(0, MAX_QUESTION_LENGTH))}
          onKeyDown={onKeyDown}
          rows={1}
          maxLength={MAX_QUESTION_LENGTH}
          placeholder="Ask about this document…"
          aria-label="Your question"
          enterKeyHint="send"
          className="max-h-40 min-h-10 flex-1 resize-none border-0 bg-transparent px-2 py-2 shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        {busy ? (
          <Button type="button" size="icon" variant="secondary" onClick={onStop} aria-label="Stop generating" title="Stop (Esc)">
            <Square className="fill-current" />
          </Button>
        ) : (
          <Button type="submit" size="icon" disabled={!canSend} aria-label="Send message">
            <ArrowUp />
          </Button>
        )}
      </div>
      <p className="mx-auto mt-1.5 hidden max-w-3xl px-1 text-xs text-muted-foreground sm:block">
        Enter to send · Shift+Enter for a new line
        {value.length > MAX_QUESTION_LENGTH * 0.8 && ` · ${value.length}/${MAX_QUESTION_LENGTH}`}
      </p>
    </form>
  );
}
