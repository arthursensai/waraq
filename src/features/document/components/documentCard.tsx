import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { DocumentSchemaType } from "../documentSchema";
import DocumentCover from "./documentCover";

interface Document extends DocumentSchemaType {
  author_name: string;
  cover_url?: string | null;
}

interface DocumentCardProps {
  document: Document;
}

const DocumentCard = ({ document }: DocumentCardProps) => {
  const { id, title, description, author_name, cover_url } = document;

  return (
    <Link
      href={`/dashboard/documents/${id}`}
      className="group flex h-full w-full flex-col overflow-hidden rounded-xl border border-border bg-card transition-all duration-300 hover:border-border/80"
    >
      {/* Cover: fixed 3:4 box, the page inside keeps its own aspect ratio. */}
      <div className="relative aspect-3/4 w-full shrink-0 border-b border-border">
        <DocumentCover
          src={cover_url}
          title={title}
          sizes="(min-width: 1280px) 16vw, (min-width: 1024px) 20vw, (min-width: 768px) 25vw, (min-width: 640px) 33vw, 50vw"
        />
      </div>

      {/* Footer */}
      <div className="flex flex-1 items-start justify-between gap-2 bg-card p-3 sm:p-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
            {title}
          </h3>
          {author_name ? (
            <p className="truncate text-xs text-muted-foreground">
              {author_name}
            </p>
          ) : null}
          {description ? (
            <p className="hidden line-clamp-2 text-xs text-muted-foreground sm:block">
              {description}
            </p>
          ) : (
            <p className="hidden text-xs italic text-muted-foreground/50 sm:block">
              No description yet
            </p>
          )}
        </div>
        <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-1" />
      </div>
    </Link>
  );
};

export default DocumentCard;
