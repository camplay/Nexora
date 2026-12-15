"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { ForbiddenError, requireTenantRole, type TenantContext } from "@/server/auth/tenant";
import { errorMessage, fieldErrors } from "@/server/actions";
import { recordAuditEvent } from "@/server/services/tenants";
import * as sites from "@/server/services/sites";
import * as vercel from "@/server/services/vercel-domains";
import { slugSchema } from "@/lib/validation";
import { parseSections, type StoredSection } from "@/site-engine/registry";
import { pagePathSchema, pageSeoSchema, siteSettingsSchema } from "@/site-engine/settings";
import { themeSchema } from "@/site-engine/theme";
import { CONTENT_ONLY_MESSAGE, editAccess, sameStructure, type EditAccess } from "@/lib/site-editing";

// The tenant always comes from the URL slug, checked against the caller's membership. A
// site or page id from the form is only used together with that tenant, and RLS checks it again.

const str = (form: FormData, key: string) => String(form.get(key) ?? "");
const bool = (form: FormData, key: string) => form.get(key) === "on" || form.get(key) === "true";

async function siteContext(form: FormData, minRole: "admin" | "staff" = "admin") {
  const ctx = await requireTenantRole(str(form, "slug"), minRole, { write: true });
  const siteId = z.uuid().safeParse(form.get("siteId"));
  const site = siteId.success ? await sites.getSite(ctx.tenant.id, siteId.data) : null;
  if (!site) throw new ForbiddenError("That website wasn't found.");
  const access: EditAccess = editAccess({ role: ctx.role, isPlatformAdmin: ctx.profile.is_platform_admin, canWrite: ctx.canWrite, siteEditing: site.editing });
  return { ctx, site, access };
}

/** Pages, page order and design need full editing rights on this site. */
async function structureContext(form: FormData) {
  const r = await siteContext(form);
  if (r.access !== "full") throw new ForbiddenError("Pages and design on this website are managed by Nexora. Ask us for layout changes.");
  return r;
}

async function auditIfImpersonating(ctx: TenantContext, action: string, targetType: string, targetId: string) {
  if (!ctx.impersonationId) return;
  await recordAuditEvent({ tenantId: ctx.tenant.id, action, targetType, targetId, impersonationId: ctx.impersonationId });
}

const base = (ctx: TenantContext) => `/app/${ctx.tenant.slug}/websites`;

export async function createSiteAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  try {
    const ctx = await requireTenantRole(str(form, "slug"), "admin", { write: true });
    const parsed = z
      .object({ name: z.string().trim().min(1, "Enter a name.").max(120), siteSlug: slugSchema, template: z.string().max(40) })
      .safeParse({ name: form.get("name"), siteSlug: form.get("siteSlug"), template: form.get("template") ?? "" });
    if (!parsed.success) return fieldErrors(parsed.error);
    const siteId = await sites.createSite(ctx.tenant.id, { name: parsed.data.name, slug: parsed.data.siteSlug, template: parsed.data.template });
    await auditIfImpersonating(ctx, "site.created", "site", siteId);
    target = `${base(ctx)}/${siteId}`;
  } catch (e) {
    return { error: errorMessage(e) };
  }
  redirect(target);
}

