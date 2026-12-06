# Waraq Journal: writing articles

Articles are MDX files in this folder. No database, no CMS.

```
content/blog/<lang>/<category>/<anything>.mdx
```

- `<lang>`: `en` or `ar`
- `<category>`: `reading-culture`, `digital-libraries` or `engineering-journal`
- The folder **must match** `language` and `category` in the frontmatter, or the build fails with the file name.

## Add an English article

`content/blog/en/reading-culture/my-article.mdx`

```mdx
---
title: "How I Choose What to Read Next"
slug: "how-i-choose-what-to-read-next"
description: "A 50-170 character summary used for search results and social previews."
excerpt: "A 20-300 character teaser shown on cards."
publishedAt: "2026-12-10"
updatedAt: "2026-12-12"        # optional
author: "arthur"
category: "reading-culture"
tags: ["reading habit"]
language: "en"
coverImage: "/blog/my-article.jpg"   # optional, file in public/blog/
coverImageAlt: "Describe the image" # required when coverImage is set
coverImageWidth: 1200
coverImageHeight: 630
draft: false                   # flip to false to publish
featured: false
translationOf: "my-arabic-slug"  # optional: slug of the Arabic version
related: ["another-slug"]        # optional, same language
---

## First heading

Body text, **bold**, `code`, tables, lists, quotes.

```ts title="example.ts"
const answer: number = 42;
```

<Figure src="/blog/diagram.png" alt="What the diagram shows" width={1200} height={630} caption="Optional caption" />
```

## Add an Arabic article

Same format under `content/blog/ar/<category>/`, with `language: "ar"`. Write the
adapted article, not a mechanical translation. To link the two versions, set
`translationOf` to the other language's slug **on either file** (one side is enough).
Headings, TOC, direction and typography switch to RTL automatically.

## Rules enforced at build time

- `slug` is lowercase-hyphenated, unique per language, and not `category`, `about` or `feed.xml`.
- `description` is 50-170 characters, `excerpt` 20-300, `title` 5-120.
- `updatedAt` is not earlier than `publishedAt`.
- `draft` defaults to **true**. Drafts never appear in listings, category pages, the sitemap,
  the RSS feed, or as pages (404). They are also `noindex` as a second safeguard.

## Previewing drafts locally

```bash
BLOG_PREVIEW_DRAFTS=1 npm run dev
```

The flag is ignored when `NODE_ENV=production`, so it cannot leak drafts on a deployed site.

## Environment

- `NEXT_PUBLIC_SITE_URL` (optional): canonical origin. Defaults to `https://www.waraq.tech`.

## Publishing checklist

1. Facts verified (especially anything about Waraq's code, numbers, or history).
2. `draft: false`, `publishedAt` set, `updatedAt` only if changed later.
3. Cover image has meaningful alt text.
4. `npm run lint && npm run typecheck && npm run test:run`.
5. After deploy, submit `https://www.waraq.tech/sitemap.xml` in Google Search Console.
