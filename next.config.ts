import type { NextConfig } from "next";

const MAX_SIZE_MB = 50;

const nextConfig: NextConfig = {
  cacheComponents: false,
  experimental: {
    proxyClientMaxBodySize: `${MAX_SIZE_MB}mb`,
  },
  async redirects() {
    return [
      // /blog has no content of its own; the language homes are canonical.
      // Static (not geo/Accept-Language based) on purpose.
      { source: "/blog", destination: "/blog/en", permanent: true },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.ufs.sh",
        port: "",
        pathname: "/f/**",
      },
      {
        protocol: "https",
        hostname: `covers.openlibrary.org`,
        port: "",
        pathname: "/a/id/**",
      },
    ],
  },
};

export default nextConfig;
