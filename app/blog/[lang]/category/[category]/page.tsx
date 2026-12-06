import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  LANGS,
  blogPath,
  isCategory,
  isLang,
} from "@/lib/blog/config";
import { t } from "@/lib/blog/i18n";
import { getActiveCategories, getPostsByCategory } from "@/lib/blog/content";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/blog/seo";
import { JsonLd } from "@/components/blog/json-ld";
import { LangBar } from "@/components/blog/shell";
import { LanguageSwitcher } from "@/components/blog/language-switcher";
import { PostCard } from "@/components/blog/post-card";
import Link from "next/link";

type Props = { params: Promise<{ lang: string; category: string }> };

export const dynamicParams = false;
// Only categories with visible posts get a page; empty ones return 404.
export const generateStaticParams = () =>
  LANGS.flatMap((lang) =>
    getActiveCategories(lang).map((category) => ({ lang, category }))
  );

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, category } = await params;
  if (!isLang(lang) || !isCategory(category)) return {};
  const d = t(lang);
  const other = LANGS.find((l) => l !== lang)!;
  const path = blogPath(lang, "category", category);
  return pageMetadata({
    lang,
    title: `${d.categories[category].name} | ${d.siteName}`,
    description: d.categories[category].description,
    path,
    alternates: {
      [lang]: path,
      ...(getPostsByCategory(other, category).length > 0
        ? { [other]: blogPath(other, "category", category) }
        : {}),
    },
  });
}

export default async function CategoryPage({ params }: Props) {
  const { lang, category } = await params;
  if (!isLang(lang) || !isCategory(category)) notFound();
  const posts = getPostsByCategory(lang, category);
  if (posts.length === 0) notFound();

  const d = t(lang);
  const other = LANGS.find((l) => l !== lang)!;
  const hasOther = getPostsByCategory(other, category).length > 0;
  const path = blogPath(lang, "category", category);

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: d.breadcrumbHome, path: blogPath(lang) },
          { name: d.categories[category].name, path },
        ])}
      />
      <LangBar>
        <LanguageSwitcher
          current={lang}
          targets={{
            [lang]: path,
            ...(hasOther ? { [other]: blogPath(other, "category", category) } : {}),
          }}
        />
      </LangBar>
      <div className="mx-auto max-w-4xl px-5 pb-8 pt-8">
        <nav aria-label="Breadcrumb" className="blog-ui text-sm text-muted-foreground">
          <Link href={blogPath(lang)} className="blog-link">
            {d.breadcrumbHome}
          </Link>{" "}
          <span aria-hidden="true">/</span> <span aria-current="page">{d.categories[category].name}</span>
        </nav>
        <h1 className="mt-4 text-4xl font-bold">{d.categories[category].name}</h1>
        <p className="mt-3 text-lg text-muted-foreground" style={{ fontFamily: "var(--blog-body)" }}>
          {d.categories[category].description}
        </p>
      </div>
      <div className="mx-auto grid max-w-4xl gap-10 px-5">
        {posts.map((p) => (
          <PostCard key={p.slug} post={p} headingLevel="h2" />
        ))}
      </div>
    </>
  );
}
