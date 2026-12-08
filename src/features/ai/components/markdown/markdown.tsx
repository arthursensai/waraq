"use client";

import { Children, isValidElement, memo, useMemo, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { CodeBlock } from "./codeBlock";
import { safeUrl } from "./safeUrl";

const textOf = (node: ReactNode): string =>
  Children.toArray(node)
    .map((c) => (typeof c === "string" || typeof c === "number" ? String(c) : isValidElement(c) ? textOf((c.props as { children?: ReactNode }).children) : ""))
    .join("");

// `dir="auto"` lets every block pick its own direction, so Arabic answers (or
// Arabic quotes inside an English answer) lay out right-to-left correctly.
const buildComponents = (streaming: boolean): Components => ({
  p: (p) => <p dir="auto" className="my-3 first:mt-0 last:mb-0" {...strip(p)} />,
  h1: (p) => <h2 dir="auto" className="mb-2 mt-6 font-serif text-xl font-semibold first:mt-0" {...strip(p)} />,
  h2: (p) => <h3 dir="auto" className="mb-2 mt-5 font-serif text-lg font-semibold first:mt-0" {...strip(p)} />,
  h3: (p) => <h4 dir="auto" className="mb-1.5 mt-4 text-base font-semibold first:mt-0" {...strip(p)} />,
  h4: (p) => <h5 dir="auto" className="mb-1 mt-3 text-sm font-semibold first:mt-0" {...strip(p)} />,
  h5: (p) => <h5 dir="auto" className="mb-1 mt-3 text-sm font-semibold first:mt-0" {...strip(p)} />,
  h6: (p) => <h5 dir="auto" className="mb-1 mt-3 text-sm font-semibold first:mt-0" {...strip(p)} />,
  strong: (p) => <strong className="font-semibold" {...strip(p)} />,
  em: (p) => <em className="italic" {...strip(p)} />,
  ul: (p) => <ul dir="auto" className="my-3 list-disc space-y-1 ps-6 marker:text-muted-foreground" {...strip(p)} />,
  ol: (p) => <ol dir="auto" className="my-3 list-decimal space-y-1 ps-6 marker:text-muted-foreground" {...strip(p)} />,
  li: (p) => <li dir="auto" className="ps-1 [&>ol]:my-1 [&>p]:my-1 [&>ul]:my-1" {...strip(p)} />,
  blockquote: (p) => (
    <blockquote dir="auto" className="my-4 border-s-2 border-primary/30 ps-4 text-muted-foreground" {...strip(p)} />
  ),
  hr: () => <hr className="my-5 border-border" />,
  a: ({ href, children }) => {
    const url = safeUrl(href);
    return url ? (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer nofollow ugc"
        className="break-words text-primary underline underline-offset-2 hover:no-underline"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    );
  },
  // Remote images are never loaded from model output: image URLs are a known
  // way to leak data to a third party. The alt text is shown instead.
  img: ({ alt }) => (alt ? <span className="text-muted-foreground">[{alt}]</span> : null),
  table: (p) => (
    <div className="my-4 overflow-x-auto rounded-md border border-border" tabIndex={0} role="region" aria-label="Table">
      <table className="w-full min-w-max border-collapse text-sm" {...strip(p)} />
    </div>
  ),
  thead: (p) => <thead className="bg-muted/60" {...strip(p)} />,
  th: (p) => <th dir="auto" className="border-b border-border px-3 py-2 text-start font-semibold" {...strip(p)} />,
  td: (p) => <td dir="auto" className="border-t border-border px-3 py-2 align-top" {...strip(p)} />,
  code: ({ className, children }) => (
    <code className={cn("rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em] break-words", className)}>{children}</code>
  ),
  pre: ({ children }) => {
    const child = Children.toArray(children)[0];
    const props = isValidElement(child) ? (child.props as { className?: string; children?: ReactNode }) : {};
    const language = /language-([\w+#-]+)/.exec(props.className ?? "")?.[1];
    const code = textOf(props.children).replace(/\n$/, "");
    return <CodeBlock code={code} language={language} highlight={!streaming} />;
  },
});

// react-markdown passes `node` (and a `ref`) which must not reach the DOM.
function strip<P extends { node?: unknown }>(props: P): Omit<P, "node" | "ref"> {
  const rest = { ...props } as Record<string, unknown>;
  delete rest.node;
  delete rest.ref;
  return rest as Omit<P, "node" | "ref">;
}

const remarkPlugins = [remarkGfm];

/**
 * Renders model output as Markdown. Raw HTML in the text is NOT interpreted
 * (it is shown as plain text), links are restricted to http(s)/mailto, and
 * images are not loaded.
 */
export const Markdown = memo(function Markdown({
  content,
  streaming = false,
  className,
}: {
  content: string;
  streaming?: boolean;
  className?: string;
}) {
  const components = useMemo(() => buildComponents(streaming), [streaming]);
  return (
    <div className={cn("min-w-0 break-words text-[15px] leading-7", className)}>
      <ReactMarkdown remarkPlugins={remarkPlugins} components={components} urlTransform={safeUrl}>
        {content}
      </ReactMarkdown>
    </div>
  );
});
