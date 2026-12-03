import type { Heading } from "@/lib/blog/content";
import { t } from "@/lib/blog/i18n";
import type { Lang } from "@/lib/blog/config";

function List({ headings }: { headings: Heading[] }) {
  return (
    <ol className="blog-toc">
      {headings.map((h) => (
        <li key={h.id} data-depth={h.depth}>
          <a href={`#${h.id}`}>{h.text}</a>
        </li>
      ))}
    </ol>
  );
}

/** Collapsible on small screens, sticky sidebar on large ones. No JavaScript. */
export function Toc({ headings, lang }: { headings: Heading[]; lang: Lang }) {
  if (headings.length < 3) return null;
  const label = t(lang).toc;
  return (
    <>
      <details className="blog-ui mb-8 rounded-md border border-border p-4 lg:hidden">
        <summary className="cursor-pointer text-sm font-semibold">{label}</summary>
        <nav aria-label={label} className="mt-2">
          <List headings={headings} />
        </nav>
      </details>
      <nav
        aria-label={label}
        className="blog-ui sticky top-24 hidden max-h-[calc(100vh-8rem)] overflow-y-auto lg:block"
      >
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        <List headings={headings} />
      </nav>
    </>
  );
}
