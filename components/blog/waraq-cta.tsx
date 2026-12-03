import type { Lang } from "@/lib/blog/config";
import { t } from "@/lib/blog/i18n";
import { TrackedLink } from "./tracked-link";

/** Contextual product link. Deliberately quiet: one sentence and one link. */
export function WaraqCta({ lang, source }: { lang: Lang; source: string }) {
  const d = t(lang);
  return (
    <aside
      aria-labelledby="waraq-cta-title"
      className="blog-ui rounded-lg border border-border bg-secondary/40 p-6"
    >
      <h2 id="waraq-cta-title" className="text-lg font-bold">
        {d.ctaTitle}
      </h2>
      <p className="mt-2 leading-relaxed text-muted-foreground">{d.ctaText}</p>
      <TrackedLink
        href="/auth/sign-up"
        event="blog_registration_cta_click"
        eventData={{ lang, source }}
        className="mt-4 inline-flex rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
      >
        {d.ctaButton}
      </TrackedLink>
    </aside>
  );
}
