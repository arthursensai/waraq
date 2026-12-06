import Link from "next/link";
import { blogPath, type Lang } from "@/lib/blog/config";
import { t } from "@/lib/blog/i18n";
import { ThemeSwitcher } from "@/components/buttons/theme-switcher";
import { TrackedLink } from "./tracked-link";
import { WaraqSymbol } from "@/components/brand/logo";

export function BlogHeader({ lang }: { lang: Lang }) {
  const d = t(lang);
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-sm">
      <div className="blog-ui mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
        <Link
          href={blogPath(lang)}
          className="flex items-center gap-2.5 text-lg font-bold text-primary"
        >
          <WaraqSymbol decorative className="h-5 w-auto" />
          {d.siteName}
        </Link>
        <nav aria-label="Primary" className="flex items-center gap-4 text-sm sm:gap-6">
          <Link href={blogPath(lang)} className="hover:text-primary">
            {d.nav.home}
          </Link>
          <Link href={blogPath(lang, "about")} className="hover:text-primary">
            {d.nav.about}
          </Link>
          <TrackedLink
            href="/"
            event="blog_product_link_click"
            eventData={{ lang, location: "header" }}
            className="hidden rounded-md border border-border px-3 py-1.5 font-semibold hover:bg-accent sm:inline-flex"
          >
            {d.nav.app}
          </TrackedLink>
        </nav>
      </div>
    </header>
  );
}

export function BlogFooter({ lang }: { lang: Lang }) {
  const d = t(lang);
  return (
    <footer className="blog-ui mt-24 border-t border-border bg-muted/20">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="flex items-center gap-2 font-semibold text-foreground">
            <WaraqSymbol decorative className="h-4 w-auto" />
            {d.siteName}
          </p>
          <p className="mt-1 max-w-md">{d.footerNote}</p>
        </div>
        <div className="flex items-center gap-5">
          <Link href={blogPath(lang, "about")} className="blog-link">
            {d.nav.about}
          </Link>
          <a href={`/blog/${lang}/feed.xml`} className="blog-link">
            {d.nav.feed}
          </a>
          <Link href="/data-safety" className="blog-link">
            Data Safety
          </Link>
          <ThemeSwitcher />
        </div>
      </div>
    </footer>
  );
}

export function LangBar({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-6xl justify-end px-5 pt-5">{children}</div>
  );
}
