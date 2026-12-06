import Link from "next/link";
import { Github } from "lucide-react";
import { ThemeSwitcher } from "../buttons/theme-switcher";
import { WaraqLogo } from "@/components/brand/logo";
import { blogPath, DEFAULT_LANG } from "@/lib/blog/config";

type FooterLink = {
  label: string;
  href: string;
  /** Plain <a> for non-page destinations (feed, mailto). */
  external?: boolean;
};

type FooterGroup = {
  title: string;
  links: FooterLink[];
};

const GROUPS: FooterGroup[] = [
  {
    title: "Read",
    links: [
      { label: "Blog", href: blogPath(DEFAULT_LANG) },
      { label: "About", href: blogPath(DEFAULT_LANG, "about") },
      {
        label: "RSS feed",
        href: `/blog/${DEFAULT_LANG}/feed.xml`,
        external: true,
      },
    ],
  },
  {
    title: "Account",
    links: [
      { label: "Log in", href: "/auth/login" },
      { label: "Sign up", href: "/auth/sign-up" },
    ],
  },
  {
    title: "Trust",
    links: [
      { label: "Data Safety", href: "/data-safety" },
      { label: "Contact", href: "/data-safety#contact" },
    ],
  },
];

const linkClass =
  "inline-block py-1 text-sm text-muted-foreground underline decoration-transparent decoration-1 underline-offset-4 transition-colors duration-200 hover:text-foreground hover:decoration-primary/60 focus-visible:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const SERIF = "[font-family:'Playfair_Display',Georgia,serif]";

const Footer = () => {
  const year = new Date().getFullYear();

  return (
    <footer
      aria-labelledby="footer-heading"
      className="relative border-t border-border bg-muted/20"
    >
      <h2 id="footer-heading" className="sr-only">
        Waraq footer
      </h2>

      {/* A second, finer rule just under the first: a printed-page detail. */}
      <div
        aria-hidden
        className="mx-auto h-px max-w-6xl bg-border/60 mt-1 sm:mt-1.5"
      />

      <div className="mx-auto max-w-6xl px-6 pt-12 pb-8 sm:pt-16 lg:pt-20">
        <div className="grid gap-12 lg:grid-cols-12 lg:gap-8">
          {/* Brand */}
          <div className="lg:col-span-5">
            <Link
              href="/"
              aria-label="Waraq home"
              className="inline-block rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              <WaraqLogo decorative className="h-9 w-auto sm:h-11" />
            </Link>

            <p
              className={`mt-6 max-w-sm text-lg leading-snug text-foreground/85 italic sm:text-xl ${SERIF}`}
            >
              A quiet place for your reading.
            </p>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
              Keep your PDFs, write notes beside them, and ask questions of
              your own library — a personal reading and knowledge space.
            </p>
          </div>

          {/* Navigation */}
          <nav
            aria-label="Footer"
            className="lg:col-span-7 lg:pl-10 xl:pl-16"
          >
            <div className="grid h-full grid-cols-3 gap-x-5 sm:gap-x-10 lg:border-l lg:border-border/70 lg:pl-10 xl:pl-14">
              {GROUPS.map((group) => (
                <div key={group.title}>
                  <h3 className="mb-3 border-b border-border/70 pb-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-primary/80">
                    {group.title}
                  </h3>
                  <ul className="flex flex-col">
                    {group.links.map((link) => (
                      <li key={link.label}>
                        {link.external ? (
                          <a href={link.href} className={linkClass}>
                            {link.label}
                          </a>
                        ) : (
                          <Link href={link.href} className={linkClass}>
                            {link.label}
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </nav>
        </div>

        {/* Colophon */}
        <div className="mt-12 flex flex-col gap-3 border-t border-border/70 pt-5 sm:mt-16 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            &copy; {year} Waraq. All rights reserved.
          </p>

          <div className="flex items-center justify-between gap-4 sm:justify-end sm:gap-6">
            <p className="text-xs text-muted-foreground">
              Built by{" "}
              <Link
                href="https://github.com/arthursensai"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-foreground/80 underline decoration-transparent underline-offset-4 transition-colors duration-200 hover:text-primary hover:decoration-primary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Github className="h-3 w-3" aria-hidden />
                Mohammed Ait Sidi Bah
              </Link>
            </p>
            <ThemeSwitcher />
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
