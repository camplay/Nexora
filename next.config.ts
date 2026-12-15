import type { NextConfig } from "next";

/** Sent on every response, including client websites. */
const baseHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // No includeSubDomains: client domains may have other subdomains Nexora doesn't serve.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

/** Signed-in screens: never shown inside another site's frame (clickjacking). */
const appHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
];
/** The editor's live preview: framed only by the app's own pages. */
const frameHeaders = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'" },
];
const appPaths = ["/admin", "/admin/:path*", "/app/:path*", "/sign-in", "/invite/:path*", "/preview/:path*", "/preview-doc/:path*", "/auth/:path*", "/continue", "/no-access", "/mfa"];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  poweredByHeader: false,
  // Always put <title> and meta tags in <head>, for every visitor. Client websites are read by
  // many crawlers and link-preview tools that don't run JavaScript, and SEO audits check <head>.
  htmlLimitedBots: /.*/,
  partialPrefetching: true,
  // Custom-design uploads (whole HTML pages, up to 2 MB) go through a server action.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  async headers() {
    return [{ source: "/:path*", headers: baseHeaders }, ...appPaths.map((source) => ({ source, headers: appHeaders })), { source: "/editor-frame/:path*", headers: frameHeaders }];
  },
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
