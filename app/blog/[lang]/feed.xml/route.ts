import { isLang, SITE_URL, absoluteUrl, blogPath, LANGS } from "@/lib/blog/config";
import { getPosts } from "@/lib/blog/content";
import { t } from "@/lib/blog/i18n";

export const dynamicParams = false;
export const generateStaticParams = () => LANGS.map((lang) => ({ lang }));

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ lang: string }> }
) {
  const { lang } = await params;
  if (!isLang(lang)) return new Response("Not found", { status: 404 });
  const d = t(lang);
  // getPosts() excludes drafts unless the non-production preview flag is set.
  const posts = getPosts(lang);
  const items = posts
    .map((p) => {
      const url = absoluteUrl(blogPath(lang, p.slug));
      return `<item><title>${esc(p.title)}</title><link>${url}</link><guid isPermaLink="true">${url}</guid><pubDate>${new Date(p.publishedAt).toUTCString()}</pubDate><description>${esc(p.description)}</description><category>${esc(d.categories[p.category].name)}</category></item>`;
    })
    .join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${esc(d.siteName)}</title><link>${absoluteUrl(blogPath(lang))}</link><description>${esc(d.tagline)}</description><language>${lang}</language><atom:link href="${SITE_URL}/blog/${lang}/feed.xml" rel="self" type="application/rss+xml"/>${items}</channel></rss>`;
  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=0, s-maxage=3600",
    },
  });
}