export async function saveDesignAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site } = await structureContext(form);
    const parsed = themeSchema.safeParse({
      colors: Object.fromEntries(["primary", "accent", "background", "surface", "text", "dark"].map((k) => [k, str(form, `color_${k}`)])),
      fonts: { heading: str(form, "font_heading"), body: str(form, "font_body") },
      radius: str(form, "radius"),
      buttonStyle: str(form, "buttonStyle"),
      logoUrl: str(form, "logoUrl"),
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { error: `${issue.path.join(" ")}: ${issue.message}` };
    }
    await sites.updateSiteDesign(site.id, parsed.data);
    await auditIfImpersonating(ctx, "site.design_updated", "site", site.id);
    revalidatePath(`${base(ctx)}/${site.id}`);
    return { ok: true, message: "Design saved. Publish to make it live." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function saveSiteSettingsAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site } = await siteContext(form);
    const name = z.string().trim().min(1, "Enter a name.").max(120).safeParse(form.get("name"));
    if (!name.success) return fieldErrors(name.error);
    const parsed = siteSettingsSchema.safeParse({
      headerCta: { label: str(form, "cta_label"), href: str(form, "cta_href") },
      showPhoneInHeader: bool(form, "showPhoneInHeader"),
      footerText: str(form, "footerText"),
      seo: {
        titleSuffix: str(form, "seo_titleSuffix"),
        description: str(form, "seo_description"),
        ogImage: str(form, "seo_ogImage"),
        googleVerification: str(form, "seo_googleVerification"),
        bingVerification: str(form, "seo_bingVerification"),
      },
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { error: `${issue.path.join(" ")}: ${issue.message}` };
    }
    await sites.updateSiteSettings(site.id, name.data, parsed.data);
    await auditIfImpersonating(ctx, "site.settings_updated", "site", site.id);
    revalidatePath(`${base(ctx)}/${site.id}`);
    return { ok: true, message: "Settings saved. Publish to make them live." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function createPageAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  try {
    const { ctx, site } = await structureContext(form);
    const parsed = z
      .object({ title: z.string().trim().min(1, "Enter a page title.").max(120), path: pagePathSchema.refine((p) => p !== "", "Enter an address for the page.") })
      .safeParse({ title: form.get("title"), path: form.get("path") });
    if (!parsed.success) return fieldErrors(parsed.error);
    const pageId = await sites.createPage(ctx.tenant.id, site.id, parsed.data);
    await auditIfImpersonating(ctx, "page.created", "page", pageId);
    target = `${base(ctx)}/${site.id}/pages/${pageId}`;
  } catch (e) {
    return { error: errorMessage(e) };
  }
  redirect(target);
}

export async function movePageAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site } = await structureContext(form);
    await sites.movePage(site.id, z.uuid().parse(form.get("pageId")), form.get("direction") === "up" ? "up" : "down");
    revalidatePath(`${base(ctx)}/${site.id}`);
    return { ok: true };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function deletePageAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site } = await structureContext(form);
    const pageId = z.uuid().parse(form.get("pageId"));
    await sites.deletePage(site.id, pageId);
    await recordAuditEvent({ tenantId: ctx.tenant.id, action: "page.deleted", targetType: "page", targetId: pageId, impersonationId: ctx.impersonationId });
    // A deleted page disappears from the live site at once, so refresh the cache too.
    await sites.revalidateSite(site);
    revalidatePath(`${base(ctx)}/${site.id}`);
    return { ok: true, message: "Page deleted." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function savePageDetailsAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site, access } = await siteContext(form, "staff");
    const pageId = z.uuid().parse(form.get("pageId"));
    const page = await sites.getPage(site.id, pageId);
    if (!page) return { error: "That page wasn't found." };
    const parsed = z
      .object({
        title: z.string().trim().min(1, "Enter a page title.").max(120),
        path: pagePathSchema,
        seo: pageSeoSchema,
      })
      .safeParse({
        title: form.get("title"),
        // Content-only editors keep the page's address, menu and Google settings as they are.
        path: page.path === "" ? "" : access === "full" ? form.get("path") : page.path,
        seo: {
          title: str(form, "seo_title"),
          description: str(form, "seo_description"),
          ogImage: str(form, "seo_ogImage"),
          ogTitle: str(form, "seo_ogTitle"),
          ogDescription: str(form, "seo_ogDescription"),
          canonical: str(form, "seo_canonical"),
          focusKeyword: str(form, "seo_focusKeyword"),
        },
      });
    if (!parsed.success) {
      // Name SEO errors after their form field (seo_canonical…) so they show next to it.
      const errors = fieldErrors(parsed.error);
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "seo" && issue.path[1]) errors.fieldErrors![`seo_${String(issue.path[1])}`] ??= issue.message;
      }
      return errors;
    }
    if (page.path !== "" && parsed.data.path === "") return { error: "Only the home page can use the main address.", fieldErrors: { path: "Enter an address." } };
    const full = access === "full";
    const noindex = full ? bool(form, "noindex") : page.noindex;
    const showInNav = full ? bool(form, "show_in_nav") : page.show_in_nav;
    await sites.updatePageDetails(site.id, pageId, { ...parsed.data, noindex, show_in_nav: showInNav });
    await auditIfImpersonating(ctx, "page.updated", "page", pageId);
    // Address and menu changes apply to the live site immediately.
    if (page.path !== parsed.data.path || page.show_in_nav !== showInNav) await sites.revalidateSite(site);
    revalidatePath(`${base(ctx)}/${site.id}`, "layout");
    return { ok: true, message: "Page details saved." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function savePageSectionsAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site, access } = await siteContext(form, "staff");
    const pageId = z.uuid().parse(form.get("pageId"));
    let raw: unknown;
    try {
      raw = JSON.parse(str(form, "sections"));
    } catch {
      return { error: "The page content couldn't be read. Reload and try again." };
    }
    const parsed = parseSections(raw);
    if (!parsed.ok) return { error: parsed.index >= 0 ? `Section ${parsed.index + 1}: ${parsed.error}` : parsed.error };
    if (access !== "full") {
      const page = await sites.getPage(site.id, pageId);
      if (!page) return { error: "That page wasn't found." };
      if (!sameStructure(page.sections, parsed.sections)) return { error: CONTENT_ONLY_MESSAGE };
    }
    await sites.savePageSections(site.id, pageId, parsed.sections as StoredSection[]);
    await auditIfImpersonating(ctx, "page.content_updated", "page", pageId);
    revalidatePath(`${base(ctx)}/${site.id}`, "layout");
    return { ok: true, message: "Draft saved. Publish to make it live." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function publishSiteAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site } = await siteContext(form);
    const changed = await sites.publishSite(site);
    revalidatePath(`${base(ctx)}/${site.id}`, "layout");
    return { ok: true, message: changed ? `Published. ${changed} page${changed === 1 ? "" : "s"} updated.` : "Published. Design and settings are live." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function unpublishSiteAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site } = await siteContext(form);
    await sites.unpublishSite(site);
    revalidatePath(`${base(ctx)}/${site.id}`, "layout");
    return { ok: true, message: "The site is offline. Publish again to bring it back." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function deleteSiteAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  let released: string[] = [];
  try {
    const { ctx, site } = await siteContext(form);
    if (ctx.role !== "owner" && !ctx.profile.is_platform_admin) throw new ForbiddenError("Only the business owner can delete a website.");
    const confirmName = String(form.get("confirmName") ?? "");
    if (confirmName.trim().toLowerCase() !== site.name.trim().toLowerCase()) {
      return { error: "Type the website's name exactly to confirm.", fieldErrors: { confirmName: `Type ${site.name} to confirm.` } };
    }
    released = await sites.deleteSite(site, confirmName);
    if (ctx.impersonationId) await recordAuditEvent({ tenantId: ctx.tenant.id, action: "site.deleted", targetType: "site", targetId: site.id, impersonationId: ctx.impersonationId });
    target = base(ctx);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  // The site is gone either way; a domain Vercel won't release only needs removing there by hand.
  // Without the Vercel token nothing is released automatically, so list them all.
  const stuck: string[] = vercel.vercelDomainsConfigured() ? [] : [...released];
  for (const host of vercel.vercelDomainsConfigured() ? released : []) {
    try {
      await vercel.disconnectDomain(host);
    } catch {
      stuck.push(host);
    }
  }
  revalidatePath(target);
  redirect(stuck.length ? `${target}?deleted=1&stuck=${encodeURIComponent(stuck.join(","))}` : `${target}?deleted=1`);
}

export async function restoreVersionAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site } = await siteContext(form);
    await sites.restoreVersion(z.uuid().parse(form.get("versionId")));
    revalidatePath(`${base(ctx)}/${site.id}`, "layout");
    return { ok: true, message: "Restored into the draft. Publish to make it live." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function setSiteEditingAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site } = await siteContext(form);
    if (!ctx.profile.is_platform_admin) throw new ForbiddenError("Only Nexora staff can change this.");
    const editing = z.enum(["full", "content"]).parse(form.get("editing"));
    await sites.setSiteEditing(site.id, editing);
    revalidatePath(`${base(ctx)}/${site.id}`, "layout");
    return { ok: true, message: editing === "content" ? "Locked. The business can now change words and photos only." : "Unlocked. Owners and admins can change everything again." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

// ---------------------------------------------------------------- custom designs (Nexora admins)

const MAX_CUSTOM_HTML = 2_000_000;

/** Puts a complete HTML document on a page in place of its blocks, or removes it. Publishing makes it live. */
export async function saveCustomDesignAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site } = await siteContext(form);
    if (!ctx.profile.is_platform_admin) throw new ForbiddenError("Only Nexora staff can change custom designs.");
    const pageId = z.uuid({ message: "Pick a page." }).safeParse(form.get("pageId"));
    if (!pageId.success) return { error: "Pick a page.", fieldErrors: { pageId: "Pick a page." } };
    if (form.get("remove") === "true") {
      await sites.savePageCustomHtml(site.id, pageId.data, null);
      revalidatePath(`${base(ctx)}/${site.id}`, "layout");
      return { ok: true, message: "Custom design removed. Publish to switch the live page back to its blocks." };
    }
    const file = form.get("file");
    let html = String(form.get("html") ?? "");
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_CUSTOM_HTML) return { error: "That file is over 2 MB.", fieldErrors: { file: "That file is over 2 MB." } };
      html = await file.text();
    }
    html = html.trim();
    if (!html) return { error: "Upload an .html file or paste the page's HTML.", fieldErrors: { html: "Upload an .html file or paste the page's HTML." } };
    if (new TextEncoder().encode(html).length > MAX_CUSTOM_HTML) return { error: "That page is over 2 MB.", fieldErrors: { html: "That page is over 2 MB." } };
    if (!/<html[\s>]/i.test(html) || !/<body[\s>]/i.test(html)) {
      return { error: "Use a complete page, with <html> and <body> tags.", fieldErrors: { html: "Use a complete page, with <html> and <body> tags." } };
    }
    await sites.savePageCustomHtml(site.id, pageId.data, html);
    await auditIfImpersonating(ctx, "site.custom_design_saved", "page", pageId.data);
    revalidatePath(`${base(ctx)}/${site.id}`, "layout");
    return { ok: true, message: "Custom design saved. Preview it, then publish to put it live." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

// ---------------------------------------------------------------- domains (Nexora admins)

async function adminSiteContext(form: FormData) {
  const r = await siteContext(form);
  if (!r.ctx.profile.is_platform_admin) throw new ForbiddenError("Only Nexora staff can connect domains for now.");
  return r;
}

const hostnameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => v.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, ""))
  .refine((v) => /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v), "Enter a domain like www.acmelawn.com.")
  .refine((v) => !v.endsWith(".vercel.app"), "That domain belongs to Vercel.");

