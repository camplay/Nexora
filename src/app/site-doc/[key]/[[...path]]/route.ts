import { loadPublicCustomHtml, loadPublicSite, pathFromSegments } from "@/site-engine/data";
import { prepareCustomDocument } from "@/site-engine/custom-document";

/**
 * Serves a page whose design is a complete HTML document (see pages.custom_html), exactly
 * as Nexora staff saved it, plus a small script that tells it which site it belongs to and
 * counts the page view. The proxy only sends published custom pages here.
 */
export async function GET(_request: Request, { params }: RouteContext<"/site-doc/[key]/[[...path]]">) {
  const { key, path } = await params;
  const site = await loadPublicSite(key);
  const pagePath = pathFromSegments(path);
  const html = site ? await loadPublicCustomHtml(site, pagePath) : null;
  if (!site || html === null) {
    return new Response("Page not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  return new Response(prepareCustomDocument(html, { siteId: site.id, path: pagePath, phone: site.business.phone }), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Short CDN cache: publishing clears Nexora's data cache, and pages catch up within a minute.
      "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "SAMEORIGIN",
    },
  });
}
