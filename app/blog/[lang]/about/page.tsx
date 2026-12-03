import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AUTHOR, LANGS, blogPath, isLang } from "@/lib/blog/config";
import { t } from "@/lib/blog/i18n";
import { getEngineeringPosts } from "@/lib/blog/content";
import { breadcrumbJsonLd, pageMetadata, profileJsonLd } from "@/lib/blog/seo";
import { JsonLd } from "@/components/blog/json-ld";
import { LangBar } from "@/components/blog/shell";
import { LanguageSwitcher } from "@/components/blog/language-switcher";
import { TrackedLink } from "@/components/blog/tracked-link";

type Props = { params: Promise<{ lang: string }> };

export const generateStaticParams = () => LANGS.map((lang) => ({ lang }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) return {};
  const d = t(lang).about;
  return pageMetadata({
    lang,
    title: `${d.title} | ${t(lang).siteName}`,
    description: d.description,
    path: blogPath(lang, "about"),
    alternates: { en: blogPath("en", "about"), ar: blogPath("ar", "about") },
  });
}

export default async function AboutPage({ params }: Props) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const d = t(lang);
  const a = d.about;
  const engineering = getEngineeringPosts(lang).slice(0, 4);
  const links = [
    { label: a.github, href: AUTHOR.links.github },
    { label: a.linkedin, href: AUTHOR.links.linkedin },
    { label: a.portfolio, href: AUTHOR.links.portfolio },
  ];

  return (
    <>
      <JsonLd
        data={[
          profileJsonLd(),
          breadcrumbJsonLd([
            { name: d.breadcrumbHome, path: blogPath(lang) },
            { name: d.nav.about, path: blogPath(lang, "about") },
          ]),
        ]}
      />
      <LangBar>
        <LanguageSwitcher
          current={lang}
          targets={{ en: blogPath("en", "about"), ar: blogPath("ar", "about") }}
        />
      </LangBar>
      <div className="mx-auto max-w-3xl px-5 pb-8 pt-10">
        <p className="blog-ui text-sm font-semibold uppercase tracking-wide text-primary">
          {a.role}
        </p>
        <h1 className="mt-3 text-4xl font-bold leading-tight">{a.heading}</h1>
        <div className="blog-prose mt-8">
          {a.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>

        <section aria-labelledby="interests-h" className="mt-14">
          <h2 id="interests-h" className="text-2xl font-bold">{a.interestsTitle}</h2>
          <ul className="blog-prose mt-4 list-disc ps-6">
            {a.interests.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="project-h" className="mt-14">
          <h2 id="project-h" className="text-2xl font-bold">{a.projectTitle}</h2>
          <p className="blog-prose mt-4">{a.projectText}</p>
          <p className="blog-ui mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <TrackedLink
              href="/"
              event="blog_product_link_click"
              eventData={{ lang, location: "about" }}
              className="blog-link font-semibold text-primary"
            >
              {a.visitWaraq}
            </TrackedLink>
            <a
              href="https://github.com/arthursensai/waraq"
              target="_blank"
              rel="noopener noreferrer"
              className="blog-link"
            >
              {a.github}
            </a>
          </p>
        </section>

        {engineering.length > 0 && (
          <section aria-labelledby="eng-h" className="mt-14">
            <h2 id="eng-h" className="text-2xl font-bold">{a.articlesTitle}</h2>
            <ul className="mt-4 space-y-3">
              {engineering.map((p) => (
                <li key={p.slug}>
                  <Link href={blogPath(lang, p.slug)} className="blog-link text-lg font-semibold">
                    {p.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="links-h" className="blog-ui mt-14">
          <h2 id="links-h" className="text-2xl font-bold">{a.linksTitle}</h2>
          <ul className="mt-4 flex flex-wrap gap-3">
            {links.map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  target="_blank"
                  rel="me noopener noreferrer"
                  className="inline-flex rounded-md border border-border px-4 py-2 text-sm font-semibold hover:bg-accent"
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
