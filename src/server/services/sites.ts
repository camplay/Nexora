import "server-only";
import { revalidateTag } from "next/cache";
import { createUserClient } from "@/server/db/server";
import { friendlyDbError } from "@/server/services/invitations";
import { siteKeyTag, siteTag, sitesDomain } from "@/site-engine/data";
import type { DomainCheck } from "./vercel-domains";
import { newSection, type StoredSection } from "@/site-engine/registry";
import { parseSettings, type PageSeo, type SiteSettings } from "@/site-engine/settings";
import { PALETTES, parseTheme, type SiteTheme } from "@/site-engine/theme";
import type { Business } from "@/site-engine/types";
import { templatePages, TEMPLATES } from "@/site-engine/templates";

/**
 * Website data for the dashboard. Every query runs as the signed-in user, so RLS limits it
 * to the caller's own business; callers also pass the tenant id resolved on the server.
 */

export type SiteRow = {
  id: string;
  tenant_id: string;
  name: string;
  slug: string;
  status: "draft" | "live" | "offline";
  theme: unknown;
  settings: unknown;
  published_theme: unknown;
  published_settings: unknown;
  published_at: string | null;
  updated_at: string;
  /** "content": the business may change words and photos only (Phase 5). */
  editing: "full" | "content";
};
export type PageRow = {
  id: string;
  site_id: string;
  path: string;
  title: string;
  seo: PageSeo;
  noindex: boolean;
  show_in_nav: boolean;
  position: number;
  sections: StoredSection[];
  /** A full HTML document served instead of the blocks (custom designs; platform admins only). */
  custom_html: string | null;
  published_version_id: string | null;
  updated_at: string;
};
export type DomainDetail = { message?: string; records?: { type: string; name: string; value: string; why: string }[]; checked_at?: string };
export type DomainRow = { id: string; site_id: string; hostname: string; is_primary: boolean; status: "pending" | "active" | "failed"; status_detail: DomainDetail; verified_at: string | null; created_at: string };

const SITE_COLUMNS = "id, tenant_id, name, slug, status, theme, settings, published_theme, published_settings, published_at, updated_at, editing";
const PAGE_COLUMNS = "id, site_id, path, title, seo, noindex, show_in_nav, position, sections, custom_html, published_version_id, updated_at";

function fail(error: { message: string } | null) {
  if (error) throw new Error(friendlyDbError(error.message));
}

export async function listSites(tenantId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("sites").select(SITE_COLUMNS).eq("tenant_id", tenantId).order("created_at");
  fail(error);
  return (data ?? []) as SiteRow[];
}

export async function getSite(tenantId: string, siteId: string) {
  const supabase = await createUserClient();
  const { data } = await supabase.from("sites").select(SITE_COLUMNS).eq("tenant_id", tenantId).eq("id", siteId).maybeSingle();
  return data as SiteRow | null;
}

/** Looks a site up by id alone; RLS still limits it to sites the caller may read. */
export async function getSiteForPreview(siteId: string) {
  const supabase = await createUserClient();
  const { data } = await supabase.from("sites").select(SITE_COLUMNS).eq("id", siteId).maybeSingle();
  return data as SiteRow | null;
}

export async function listPages(siteId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("pages")
    .select(`${PAGE_COLUMNS}, published:page_versions!pages_published_version_fk(content)`)
    .eq("site_id", siteId)
    .order("position")
    .order("path");
  fail(error);
  return ((data ?? []) as unknown as (PageRow & { published: { content: Record<string, unknown> } | null })[]).map(({ published, ...p }) => ({
    ...p,
    hasUnpublishedChanges: !published || !sameContent(p, published.content),
  }));
}

/** True when a page's draft matches its published snapshot (both come from jsonb, so key order matches). */
function sameContent(p: PageRow, live: Record<string, unknown>) {
  const j = (v: unknown) => JSON.stringify(v ?? null);
  return p.title === live.title && j(p.seo) === j(live.seo) && Boolean(p.noindex) === Boolean(live.noindex) && j(p.sections) === j(live.sections) && (p.custom_html ?? null) === ((live.customHtml as string | undefined) ?? null);
}

export async function getPage(siteId: string, pageId: string) {
  const supabase = await createUserClient();
  const { data } = await supabase.from("pages").select(PAGE_COLUMNS).eq("site_id", siteId).eq("id", pageId).maybeSingle();
  return data as PageRow | null;
}

