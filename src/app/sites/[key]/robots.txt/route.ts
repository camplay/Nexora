import { connection } from "next/server";
import { loadPublicSite, resolveSiteKey } from "@/site-engine/data";
import { canonicalUrl } from "@/site-engine/seo";

export async function GET(_req: Request, { params }: RouteContext<"/sites/[key]/robots.txt">) {
  await connection(); // always answer per request; the site data itself is cached
  const { key } = await params;
  const site = await loadPublicSite(key);
  // Served on the site's own host. On the platform host the app's own robots.txt applies.
  const { basePath } = resolveSiteKey(key);
  if (!site || basePath !== "") return new Response("User-agent: *\nDisallow: /\n", { headers: { "content-type": "text/plain" } });
  const sitemap = `${canonicalUrl(site, "")}/sitemap.xml`;
  return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${sitemap}\n`, { headers: { "content-type": "text/plain" } });
}
