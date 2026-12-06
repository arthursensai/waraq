import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import GithubSlugger from "github-slugger";
import { frontmatterSchema, type Frontmatter } from "./schema";
import { CATEGORIES, LANGS, type Category, type Lang } from "./config";

export const CONTENT_DIR = path.join(process.cwd(), "content", "blog");

export type Heading = { id: string; text: string; depth: 2 | 3 };

export type Post = Frontmatter & {
  body: string;
  readingTime: number;
  headings: Heading[];
  filePath: string;
};

const WORDS_PER_MINUTE: Record<Lang, number> = { en: 220, ar: 180 };

/**
 * Drafts are visible only when BLOG_PREVIEW_DRAFTS=1 AND we are not in
 * production, so a misconfigured env var can never leak a draft publicly.
 */
export const shouldIncludeDrafts = () =>
  process.env.NODE_ENV !== "production" &&
  process.env.BLOG_PREVIEW_DRAFTS === "1";

export function estimateReadingTime(body: string, lang: Lang): number {
  const text = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`|\[\]()-]/g, " ");
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE[lang]));
}

const stripInline = (s: string) =>
  s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_]/g, "")
    .trim();

/** Mirrors rehype-slug (github-slugger) so TOC anchors match rendered ids. */
export function extractHeadings(body: string): Heading[] {
  const slugger = new GithubSlugger();
  const headings: Heading[] = [];
  let inFence = false;
  for (const line of body.split("\n")) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const text = stripInline(m[2]);
    headings.push({
      id: slugger.slug(text),
      text,
      depth: m[1].length as 2 | 3,
    });
  }
  return headings;
}

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return walk(full);
    return /\.mdx?$/.test(e.name) ? [full] : [];
  });
}

export function parsePost(filePath: string, contentDir = CONTENT_DIR): Post {
  const rel = path.relative(contentDir, filePath).split(path.sep);
  const raw = fs.readFileSync(filePath, "utf8");
  const { data, content } = matter(raw);
  const parsed = frontmatterSchema.safeParse(data);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid frontmatter in ${rel.join("/")}:\n${issues}`);
  }
  const fm = parsed.data;
  // Folder layout is content/blog/<lang>/<category>/<file>.mdx
  if (rel[0] !== fm.language) {
    throw new Error(
      `${rel.join("/")}: language "${fm.language}" does not match folder "${rel[0]}"`
    );
  }
  if (rel[1] !== fm.category) {
    throw new Error(
      `${rel.join("/")}: category "${fm.category}" does not match folder "${rel[1]}"`
    );
  }
  return {
    ...fm,
    body: content,
    readingTime: estimateReadingTime(content, fm.language),
    headings: extractHeadings(content),
    filePath,
  };
}

let cache: Post[] | null = null;

export type LoadOptions = { dir?: string; includeDrafts?: boolean };

/** Loads and validates every post. Throws on invalid content or duplicate slugs. */
export function loadAllPosts(opts: LoadOptions = {}): Post[] {
  const dir = opts.dir ?? CONTENT_DIR;
  const includeDrafts = opts.includeDrafts ?? shouldIncludeDrafts();
  const useCache = !opts.dir && process.env.NODE_ENV === "production";
  if (useCache && cache) return filterDrafts(cache, includeDrafts);

  // Only <dir>/<lang>/** is content; files at the top level (e.g. README.md) are ignored.
  const all = LANGS.flatMap((l) => walk(path.join(dir, l))).map((f) =>
    parsePost(f, dir)
  );
  const seen = new Set<string>();
  for (const p of all) {
    const key = `${p.language}/${p.slug}`;
    if (seen.has(key)) throw new Error(`Duplicate slug "${key}"`);
    seen.add(key);
  }
  if (useCache) cache = all;
  return filterDrafts(all, includeDrafts);
}

const filterDrafts = (posts: Post[], includeDrafts: boolean) =>
  (includeDrafts ? posts : posts.filter((p) => !p.draft)).sort((a, b) =>
    b.publishedAt.localeCompare(a.publishedAt)
  );

export const getPosts = (lang: Lang, opts?: LoadOptions) =>
  loadAllPosts(opts).filter((p) => p.language === lang);

export const getPost = (lang: Lang, slug: string, opts?: LoadOptions) =>
  getPosts(lang, opts).find((p) => p.slug === slug) ?? null;

export const getPostsByCategory = (
  lang: Lang,
  category: Category,
  opts?: LoadOptions
) => getPosts(lang, opts).filter((p) => p.category === category);

export const getFeatured = (lang: Lang, opts?: LoadOptions) => {
  const posts = getPosts(lang, opts);
  return posts.find((p) => p.featured) ?? posts[0] ?? null;
};

/** Categories that have at least one visible post in this language. */
export const getActiveCategories = (lang: Lang, opts?: LoadOptions) =>
  CATEGORIES.filter((c) => getPostsByCategory(lang, c, opts).length > 0);

/** Counterpart of `post` in the other language, if it exists and is visible. */
export function getTranslation(post: Post, opts?: LoadOptions): Post | null {
  const other = LANGS.find((l) => l !== post.language)!;
  const candidates = getPosts(other, opts);
  return (
    candidates.find(
      (c) =>
        (post.translationOf && c.slug === post.translationOf) ||
        c.translationOf === post.slug
    ) ?? null
  );
}

export function getRelated(post: Post, limit = 3, opts?: LoadOptions): Post[] {
  const pool = getPosts(post.language, opts).filter((p) => p.slug !== post.slug);
  const explicit = post.related
    .map((s) => pool.find((p) => p.slug === s))
    .filter((p): p is Post => !!p);
  const score = (p: Post) =>
    (p.category === post.category ? 2 : 0) +
    p.tags.filter((t) => post.tags.includes(t)).length;
  const rest = pool
    .filter((p) => !explicit.includes(p))
    .map((p) => ({ p, s: score(p) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.p);
  return [...explicit, ...rest].slice(0, limit);
}

export const getEngineeringPosts = (lang: Lang, opts?: LoadOptions) =>
  getPostsByCategory(lang, "engineering-journal", opts);
