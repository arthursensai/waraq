import Link from "next/link";
import Image from "next/image";
import { blogPath } from "@/lib/blog/config";
import { formatDate } from "@/lib/blog/format";
import { t } from "@/lib/blog/i18n";
import type { Post } from "@/lib/blog/content";

export function PostCard({
  post,
  variant = "list",
  headingLevel = "h3",
}: {
  post: Post;
  variant?: "list" | "featured";
  headingLevel?: "h2" | "h3";
}) {
  const d = t(post.language);
  const Heading = headingLevel;
  const href = blogPath(post.language, post.slug);
  const featured = variant === "featured";
  return (
    <article className={featured ? "grid gap-6 md:grid-cols-2 md:items-center" : ""}>
      {featured && post.coverImage && (
        <Link href={href} tabIndex={-1} aria-hidden="true">
          <Image
            src={post.coverImage}
            alt=""
            width={post.coverImageWidth ?? 1200}
            height={post.coverImageHeight ?? 630}
            sizes="(min-width: 768px) 50vw, 100vw"
            className="h-auto w-full rounded-md border border-border"
          />
        </Link>
      )}
      <div>
        <p className="blog-ui text-xs font-semibold uppercase tracking-wide text-primary">
          <Link
            href={blogPath(post.language, "category", post.category)}
            className="hover:underline"
          >
            {d.categories[post.category].name}
          </Link>
        </p>
        <Heading
          className={
            featured
              ? "mt-2 text-3xl font-bold leading-tight md:text-4xl"
              : "mt-1.5 text-xl font-bold leading-snug"
          }
        >
          <Link href={href} className="hover:text-primary">
            {post.title}
          </Link>
        </Heading>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground" style={{ fontFamily: "var(--blog-body)" }}>
          {post.excerpt}
        </p>
        <p className="blog-ui mt-3 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
          <time dateTime={post.publishedAt}>
            {formatDate(post.publishedAt, post.language)}
          </time>
          <span aria-hidden="true">·</span>
          <span>{d.minRead(post.readingTime)}</span>
        </p>
      </div>
    </article>
  );
}
