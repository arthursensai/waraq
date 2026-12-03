import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CATEGORIES, blogPath, isLang, type Lang } from "@/lib/blog/config";
import { t } from "@/lib/blog/i18n";
import { getFeatured, getPosts, getPostsByCategory } from "@/lib/blog/content";
import { pageMetadata, websiteJsonLd } from "@/lib/blog/seo";
import { JsonLd } from "@/components/blog/json-ld";
import { LangBar } from "@/components/blog/shell";
import { LanguageSwitcher } from "@/components/blog/language-switcher";
import { PostCard } from "@/components/blog/post-card";
import { AuthorBox } from "@/components/blog/author-box";
import { WaraqCta } from "@/components/blog/waraq-cta";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) return {};
  const d = t(lang);
  const hasPosts = getPosts(lang).length > 0;
  const meta = pageMetadata({
    lang,
    title: `${d.siteName} — ${d.heroTitle}`,
    description: d.tagline,
    path: blogPath(lang),
    alternates: { en: blogPath("en"), ar: blogPath("ar") },
  });
  // An empty publication would be a thin page: keep it out of the index.
  return hasPosts ? meta : { ...meta, robots: { index: false, follow: true } };
}

export default async function BlogHome({ params }: Props) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const d = t(lang);
  const posts = getPosts(lang);
  const featured = getFeatured(lang);
  const latest = posts.filter((p) => p !== featured).slice(0, 6);

  return (
    <>
      <JsonLd data={websiteJsonLd(lang)} />
      <LangBar>
        <LanguageSwitcher
          current={lang}
          targets={{ en: blogPath("en"), ar: blogPath("ar") }}
        />
      </LangBar>

      <section className="mx-auto max-w-4xl px-5 pb-12 pt-10 sm:pt-16">
        <p className="blog-ui text-sm font-semibold uppercase tracking-wide text-primary">
          {d.heroEyebrow}
        </p>
        <h1 className="mt-3 text-4xl font-bold leading-tight sm:text-5xl">
          {d.heroTitle}
        </h1>
        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground" style={{ fontFamily: "var(--blog-body)" }}>
          {d.heroText}
        </p>
      </section>

      {posts.length === 0 ? (
        <p className="blog-ui mx-auto max-w-4xl px-5 text-muted-foreground">
          {d.noPosts}
        </p>
      ) : (
        <div className="mx-auto max-w-6xl space-y-20 px-5">
          {featured && (
            <section aria-labelledby="featured-h">
              <h2 id="featured-h" className="blog-ui mb-6 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                {d.featured}
              </h2>
              <PostCard post={featured} variant="featured" headingLevel="h3" />
            </section>
          )}

          {latest.length > 0 && (
            <section aria-labelledby="latest-h">
              <h2 id="latest-h" className="blog-ui mb-6 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                {d.latest}
              </h2>
              <div className="grid gap-x-10 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
                {latest.map((p) => (
                  <PostCard key={p.slug} post={p} />
                ))}
              </div>
            </section>
          )}

          {CATEGORIES.map((c) => {
            const list = getPostsByCategory(lang, c).slice(0, 3);
            if (list.length === 0) return null;
            return (
              <section key={c} aria-labelledby={`cat-${c}`}>
                <div className="mb-6 flex items-end justify-between gap-4 border-b border-border pb-3">
                  <div>
                    <h2 id={`cat-${c}`} className="text-2xl font-bold">
                      {d.categories[c].name}
                    </h2>
                    <p className="blog-ui mt-1 text-sm text-muted-foreground">
                      {d.categories[c].description}
                    </p>
                  </div>
                  <Link
                    href={blogPath(lang, "category", c)}
                    className="blog-ui blog-link shrink-0 text-sm"
                  >
                    {d.allArticles}
                  </Link>
                </div>
                <div className="grid gap-x-10 gap-y-10 md:grid-cols-3">
                  {list.map((p) => (
                    <PostCard key={p.slug} post={p} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <div className="mx-auto mt-20 grid max-w-6xl gap-6 px-5 md:grid-cols-2">
        <AuthorBox lang={lang} />
        <section
          aria-labelledby="follow-h"
          className="blog-ui rounded-lg border border-border bg-card p-6"
        >
          <h2 id="follow-h" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {d.newsletterTitle}
          </h2>
          <p className="mt-2 leading-relaxed text-muted-foreground">
            {d.newsletterText}
          </p>
          <p className="mt-4">
            <a href={`/blog/${lang}/feed.xml`} className="blog-link font-semibold text-primary">
              {d.nav.feed}
            </a>
          </p>
        </section>
      </div>
      <div className="mx-auto mt-6 max-w-6xl px-5">
        <WaraqCta lang={lang} source="home" />
      </div>
    </>
  );
}
