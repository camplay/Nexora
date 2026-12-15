import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/env";
import { contentToPage } from "./content";
import { parseSettings } from "./settings";
import { parseTheme } from "./theme";
import type { Business, NavPage, RenderPage, RenderSite } from "./types";

export { contentToPage, pathFromSegments } from "./content";

/**
 * Public website data. Reads go through the site_public / site_public_page database
 * functions with the publishable key, so only published content of live sites on active
 * businesses can ever be returned. Results are cached and invalidated on publish.
 */

export const siteTag = (siteId: string) => `site:${siteId}`;
export const siteKeyTag = (key: string) => `site-key:${key.toLowerCase()}`;

function anonClient() {
  return createClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

type PublicSiteRow = {
  id: string;
  slug: string;
  name: string;
  theme: unknown;
  settings: unknown;
  published_at: string | null;
  primary_domain: string | null;
  business: Business;
  pages: NavPage[];
};

async function fetchPublicSite(lookup: string): Promise<PublicSiteRow | null> {
  "use cache";
  cacheLife("max");
  cacheTag("sites", siteKeyTag(lookup));
  const { data, error } = await anonClient().rpc("site_public", { p_key: lookup });
  if (error) throw new Error(`Could not load site: ${error.message}`);
  if (!data) return null;
  const row = data as PublicSiteRow;
  cacheTag(siteTag(row.id));
  return row;
}

async function fetchPublicPage(siteId: string, path: string) {
  "use cache";
  cacheLife("max");
  cacheTag("sites", siteTag(siteId));
  const { data, error } = await anonClient().rpc("site_public_page", { p_site: siteId, p_path: path });
  if (error) throw new Error(`Could not load page: ${error.message}`);
  return (data ?? null) as { path: string; content: Record<string, unknown>; published_at: string } | null;
}

/** Platform subdomain for sites, e.g. "nexora.site" makes acme.nexora.site serve the "acme" site. */
export function sitesDomain() {
  return (process.env.NEXT_PUBLIC_SITES_DOMAIN ?? "").toLowerCase() || null;
}

/**
 * How a /sites/[key] request maps to a site:
 *  - a slug ("acme-lawn"), when browsing on the platform host at /sites/acme-lawn
 *  - "acme-lawn.<sites domain>", when the proxy rewrote a platform subdomain
 *  - any other hostname, when the proxy rewrote a client's own domain
 */
export function resolveSiteKey(rawKey: string) {
  const key = decodeURIComponent(rawKey).toLowerCase();
  const sd = sitesDomain();
  if (!key.includes(".")) return { lookup: key, basePath: `/sites/${key}`, origin: publicEnv.NEXT_PUBLIC_SITE_URL };
  if (sd && key.endsWith(`.${sd}`)) {
    const slug = key.slice(0, -(sd.length + 1));
    return { lookup: slug, basePath: "", origin: `https://${key}` };
  }
  return { lookup: key, basePath: "", origin: `https://${key}` };
}

export async function loadPublicSite(rawKey: string): Promise<RenderSite | null> {
  const { lookup, basePath, origin } = resolveSiteKey(rawKey);
  if (!/^[a-z0-9.-]{1,253}$/.test(lookup)) return null;
  const row = await fetchPublicSite(lookup);
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    theme: parseTheme(row.theme),
    settings: parseSettings(row.settings),
    business: row.business,
    pages: row.pages ?? [],
    primaryDomain: row.primary_domain,
    basePath,
    origin,
    preview: false,
    copyrightYear: row.published_at ? new Date(row.published_at).getUTCFullYear() : null,
  };
}


export async function loadPublicPage(site: RenderSite, path: string): Promise<RenderPage | null> {
  if (!site.pages.some((p) => p.path === path)) return null;
  const row = await fetchPublicPage(site.id, path);
  if (!row) return null;
  return contentToPage(path, row.content);
}


/** The published custom design (a full HTML document) for a page, or null when it uses blocks. */
export async function loadPublicCustomHtml(site: RenderSite, path: string): Promise<string | null> {
  if (!site.pages.some((p) => p.path === path)) return null;
  const row = await fetchPublicPage(site.id, path);
  const html = row?.content?.customHtml;
  return typeof html === "string" && html.length > 0 ? html : null;
}
