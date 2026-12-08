import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Always put <title> and meta tags in <head>, for every visitor. Client websites are read by
  // many crawlers and link-preview tools that don't run JavaScript, and SEO audits check <head>.
  htmlLimitedBots: /.*/,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
