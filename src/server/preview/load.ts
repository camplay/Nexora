import "server-only";
import { getBusinessForSite, getSiteForPreview, listDomains, listPages } from "@/server/services/sites";
import { parseSettings } from "@/site-engine/settings";
import { parseTheme } from "@/site-engine/theme";
import type { RenderSite } from "@/site-engine/types";

/**
 * Loads a site's saved draft for a signed-in member. Reads run as the user, so RLS only
 * returns sites of businesses they belong to. Used by the draft preview and the editor's
 * live preview frame.
 */
export async function loadDraftSite(siteId: string, basePath: string) {
  if (!/^[0-9a-f-]{36}$/.test(siteId)) return null;
  const site = await getSiteForPreview(siteId);
  if (!site) return null;
  const [pages, domains, business] = await Promise.all([listPages(site.id), listDomains(site.id), getBusinessForSite(site.tenant_id)]);
  const render: RenderSite = {
    id: site.id,
    slug: site.slug,
    name: site.name,
    theme: parseTheme(site.theme),
    settings: parseSettings(site.settings),
    business,
    pages: pages.map((p) => ({ path: p.path, title: p.title, show_in_nav: p.show_in_nav, noindex: p.noindex, updated_at: p.updated_at })),
    primaryDomain: domains.find((d) => d.is_primary)?.hostname ?? null,
    basePath,
    origin: "",
    preview: true,
    copyrightYear: null,
  };
  return { site, pages, render };
}
