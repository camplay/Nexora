import type { MetadataRoute } from "next";

/** robots.txt for the Nexora app host. Client sites serve their own (src/app/sites/[key]/robots.txt). */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: ["/", "/sites/"], disallow: ["/admin", "/app/", "/preview/", "/invite/", "/auth/", "/continue", "/design-system", "/mfa"] },
  };
}