export async function getBusinessForSite(tenantId: string): Promise<Business> {
  const supabase = await createUserClient();
  const [{ data: t }, { data: b }] = await Promise.all([
    supabase.from("tenants").select("name, industry, timezone").eq("id", tenantId).single(),
    supabase.from("business_profiles").select("legal_name, phone, email, address_line1, address_line2, city, region, postal_code, country, service_area, hours, social").eq("tenant_id", tenantId).maybeSingle(),
  ]);
  return {
    name: t?.name ?? "",
    industry: t?.industry ?? null,
    timezone: t?.timezone ?? "America/Boise",
    legal_name: null, phone: null, email: null, address_line1: null, address_line2: null, city: null,
    region: null, postal_code: null, country: "US", service_area: [], hours: {}, social: {},
    ...(b ?? {}),
  } as Business;
}

/** Starter pages built only from the business's own details; everything else is left for the owner to fill in. */
export async function createSite(tenantId: string, input: { name: string; slug: string; template: string; palette?: string }) {
  const supabase = await createUserClient();
  const template = TEMPLATES.find((t) => t.key === input.template);
  const palette = PALETTES.find((p) => p.key === (input.palette || template?.palette)) ?? PALETTES[0];
  const business = await getBusinessForSite(tenantId);
  const theme = parseTheme({ colors: palette.colors, fonts: template?.fonts });
  const settings = parseSettings({
    headerCta: business.phone ? { label: "Call now", href: `tel:${business.phone.replace(/[^\d+]/g, "")}` } : { label: "Contact us", href: "/contact" },
  });
  const { data, error } = await supabase
    .from("sites")
    .insert({ tenant_id: tenantId, name: input.name, slug: input.slug, theme, settings })
    .select("id")
    .single();
  fail(error);
  const siteId = (data as { id: string }).id;
  const { error: pagesError } = await supabase
    .from("pages")
    .insert(templatePages(input.template, business).map((p) => ({ ...p, tenant_id: tenantId, site_id: siteId })));
  fail(pagesError);
  return siteId;
}

export async function updateSiteDesign(siteId: string, theme: SiteTheme) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("sites").update({ theme }).eq("id", siteId);
  fail(error);
}

export async function updateSiteSettings(siteId: string, name: string, settings: SiteSettings) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("sites").update({ name, settings }).eq("id", siteId);
  fail(error);
}

export async function createPage(tenantId: string, siteId: string, input: { title: string; path: string }) {
  const supabase = await createUserClient();
  const { data: last } = await supabase.from("pages").select("position").eq("site_id", siteId).order("position", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await supabase
    .from("pages")
    .insert({
      tenant_id: tenantId,
      site_id: siteId,
      title: input.title,
      path: input.path,
      position: ((last as { position: number } | null)?.position ?? 0) + 10,
      sections: [newSection("hero", { variant: "split", heading: input.title }), newSection("richText")],
    })
    .select("id")
    .single();
  fail(error);
  return (data as { id: string }).id;
}

export async function updatePageDetails(siteId: string, pageId: string, input: { title: string; path: string; seo: PageSeo; noindex: boolean; show_in_nav: boolean }) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("pages").update(input).eq("site_id", siteId).eq("id", pageId);
  fail(error);
}

export async function savePageSections(siteId: string, pageId: string, sections: StoredSection[]) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("pages").update({ sections }).eq("site_id", siteId).eq("id", pageId);
  fail(error);
}

/** Sets or clears a page's custom design. The database only lets platform admins do this. */
export async function savePageCustomHtml(siteId: string, pageId: string, html: string | null) {
  const supabase = await createUserClient();
  const { error } = await supabase.from("pages").update({ custom_html: html }).eq("site_id", siteId).eq("id", pageId);
  fail(error);
}

export async function deletePage(siteId: string, pageId: string) {
  const supabase = await createUserClient();
  const { error, count } = await supabase.from("pages").delete({ count: "exact" }).eq("site_id", siteId).eq("id", pageId).neq("path", "");
  fail(error);
  if (!count) throw new Error("That page can't be deleted. The home page always stays.");
}

/** Swaps a page with its neighbour in the navigation order. */
export async function movePage(siteId: string, pageId: string, direction: "up" | "down") {
  const pages = await listPages(siteId);
  const i = pages.findIndex((p) => p.id === pageId);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= pages.length) return;
  const supabase = await createUserClient();
  // Rewrite positions in steps of 10 so ties from older data are resolved too.
  const order = pages.map((p) => p.id);
  [order[i], order[j]] = [order[j], order[i]];
  for (const [idx, id] of order.entries()) {
    const { error } = await supabase.from("pages").update({ position: idx * 10 }).eq("site_id", siteId).eq("id", id);
    fail(error);
  }
}

