import type { Metadata } from "next";
import { LANGS, blogPath, type Lang } from "./config";
import { t } from "./i18n";
import { pageMetadata } from "./seo";

/** Number of visible (published) posts per language. */
export type PostCounts = Record<Lang, number>;

/**
 * A language home is indexable, and belongs in the sitemap, only when it has
 * published posts. An empty publication would be a thin page.
 */
export const isHomeIndexable = (postCount: number) => postCount > 0;

/**
 * hreflang targets for a language home. A noindex page declares none, and an
 * indexable page lists only indexable languages. Every declared alternate is
 * therefore indexable and, being built by this same function, lists the page back.
 */
export function homeAlternatePaths(
  lang: Lang,
  counts: PostCounts
): Partial<Record<Lang, string>> {
  const paths: Partial<Record<Lang, string>> = {};
  if (!isHomeIndexable(counts[lang])) return paths;
  for (const l of LANGS) {
    if (isHomeIndexable(counts[l])) paths[l] = blogPath(l);
  }
  return paths;
}

export function homeMetadata(lang: Lang, counts: PostCounts): Metadata {
  const d = t(lang);
  const meta = pageMetadata({
    lang,
    title: `${d.siteName} — ${d.heroTitle}`,
    description: d.tagline,
    path: blogPath(lang),
    alternates: homeAlternatePaths(lang, counts),
  });
  return isHomeIndexable(counts[lang])
    ? meta
    : { ...meta, robots: { index: false, follow: true } };
}
