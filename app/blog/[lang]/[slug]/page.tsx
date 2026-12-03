import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { LANGS, LANG_META, blogPath, isLang } from "@/lib/blog/config";
import { t } from "@/lib/blog/i18n";
import { formatDate } from "@/lib/blog/format";
import {
  getPost,
  getRelated,
  getTranslation,
  loadAllPosts,
} from "@/lib/blog/content";
import {
  articleJsonLd,
  breadcrumbJsonLd,
  pageMetadata,
} from "@/lib/blog/seo";
import { JsonLd } from "@/components/blog/json-ld";
import { LangBar } from "@/components/blog/shell";
import { LanguageSwitcher } from "@/components/blog/language-switcher";
import { MdxContent } from "@/components/blog/mdx";
import { Toc } from "@/components/blog/toc";
import { PostCard } from "@/components/blog/post-card";
import { AuthorBox } from "@/components/blog/author-box";
import { WaraqCta } from "@/components/blog/waraq-cta";

type Props = { params: Promise<{ lang: string; slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () =>
  loadAllPosts().map((p) => ({ lang: p.language, slug: p.slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!isLang(lang)) return {};
  const post = getPost(lang, slug);
  if (!post) return {};
  const translation = getTranslation(post);
  const path = blogPath(lang, slug);
  const meta = pageMetadata({
    lang,
    title: `${post.title} | ${t(lang).siteName}`,
    description: post.description,
    path,
    alternates: {
      [lang]: path,
      ...(translation
        ? { [translation.language]: blogPath(translation.language, translation.slug) }
        : {}),
    },
    type: "article",
    publishedTime: post.publishedAt,
    modifiedTime: post.updatedAt,
    tags: post.tags,
    image: post.coverImage
      ? {
          url: post.coverImage,
          alt: post.coverImageAlt ?? post.title,
          width: post.coverImageWidth,
          height: post.coverImageHeight,
        }
      : undefined,
  });
  // Drafts only render in local preview; never let them be indexed.
  return post.draft ? { ...meta, robots: { index: false, follow: false } } : meta;
}

export default async function ArticlePage({ params }: Props) {
  const { lang, slug } = await params;
  if (!isLang(lang)) notFound();
  const post = getPost(lang, slug);
  if (!post) notFound();

  const d = t(lang);
  const translation = getTranslation(post);
  const related = getRelated(post);
  const categoryName = d.categories[post.category].name;
  const showUpdated = post.updatedAt && post.updatedAt !== post.publishedAt;
  const other = LANGS.find((l) => l !== lang)!;

  const crumbs = [
    { name: d.breadcrumbHome, path: blogPath(lang) },
    { name: categoryName, path: blogPath(lang, "category", post.category) },
    { name: post.title, path: blogPath(lang, post.slug) },
  ];

  return (
    <>
      <JsonLd data={[articleJsonLd(post), breadcrumbJsonLd(crumbs)]} />
      <LangBar>
        <LanguageSwitcher
          current={lang}
          targets={{
            [lang]: blogPath(lang, slug),
            ...(translation
              ? { [other]: blogPath(other, translation.slug) }
              : {}),
          }}
        />
      </LangBar>

      <article className="mx-auto max-w-6xl px-5 pt-6">
        {post.draft && (
          <p role="status" className="blog-ui mb-6 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
            Draft preview — not published, excluded from sitemap, feed and search.
          </p>
        )}
        <header className="max-w-3xl">
          <nav aria-label="Breadcrumb" className="blog-ui text-sm text-muted-foreground">
            <ol className="flex flex-wrap items-center gap-x-2">
              {crumbs.slice(0, 2).map((c) => (
                <li key={c.path} className="flex items-center gap-2">
                  <Link href={c.path} className="blog-link">
                    {c.name}
                  </Link>
                  <span aria-hidden="true">/</span>
                </li>
              ))}
              <li aria-current="page" className="truncate">
                {post.title}
              </li>
            </ol>
          </nav>
          <p className="blog-ui mt-6 text-xs font-semibold uppercase tracking-wide text-primary">
            <Link href={blogPath(lang, "category", post.category)} className="hover:underline">
              {categoryName}
            </Link>
          </p>
          <h1 className="mt-2 text-4xl font-bold leading-tight sm:text-5xl">
            {post.title}
          </h1>
          <p className="mt-4 text-xl leading-relaxed text-muted-foreground" style={{ fontFamily: "var(--blog-body)" }}>
            {post.description}
          </p>
          <p className="blog-ui mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span>
              {d.by}{" "}
              <Link href={blogPath(lang, "about")} className="blog-link font-semibold text-foreground">
                Mohammed Ait Sidi Bah
              </Link>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {d.published}{" "}
              <time dateTime={post.publishedAt}>{formatDate(post.publishedAt, lang)}</time>
            </span>
            {showUpdated && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {d.updated}{" "}
                  <time dateTime={post.updatedAt}>{formatDate(post.updatedAt!, lang)}</time>
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{d.minRead(post.readingTime)}</span>
          </p>
          {translation && (
            <p className="blog-ui mt-3 text-sm">
              {d.availableIn}{" "}
              <Link
                href={blogPath(other, translation.slug)}
                hrefLang={other}
                lang={other}
                className="blog-link font-semibold"
              >
                {LANG_META[other].label}
              </Link>
            </p>
          )}
        </header>

        {post.coverImage && (
          <Image
            src={post.coverImage}
            alt={post.coverImageAlt ?? ""}
            width={post.coverImageWidth ?? 1200}
            height={post.coverImageHeight ?? 630}
            priority
            sizes="(min-width: 1152px) 1100px, 100vw"
            className="mt-10 h-auto w-full rounded-md border border-border"
          />
        )}

        <div className="mt-10 grid gap-10 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <div className="lg:order-1">
            <Toc headings={post.headings} lang={lang} />
          </div>
          <div className="min-w-0 lg:order-2">
            <MdxContent source={post.body} />
          </div>
        </div>
      </article>

      <div className="mx-auto mt-16 max-w-3xl space-y-6 px-5">
        <AuthorBox lang={lang} />
        <WaraqCta lang={lang} source={`article:${post.slug}`} />
      </div>

      {related.length > 0 && (
        <section aria-labelledby="related-h" className="mx-auto mt-20 max-w-6xl px-5">
          <h2 id="related-h" className="mb-6 text-2xl font-bold">
            {d.related}
          </h2>
          <div className="grid gap-x-10 gap-y-10 md:grid-cols-3">
            {related.map((p) => (
              <PostCard key={p.slug} post={p} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