export async function addDomainAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site } = await adminSiteContext(form);
    const hostname = hostnameSchema.safeParse(form.get("hostname"));
    if (!hostname.success) return fieldErrors(hostname.error);
    const domain = await sites.addDomain(site, hostname.data, bool(form, "primary"));
    const check = await vercel.connectDomain(domain.hostname);
    if (check) await sites.saveDomainCheck(domain.id, check);
    revalidatePath(`${base(ctx)}/${site.id}`);
    if (!check) return { ok: true, message: `${domain.hostname} saved. Automatic setup is off until the Vercel token is set, so add it in Vercel by hand.` };
    if (check.status === "failed") return { error: `${domain.hostname} was saved, but Vercel didn't accept it. ${check.message}` };
    return { ok: true, message: check.status === "active" ? `${domain.hostname} is connected.` : `${domain.hostname} added. Add the DNS records shown below at the domain's registrar.` };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function checkDomainAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site } = await adminSiteContext(form);
    const domainId = z.uuid().parse(form.get("domainId"));
    const domain = (await sites.listDomains(site.id)).find((d) => d.id === domainId);
    if (!domain) return { error: "That domain wasn't found." };
    const check = await vercel.checkDomain(domain.hostname);
    if (!check) return { error: "Automatic setup is off until the Vercel token is set." };
    await sites.saveDomainCheck(domain.id, check);
    revalidatePath(`${base(ctx)}/${site.id}`);
    return check.status === "failed" ? { error: check.message } : { ok: true, message: check.message };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function removeDomainAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site } = await adminSiteContext(form);
    const domainId = z.uuid().parse(form.get("domainId"));
    const domain = (await sites.listDomains(site.id)).find((d) => d.id === domainId);
    if (!domain) return { error: "That domain wasn't found." };
    await vercel.disconnectDomain(domain.hostname);
    await sites.removeDomain(site, domain.id);
    revalidatePath(`${base(ctx)}/${site.id}`);
    return { ok: true, message: "Domain removed." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function setPrimaryDomainAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site } = await adminSiteContext(form);
    await sites.setPrimaryDomain(site, z.uuid().parse(form.get("domainId")));
    revalidatePath(`${base(ctx)}/${site.id}`);
    return { ok: true, message: "Primary domain updated." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
