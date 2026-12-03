import { LANGS, LANG_META, type Lang } from "@/lib/blog/config";
import { t } from "@/lib/blog/i18n";
import { TrackedLink } from "./tracked-link";

/**
 * `targets[lang]` is the path of the equivalent page in that language, or
 * undefined when no translation exists (rendered as a disabled item, never as
 * a broken link).
 */
export function LanguageSwitcher({
  current,
  targets,
}: {
  current: Lang;
  targets: Partial<Record<Lang, string>>;
}) {
  return (
    <nav aria-label={t(current).language} className="blog-ui">
      <ul className="flex items-center gap-1 text-sm">
        {LANGS.map((l) => {
          const href = targets[l];
          const label = LANG_META[l].label;
          if (l === current) {
            return (
              <li key={l}>
                <span
                  aria-current="true"
                  lang={l}
                  className="rounded-md bg-secondary px-2.5 py-1 font-semibold text-secondary-foreground"
                >
                  {label}
                </span>
              </li>
            );
          }
          return (
            <li key={l}>
              {href ? (
                <TrackedLink
                  href={href}
                  hrefLang={l}
                  lang={l}
                  event="blog_language_switch"
                  eventData={{ from: current, to: l }}
                  className="rounded-md px-2.5 py-1 text-muted-foreground hover:text-foreground"
                >
                  {label}
                </TrackedLink>
              ) : (
                <span
                  lang={l}
                  aria-disabled="true"
                  title={t(l).translationMissing}
                  className="rounded-md px-2.5 py-1 text-muted-foreground/60"
                >
                  {label}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
