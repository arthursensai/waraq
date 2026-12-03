import type { Metadata } from "next";
import {
  AUTHOR,
  LANG_META,
  LANGS,
  SITE_URL,
  absoluteUrl,
  blogPath,
  type Lang,
} from "./config";
import { t } from "./i18n";
import type { Post } from "./content";

type AltMap = Partial<Record<Lang, string>>;

/** Builds canonical + hreflang. Only languages present in `alternates` are listed. */
export function buildAlternates(canonical: string, alternates: AltMap) {
  const languages: Record<string, string> = {};
  for (const l of LANGS) {
    const p = alternates[l];
    if (p) languages[l] = absoluteUrl(p);
  }
  // hreflang only makes sense when at least two language versions exist.
  if (Object.keys(languages).length < 2) {
    return { canonical: absoluteUrl(canonical), languages: undefined };
  }
  languages["x-default"] = absoluteUrl(alternates.en ?? Object.values(alternates)[0]!);
  return { canonical: absoluteUrl(canonical), languages };
}

export function pageMetadata(args: {
  lang: Lang;
  title: string;
  description: string;
  path: string;
  alternates?: AltMap;
  type?: "website" | "article";
  image?: { url: string; alt: string; width?: number; height?: number };
  publishedTime?: string;
  modifiedTime?: string;
  tags?: string[];
}): Metadata {
  const { lang, title, description, path, image } = args;
  const url = absoluteUrl(path);
  const images = image
    ? [
        {
          url: absoluteUrl(image.url),
          alt: image.alt,
          width: image.width,
          height: image.height,
        },
      ]
    : undefined;
  return {
    metadataBase: new URL(SITE_URL),
    title,
    description,
    alternates: buildAlternates(path, args.alternates ?? { [lang]: path }),
    openGraph: {
      type: args.type ?? "website",
      url,
      title,
      description,
      siteName: t(lang).siteName,
      locale: LANG_META[lang].ogLocale,
      images,
      ...(args.type === "article"
        ? {
            publishedTime: args.publishedTime,
            modifiedTime: args.modifiedTime,
            authors: [AUTHOR.name],
            tags: args.tags,
          }
        : {}),
    },
    twitter: {
      card: images ? "summary_large_image" : "summary",
      title,
      description,
      images: images?.map((i) => i.url),
    },
  };
}

export const personJsonLd = () => ({
  "@type": "Person",
  "@id": absoluteUrl(`${blogPath("en", "about")}#person`),
  name: AUTHOR.name,
  alternateName: AUTHOR.alias,
  url: absoluteUrl(blogPath("en", "about")),
  sameAs: [
    AUTHOR.links.github,
    AUTHOR.links.linkedin,
    AUTHOR.links.portfolio,
  ],
  jobTitle: "Full-stack developer",
});

export function articleJsonLd(post: Post) {
  const url = absoluteUrl(blogPath(post.language, post.slug));
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    inLanguage: post.language,
    url,
    mainEntityOfPage: url,
    datePublished: post.publishedAt,
    ...(post.updatedAt ? { dateModified: post.updatedAt } : {}),
    author: personJsonLd(),
    publisher: { "@type": "Organization", name: "Waraq", url: SITE_URL },
    keywords: post.tags.join(", ") || undefined,
    ...(post.coverImage ? { image: absoluteUrl(post.coverImage) } : {}),
  };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: absoluteUrl(it.path),
    })),
  };
}

export const websiteJsonLd = (lang: Lang) => ({
  "@context": "https://schema.org",
  "@type": "Blog",
  name: t(lang).siteName,
  description: t(lang).tagline,
  url: absoluteUrl(blogPath(lang)),
  inLanguage: lang,
  publisher: { "@type": "Organization", name: "Waraq", url: SITE_URL },
});

export const profileJsonLd = () => ({
  "@context": "https://schema.org",
  ...personJsonLd(),
});
