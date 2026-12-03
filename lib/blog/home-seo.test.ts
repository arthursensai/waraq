import { describe, expect, it } from "vitest";
import { LANGS, absoluteUrl, blogPath, type Lang } from "./config";
import {
  homeAlternatePaths,
  homeMetadata,
  isHomeIndexable,
  type PostCounts,
} from "./home-seo";

type Page = {
  indexable: boolean;
  canonical: string | undefined;
  languages: Record<string, string> | undefined;
};

const url = (l: Lang) => absoluteUrl(blogPath(l));

function pageOf(lang: Lang, counts: PostCounts): Page {
  const meta = homeMetadata(lang, counts);
  const alt = meta.alternates as unknown as
    | { canonical?: string; languages?: Record<string, string> }
    | undefined;
  const robots = meta.robots as unknown as { index?: boolean } | undefined;
  return {
    indexable: robots?.index !== false,
    canonical: alt?.canonical,
    languages: alt?.languages,
  };
}

const BOTH = { en: url("en"), ar: url("ar"), "x-default": url("en") };

const SCENARIOS: {
  name: string;
  counts: PostCounts;
  indexable: Record<Lang, boolean>;
  languages: Record<Lang, Record<string, string> | undefined>;
}[] = [
  {
    name: "no published posts in either language",
    counts: { en: 0, ar: 0 },
    indexable: { en: false, ar: false },
    languages: { en: undefined, ar: undefined },
  },
  {
    name: "English only",
    counts: { en: 2, ar: 0 },
    indexable: { en: true, ar: false },
    languages: { en: undefined, ar: undefined },
  },
  {
    name: "Arabic only",
    counts: { en: 0, ar: 1 },
    indexable: { en: false, ar: true },
    languages: { en: undefined, ar: undefined },
  },
  {
    name: "both languages published",
    counts: { en: 2, ar: 1 },
    indexable: { en: true, ar: true },
    languages: { en: BOTH, ar: BOTH },
  },
];

describe("isHomeIndexable", () => {
  it("is false with no posts and true with at least one", () => {
    expect(isHomeIndexable(0)).toBe(false);
    expect(isHomeIndexable(1)).toBe(true);
  });
});

describe("homeAlternatePaths", () => {
  it("is empty for a noindex page", () => {
    expect(homeAlternatePaths("ar", { en: 3, ar: 0 })).toEqual({});
    expect(homeAlternatePaths("en", { en: 0, ar: 0 })).toEqual({});
  });
  it("lists only indexable languages", () => {
    expect(homeAlternatePaths("en", { en: 3, ar: 0 })).toEqual({ en: "/blog/en" });
    expect(homeAlternatePaths("en", { en: 3, ar: 1 })).toEqual({
      en: "/blog/en",
      ar: "/blog/ar",
    });
  });
});

for (const s of SCENARIOS) {
  describe(`home hreflang: ${s.name}`, () => {
    for (const lang of LANGS) {
      it(`${lang}: indexability, self-referencing canonical, hreflang`, () => {
        const page = pageOf(lang, s.counts);
        expect(page.indexable).toBe(s.indexable[lang]);
        expect(page.canonical).toBe(url(lang));
        expect(page.languages).toEqual(s.languages[lang]);
      });
      it(`${lang}: sitemap inclusion follows indexability`, () => {
        expect(isHomeIndexable(s.counts[lang])).toBe(pageOf(lang, s.counts).indexable);
      });
    }
  });
}

describe("home hreflang reciprocity", () => {
  const GRID = [0, 1, 3];
  for (const en of GRID) {
    for (const ar of GRID) {
      it(`en=${en} ar=${ar}`, () => {
        const counts: PostCounts = { en, ar };
        const pages = Object.fromEntries(
          LANGS.map((l) => [l, pageOf(l, counts)])
        ) as Record<Lang, Page>;

        for (const a of LANGS) {
          const A = pages[a];
          if (!A.languages) continue;
          // A page that declares alternates is itself indexable and self-referencing.
          expect(A.indexable).toBe(true);
          expect(A.languages[a]).toBe(A.canonical);

          for (const [code, href] of Object.entries(A.languages)) {
            if (code === "x-default") {
              const isDeclaredLanguage = Object.entries(A.languages).some(
                ([c, h]) => c !== "x-default" && h === href
              );
              expect(isDeclaredLanguage).toBe(true);
              continue;
            }
            const b = code as Lang;
            const B = pages[b];
            // The alternate exists, is indexable, and declares A back.
            expect(B.indexable).toBe(true);
            expect(B.canonical).toBe(href);
            expect(B.languages?.[a]).toBe(A.canonical);
          }
        }
      });
    }
  }
});