export async function listVersions(pageId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("page_versions")
    .select("id, created_at, profiles(full_name, email)")
    .eq("page_id", pageId)
    .order("created_at", { ascending: false })
    .limit(20);
  fail(error);
  return (data ?? []) as unknown as { id: string; created_at: string; profiles: { full_name: string | null; email: string } | null }[];
}

/** Platform admins only: lock a site to word-and-photo edits for the business, or unlock it. */
export async function setSiteEditing(siteId: string, editing: SiteRow["editing"]) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("admin_set_site_editing", { p_site: siteId, p_editing: editing });
  fail(error);
}

export async function restoreVersion(versionId: string) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("restore_page_version", { p_version: versionId });
  fail(error);
}

export async function listDomains(siteId: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.from("domains").select("id, site_id, hostname, is_primary, status, status_detail, verified_at, created_at").eq("site_id", siteId).order("created_at");
  fail(error);
  return (data ?? []) as DomainRow[];
}

/** Drops cached copies of a live site so visitors see the latest publish straight away. */
export async function revalidateSite(site: { id: string; slug: string }) {
  const domains = await listDomains(site.id);
  const sd = sitesDomain();
  const keys = [site.slug, ...domains.map((d) => d.hostname), ...(sd ? [`${site.slug}.${sd}`] : [])];
  revalidateTag(siteTag(site.id), { expire: 0 });
  for (const k of keys) revalidateTag(siteKeyTag(k), { expire: 0 });
}

export async function revalidateTenantSites(tenantId: string) {
  for (const s of await listSites(tenantId)) await revalidateSite(s);
}

export async function publishSite(site: { id: string; slug: string }) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("publish_site", { p_site: site.id });
  fail(error);
  await revalidateSite(site);
  return data as number;
}

export async function unpublishSite(site: { id: string; slug: string }) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("unpublish_site", { p_site: site.id });
  fail(error);
  await revalidateSite(site);
}

export async function addDomain(site: { id: string; slug: string }, hostname: string, primary: boolean) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("admin_add_domain", { p_site: site.id, p_hostname: hostname, p_primary: primary });
  fail(error);
  await revalidateSite(site);
  return data as DomainRow;
}

/** Stores what the Vercel check found (platform admins only, enforced in the database). */
export async function saveDomainCheck(domainId: string, check: DomainCheck) {
  const supabase = await createUserClient();
  const detail: DomainDetail = { message: check.message, records: check.records };
  const { error } = await supabase.rpc("admin_set_domain_status", { p_domain: domainId, p_status: check.status, p_detail: { ...detail, verified: check.verified, misconfigured: check.misconfigured, configured_by: check.configuredBy } });
  fail(error);
}

export async function removeDomain(site: { id: string; slug: string }, domainId: string) {
  const supabase = await createUserClient();
  const domains = await listDomains(site.id);
  const { error } = await supabase.rpc("admin_remove_domain", { p_domain: domainId });
  fail(error);
  revalidateTag(siteTag(site.id), { expire: 0 });
  for (const d of domains) revalidateTag(siteKeyTag(d.hostname), { expire: 0 });
}

export async function setPrimaryDomain(site: { id: string; slug: string }, domainId: string) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("admin_set_primary_domain", { p_domain: domainId });
  fail(error);
  await revalidateSite(site);
}

/**
 * Deletes a website for good (owners and platform admins; the database checks the role and
 * the typed name). Returns the hostnames that were connected, so the caller can release them
 * in Vercel. Cached public pages are dropped straight away.
 */
export async function deleteSite(site: { id: string; slug: string }, confirmName: string) {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("delete_site", { p_site: site.id, p_confirm: confirmName });
  if (error?.message.includes("confirmation")) throw new Error("Type the website's name exactly to confirm.");
  fail(error);
  const result = data as { slug: string; hostnames: string[] };
  const sd = sitesDomain();
  revalidateTag(siteTag(site.id), { expire: 0 });
  for (const k of [result.slug, ...result.hostnames, ...(sd ? [`${result.slug}.${sd}`] : [])]) revalidateTag(siteKeyTag(k), { expire: 0 });
  return result.hostnames;
}
