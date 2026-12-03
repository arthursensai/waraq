import { notFound } from "next/navigation";
import { Noto_Naskh_Arabic, Source_Serif_4 } from "next/font/google";
import { LANGS, LANG_META, isLang } from "@/lib/blog/config";
import { t } from "@/lib/blog/i18n";
import { BlogFooter, BlogHeader } from "@/components/blog/shell";
import "@/components/blog/blog.css";

const serif = Source_Serif_4({
  subsets: ["latin"],
  variable: "--font-blog-serif",
  display: "swap",
});
const arabicBody = Noto_Naskh_Arabic({
  subsets: ["arabic"],
  variable: "--font-blog-arabic",
  display: "swap",
});

export const dynamicParams = false;
export const generateStaticParams = () => LANGS.map((lang) => ({ lang }));

export default async function BlogLangLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  // The root layout owns <html lang="en">. Language and direction for the
  // publication are declared on this wrapper so every blog subtree is correct.
  return (
    <div
      lang={lang}
      dir={LANG_META[lang].dir}
      className={`blog-root ${serif.variable} ${arabicBody.variable}`}
    >
      <a href="#content" className="blog-skip blog-ui">
        {t(lang).skip}
      </a>
      <BlogHeader lang={lang} />
      <main id="content" className="flex-1">
        {children}
      </main>
      <BlogFooter lang={lang} />
    </div>
  );
}
