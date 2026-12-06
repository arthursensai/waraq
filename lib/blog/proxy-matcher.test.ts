import { describe, expect, it } from "vitest";
import { config } from "../../proxy";

// Mirrors how Next applies a regex matcher: the whole path must match.
const runsProxy = (p: string) =>
  new RegExp(`^${config.matcher[0]}$`).test(p);

describe("proxy matcher", () => {
  it.each([
    "/blog",
    "/blog/en",
    "/blog/ar/some-article",
    "/blog/en/feed.xml",
    "/sitemap.xml",
    "/robots.txt",
    "/data-safety",
    "/favicons/site.webmanifest",
    "/favicons/favicon.svg",
    "/og/waraq-og.png",
  ])("does not auth-gate public SEO path %s", (p) => {
    expect(runsProxy(p)).toBe(false);
  });

  it.each([
    "/dashboard",
    "/dashboard/documents/1/read",
    "/onboarding",
    "/blogger",
    "/blog-secret",
    "/auth/login",
    "/",
  ])("still runs for %s", (p) => {
    expect(runsProxy(p)).toBe(true);
  });
});
