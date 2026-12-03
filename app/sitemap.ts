import type { MetadataRoute } from "next";
import { LANGS, absoluteUrl, blogPath } from "@/lib/blog/config";
import {
  getActiveCategories,
  getPosts,
  getTranslation,
} from "@/lib/blog/content";
import { isHomeIndexable } from "@/lib/blog/home-seo";

/**
 * Covers the blog only. The rest of the app is behind authentication (see
 * proxy.ts) except the landing page, which is added explicitly.
 * Drafts never appear: getPosts() excludes them in production.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const entries: MetadataRoute.Sitemap = [
    { url: absoluteUrl("/"), changeFrequency: "monthly", priority: 1 },
  ];

  for (const lang of LANGS) {
    const posts = getPosts(lang);
    const aboutAlt = Object.fromEntries(
      LANGS.map((l) => [l, absoluteUrl(blogPath(l, "about"))])
    );
    entries.push({
      url: absoluteUrl(blogPath(lang, "about")),
      changeFrequency: "yearly",
      priority: 0.6,
      alternates: { languages: aboutAlt },
    });
    if (!isHomeIndexable(posts.length)) continue; // noindex homes are not listed

    entries.push({
      url: absoluteUrl(blogPath(lang)),
      lastModified: posts[0].updatedAt ?? posts[0].publishedAt,
      changeFrequency: "weekly",
      priority: 0.8,
    });
    for (const c of getActiveCategories(lang)) {
      entries.push({
        url: absoluteUrl(blogPath(lang, "category", c)),
        changeFrequency: "weekly",
        priority: 0.5,
      });
    }
    for (const p of posts) {
      const tr = getTranslation(p);
      entries.push({
        url: absoluteUrl(blogPath(lang, p.slug)),
        lastModified: p.updatedAt ?? p.publishedAt,
        changeFrequency: "monthly",
        priority: 0.7,
        ...(tr
          ? {
              alternates: {
                languages: {
                  [p.language]: absoluteUrl(blogPath(p.language, p.slug)),
                  [tr.language]: absoluteUrl(blogPath(tr.language, tr.slug)),
                },
              },
            }
          : {}),
      });
    }
  }
  return entries;
}
