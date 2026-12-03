import { LANG_META, type Lang } from "./config";

/** Dates in frontmatter are calendar dates; format in UTC to avoid off-by-one. */
export const formatDate = (iso: string, lang: Lang) =>
  new Intl.DateTimeFormat(LANG_META[lang].locale, {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(iso));
