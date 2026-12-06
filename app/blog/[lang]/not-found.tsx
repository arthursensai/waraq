import Link from "next/link";
import { dictionaries } from "@/lib/blog/i18n";

// not-found boundaries do not receive route params, so both languages are shown.
export default function BlogNotFound() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-24 text-center">
      <h1 className="text-3xl font-bold">{dictionaries.en.notFoundTitle}</h1>
      <p className="blog-ui mt-3 text-muted-foreground">{dictionaries.en.notFoundText}</p>
      <h2 lang="ar" dir="rtl" className="mt-10 text-2xl font-bold">
        {dictionaries.ar.notFoundTitle}
      </h2>
      <p lang="ar" dir="rtl" className="blog-ui mt-2 text-muted-foreground">
        {dictionaries.ar.notFoundText}
      </p>
      <p className="blog-ui mt-10 flex justify-center gap-6 text-sm">
        <Link href="/blog/en" className="blog-link">English</Link>
        <Link href="/blog/ar" lang="ar" className="blog-link">العربية</Link>
      </p>
    </div>
  );
}
