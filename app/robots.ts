import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/blog/config";

/**
 * Disallows only areas that are private by purpose: the authenticated app,
 * API routes and onboarding. Auth pages and public pages are left untouched.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/dashboard", "/api/", "/onboarding"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
