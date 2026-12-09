"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";
import { copyText } from "../../lib/clipboard";

type Token = { content: string; htmlStyle?: Record<string, string> };

/**
 * Syntax highlighting is loaded on demand (the highlighter and each grammar
 * are separate chunks), only for blocks that name a language, and never while
 * the answer is still streaming. Tokens are rendered as React text nodes, so
 * no HTML is ever injected. Any failure falls back to plain monospace text.
 */
const useHighlighted = (code: string, language: string | undefined, enabled: boolean) => {
  const [lines, setLines] = useState<Token[][] | null>(null);

  useEffect(() => {
    if (!enabled || !language) return;
    let cancelled = false;
    import("shiki/bundle/web")
      .then(({ codeToTokens }) =>
        codeToTokens(code, {
          // Unknown languages throw and are caught below.
          lang: language as never,
          themes: { light: "github-light", dark: "github-dark" },
          defaultColor: false,
        }),
      )
      .then((r) => {
        if (!cancelled) setLines(r.tokens as Token[][]);
      })
      .catch(() => {
        if (!cancelled) setLines(null);
      });
    return () => {
      cancelled = true;
    };
  }, [code, language, enabled]);

  return enabled && language ? lines : null;
};

export function CodeBlock({
  code,
  language,
  highlight = true,
}: {
  code: string;
  language?: string;
  highlight?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const lines = useHighlighted(code, language, highlight);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  const onCopy = async () => setCopied(await copyText(code));

  return (
    <figure className="my-4 overflow-hidden rounded-md border border-border bg-muted/60" dir="ltr">
      <figcaption className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
        <span className="truncate font-mono">{language || "text"}</span>
        <button
          type="button"
          onClick={onCopy}
          className="-me-1 inline-flex items-center gap-1.5 rounded px-1.5 py-1 transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-ring"
          aria-label={copied ? "Code copied" : "Copy code"}
        >
          {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
      </figcaption>
      <pre className="overflow-x-auto px-3 py-3 text-[13px] leading-relaxed">
        <code className="font-mono">
          {lines
            ? lines.map((line, i) => (
                <span key={i} className="block min-h-[1lh]">
                  {line.map((t, j) => (
                    <span
                      key={j}
                      style={t.htmlStyle as React.CSSProperties}
                      className={cn("text-(--shiki-light) dark:text-(--shiki-dark)")}
                    >
                      {t.content}
                    </span>
                  ))}
                </span>
              ))
            : code}
        </code>
      </pre>
    </figure>
  );
}
