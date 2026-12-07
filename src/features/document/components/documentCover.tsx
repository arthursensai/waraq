"use client";

import { useState } from "react";
import Image from "next/image";
import { BookOpen } from "lucide-react";
import { cn } from "@/lib/utils";

interface DocumentCoverProps {
  src?: string | null;
  title: string;
  /** Passed to next/image so the browser downloads an appropriately sized file. */
  sizes: string;
  className?: string;
  priority?: boolean;
}

/**
 * A document's cover: the stored first-page image when there is one,
 * otherwise a polished placeholder. The parent decides the box size (this
 * fills it); `object-contain` keeps the whole page visible with its real
 * aspect ratio instead of cropping it.
 */
const DocumentCover = ({
  src,
  title,
  sizes,
  className,
  priority,
}: DocumentCoverProps) => {
  // Remember *which* src failed so a new src (e.g. after replacing the
  // cover) gets a fresh attempt without an effect.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;

  return (
    <div
      className={cn(
        "relative size-full overflow-hidden bg-linear-to-br from-muted/60 to-muted/20",
        className,
      )}
    >
      {showImage ? (
        <Image
          src={src as string}
          alt={`Cover of ${title}`}
          fill
          sizes={sizes}
          priority={priority}
          className="object-contain"
          onError={() => setFailedSrc(src as string)}
        />
      ) : (
        <div
          role="img"
          aria-label={`No cover for ${title}`}
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center"
        >
          <div className="rounded-full bg-muted p-3 text-muted-foreground">
            <BookOpen className="size-6" aria-hidden />
          </div>
          <p className="line-clamp-4 text-sm font-semibold text-foreground/90">
            {title}
          </p>
        </div>
      )}
    </div>
  );
};

export default DocumentCover;
