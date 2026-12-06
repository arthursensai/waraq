import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  estimateReadingTime,
  extractHeadings,
  getPost,
  getPosts,
  getRelated,
  getTranslation,
  loadAllPosts,
} from "./content";
import { buildAlternates, articleJsonLd } from "./seo";

let dir: string;

const fm = (o: Record<string, unknown>) =>
  "---\n" +
  Object.entries({
    title: "A valid test title",
    description:
      "A description that is comfortably longer than fifty characters for validation.",
    excerpt: "A short excerpt that is long enough.",
    publishedAt: "2026-01-10",
    category: "digital-libraries",
    language: "en",
    draft: false,
    ...o,
  })
    .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
    .join("\n") +
  "\n---\n";

const write = (rel: string, front: Record<string, unknown>, body = "## One\n\nText\n\n## Two\n\n### Three\n") => {
  const f = path.join(dir, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, fm(front) + body);
};

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-"));
  write("en/digital-libraries/a.mdx", { slug: "a", tags: ["x"], translationOf: "a-ar" });
  write("en/digital-libraries/b.mdx", { slug: "b", tags: ["x"], publishedAt: "2026-02-01" });
  write("en/digital-libraries/draft.mdx", { slug: "draft", draft: true });
  write("ar/digital-libraries/a-ar.mdx", { slug: "a-ar", language: "ar", translationOf: "a" });
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const opts = () => ({ dir, includeDrafts: false });

describe("content loader", () => {
  it("excludes drafts from every query by default", () => {
    expect(getPosts("en", opts()).map((p) => p.slug)).toEqual(["b", "a"]);
    expect(getPost("en", "draft", opts())).toBeNull();
  });

  it("includes drafts only when explicitly asked", () => {
    expect(loadAllPosts({ dir, includeDrafts: true }).some((p) => p.slug === "draft")).toBe(true);
  });

  it("sorts newest first", () => {
    expect(getPosts("en", opts())[0].slug).toBe("b");
  });

  it("links translations in both directions", () => {
    const en = getPost("en", "a", opts())!;
    const ar = getPost("ar", "a-ar", opts())!;
    expect(getTranslation(en, opts())?.slug).toBe("a-ar");
    expect(getTranslation(ar, opts())?.slug).toBe("a");
  });

  it("returns no translation when none exists", () => {
    expect(getTranslation(getPost("en", "b", opts())!, opts())).toBeNull();
  });

  it("finds related posts by category and tags, never itself", () => {
    const rel = getRelated(getPost("en", "a", opts())!, 3, opts());
    expect(rel.map((p) => p.slug)).toEqual(["b"]);
  });

  it("rejects invalid frontmatter with the file name in the message", () => {
    write("en/digital-libraries/bad.mdx", { slug: "Bad Slug" });
    expect(() => loadAllPosts({ dir, includeDrafts: false })).toThrow(/bad\.mdx/);
    fs.rmSync(path.join(dir, "en/digital-libraries/bad.mdx"));
  });

  it("rejects reserved slugs", () => {
    write("en/digital-libraries/r.mdx", { slug: "about" });
    expect(() => loadAllPosts({ dir })).toThrow(/reserved/);
    fs.rmSync(path.join(dir, "en/digital-libraries/r.mdx"));
  });

  it("rejects a language that disagrees with the folder", () => {
    write("en/digital-libraries/wrong.mdx", { slug: "wrong", language: "ar" });
    expect(() => loadAllPosts({ dir })).toThrow(/does not match folder/);
    fs.rmSync(path.join(dir, "en/digital-libraries/wrong.mdx"));
  });

  it("rejects duplicate slugs within a language", () => {
    write("en/digital-libraries/dup.mdx", { slug: "a" });
    expect(() => loadAllPosts({ dir })).toThrow(/Duplicate/);
    fs.rmSync(path.join(dir, "en/digital-libraries/dup.mdx"));
  });

  it("requires alt text for cover images", () => {
    write("en/digital-libraries/c.mdx", { slug: "c", coverImage: "/blog/c.jpg" });
    expect(() => loadAllPosts({ dir })).toThrow(/coverImageAlt/);
    fs.rmSync(path.join(dir, "en/digital-libraries/c.mdx"));
  });
});

describe("headings and reading time", () => {
  it("extracts h2/h3 and ignores fenced code", () => {
    const body = "## First\n```\n## not a heading\n```\n### Second `code`\n#### skip\n";
    expect(extractHeadings(body)).toEqual([
      { id: "first", text: "First", depth: 2 },
      { id: "second-code", text: "Second code", depth: 3 },
    ]);
  });

  it("disambiguates repeated headings like rehype-slug", () => {
    const ids = extractHeadings("## Same\n## Same\n").map((h) => h.id);
    expect(ids).toEqual(["same", "same-1"]);
  });

  it("keeps Arabic heading ids", () => {
    expect(extractHeadings("## مرحبا بالعالم\n")[0].id).toBe("مرحبا-بالعالم");
  });

  it("never returns less than one minute and ignores code blocks", () => {
    expect(estimateReadingTime("short", "en")).toBe(1);
    const code = "```\n" + "word ".repeat(5000) + "\n```";
    expect(estimateReadingTime(code, "en")).toBe(1);
    expect(estimateReadingTime("word ".repeat(440), "en")).toBe(2);
  });
});

describe("seo helpers", () => {
  it("adds hreflang and x-default only when a translation exists", () => {
    const one = buildAlternates("/blog/en/a", { en: "/blog/en/a" });
    expect(one.languages).toBeUndefined();
    const both = buildAlternates("/blog/en/a", { en: "/blog/en/a", ar: "/blog/ar/b" });
    expect(both.languages).toMatchObject({
      en: "https://www.waraq.tech/blog/en/a",
      ar: "https://www.waraq.tech/blog/ar/b",
      "x-default": "https://www.waraq.tech/blog/en/a",
    });
    expect(both.canonical).toBe("https://www.waraq.tech/blog/en/a");
  });

  it("only emits dateModified when updatedAt exists", () => {
    const post = getPost("en", "a", opts())!;
    expect(articleJsonLd(post)).not.toHaveProperty("dateModified");
    expect(articleJsonLd({ ...post, updatedAt: "2026-03-01" })).toHaveProperty(
      "dateModified",
      "2026-03-01"
    );
  });
});

describe("repository content", () => {
  it("every real article validates and published samples are visible", () => {
    const all = loadAllPosts({ includeDrafts: true });
    expect(all.length).toBeGreaterThan(0);
    const published = all.filter((p) => !p.draft);
    expect(new Set(published.map((p) => `${p.language}/${p.slug}`))).toEqual(
      new Set([
        "ar/how-to-build-your-own-digital-library",
        "en/how-to-build-your-own-digital-library",
      ]),
    );

    const visible = loadAllPosts({ includeDrafts: false });
    expect(visible).toHaveLength(2);
    expect(visible.every((p) => !p.draft)).toBe(true);
  });
});

describe("content root", () => {
  it("ignores documentation files outside language folders", () => {
    fs.writeFileSync(path.join(dir, "README.md"), "# not an article\n");
    expect(() => loadAllPosts({ dir })).not.toThrow();
    fs.rmSync(path.join(dir, "README.md"));
  });
});
