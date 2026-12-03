export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.waraq.tech"
).replace(/\/$/, "");

export const LANGS = ["en", "ar"] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = "en";

export const isLang = (v: string): v is Lang =>
  (LANGS as readonly string[]).includes(v);

export const LANG_META: Record<
  Lang,
  { dir: "ltr" | "rtl"; label: string; locale: string; ogLocale: string }
> = {
  en: { dir: "ltr", label: "English", locale: "en-US", ogLocale: "en_US" },
  ar: { dir: "rtl", label: "العربية", locale: "ar-MA", ogLocale: "ar_AR" },
};

export const CATEGORIES = [
  "reading-culture",
  "digital-libraries",
  "engineering-journal",
] as const;
export type Category = (typeof CATEGORIES)[number];
export const isCategory = (v: string): v is Category =>
  (CATEGORIES as readonly string[]).includes(v);

/** Slugs that would collide with static blog routes. */
export const RESERVED_SLUGS = ["category", "about", "feed.xml"] as const;

export const AUTHOR = {
  id: "arthur",
  name: "Mohammed Ait Sidi Bah",
  alias: "Arthur",
  // Sourced from README.md of the repository. Do not add credentials here
  // that cannot be verified.
  links: {
    github: "https://github.com/arthursensai",
    linkedin: "https://www.linkedin.com/in/mohamed-ait-sidi-bah",
    portfolio: "https://mohammedaitsidibah.me",
  },
} as const;

export const blogPath = (lang: Lang, ...rest: string[]) =>
  ["/blog", lang, ...rest].join("/");

export const absoluteUrl = (path: string) => `${SITE_URL}${path}`;
