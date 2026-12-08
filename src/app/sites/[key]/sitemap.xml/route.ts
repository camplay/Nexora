import { connection } from "next/server";
import { loadPublicSite } from "@/site-engine/data";
import { canonicalUrl } from "@/site-engine/seo";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function GET(_req: Request, { params }: RouteContext<"/sites/[key]/sitemap.xml">) {
  await connection(); // always answer per request; the site data itself is cached
  const { key } = await params;
  const site = await loadPublicSite(key);
  if (!site) return new Response("Not found", { status: 404 });
  const urls = site.pages
    .filter((p) => !p.noindex)
    .map((p) => `  <url><loc>${esc(canonicalUrl(site, p.path))}</loc><lastmod>${esc(p.updated_at.slice(0, 10))}</lastmod></url>`)
    .join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8" } });
}
