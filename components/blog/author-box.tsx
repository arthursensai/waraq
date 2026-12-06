import { AUTHOR, blogPath, type Lang } from "@/lib/blog/config";
import { t } from "@/lib/blog/i18n";
import { TrackedLink } from "./tracked-link";

export function AuthorBox({ lang }: { lang: Lang }) {
  const d = t(lang);
  return (
    <aside
      aria-labelledby="author-box-title"
      className="blog-ui rounded-lg border border-border bg-card p-6"
    >
      <h2 id="author-box-title" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {d.authorIntroTitle}
      </h2>
      <p className="mt-1 text-lg font-bold">{AUTHOR.name}</p>
      <p className="mt-2 leading-relaxed text-muted-foreground">{d.authorIntro}</p>
      <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <TrackedLink
          href={blogPath(lang, "about")}
          event="blog_author_click"
          eventData={{ lang }}
          className="font-semibold text-primary blog-link"
        >
          {d.authorCta}
        </TrackedLink>
        <a href={AUTHOR.links.github} rel="noopener noreferrer" target="_blank" className="blog-link">
          {d.about.github}
        </a>
        <a href={AUTHOR.links.linkedin} rel="noopener noreferrer" target="_blank" className="blog-link">
          {d.about.linkedin}
        </a>
      </p>
    </aside>
  );
}
