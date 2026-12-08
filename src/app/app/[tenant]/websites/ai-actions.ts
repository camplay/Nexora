"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";
import { ForbiddenError, requireTenantRole, type TenantContext } from "@/server/auth/tenant";
import { errorMessage, fieldErrors } from "@/server/actions";
import { recordAuditEvent } from "@/server/services/tenants";
import * as ai from "@/server/services/ai";
import * as sites from "@/server/services/sites";
import { mediaPublicUrl } from "@/server/services/media";
import { siteBriefSchema } from "@/lib/ai/site-brief";
import { REWRITE_KEYS } from "@/lib/ai/rewrite";
import type { FieldDef } from "@/site-engine/fields";
import { contentToPage } from "@/site-engine/content";
import { isSectionType, SECTIONS } from "@/site-engine/registry";
import { parsePageSeo } from "@/site-engine/settings";

// AI actions for the website editor. Same rules as ./actions.ts: the tenant comes from the
// URL slug and the caller's membership, and only owners and admins may edit websites.

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

async function siteFor(slug: string, siteId: string) {
  const ctx = await requireTenantRole(slug, "admin", { write: true });
  const id = z.uuid().safeParse(siteId);
  const site = id.success ? await sites.getSite(ctx.tenant.id, id.data) : null;
  if (!site) throw new ForbiddenError("That website wasn't found.");
  return { ctx, site };
}

async function auditIfImpersonating(ctx: TenantContext, action: string, targetType: string, targetId: string) {
  if (!ctx.impersonationId) return;
  await recordAuditEvent({ tenantId: ctx.tenant.id, action, targetType, targetId, impersonationId: ctx.impersonationId });
}

function friendly(e: unknown) {
  return e instanceof ai.AiError || e instanceof ForbiddenError ? e.message : errorMessage(e);
}

/** "Build my site with AI": writes a whole draft site, then opens it in the editor. */
export async function generateSiteAction(_: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  try {
    const ctx = await requireTenantRole(String(form.get("slug") ?? ""), "admin", { write: true });
    if (!ai.canUseSiteBuilder(ctx)) return { error: "Building a site with AI isn't turned on for this account yet." };
    const parsed = siteBriefSchema.safeParse({
      name: form.get("name"),
      siteSlug: form.get("siteSlug"),
      about: form.get("about") ?? "",
      services: form.get("services") ?? "",
      serviceArea: form.get("serviceArea") ?? "",
      different: form.get("different") ?? "",
      facts: form.get("facts") ?? "",
      tone: form.get("tone") || undefined,
      pages: form.getAll("pages"),
    });
    if (!parsed.success) return fieldErrors(parsed.error);
    const siteId = await ai.generateSite(ctx, parsed.data);
    await auditIfImpersonating(ctx, "site.created_with_ai", "site", siteId);
    target = `/app/${ctx.tenant.slug}/websites/${siteId}?generated=1`;
  } catch (e) {
    return { error: friendly(e) };
  }
  redirect(target);
}

/** Finds a field definition by name in a section, looking inside list items too. */
function findField(fields: FieldDef[], name: string): FieldDef | undefined {
  for (const f of fields) {
    if (f.name === name) return f;
    if (f.kind === "list") {
      const inner = findField(f.fields, name);
      if (inner) return inner;
    }
  }
}

const rewriteInput = z.object({
  slug: z.string().max(60),
  siteId: z.string().max(40),
  sectionType: z.string().max(40),
  fieldName: z.string().max(40),
  value: z.string().max(10000),
  instruction: z.enum(REWRITE_KEYS),
  section: z.record(z.string(), z.unknown()),
});

/** "Rewrite with AI" on one text field. Returns the new text; the editor decides whether to keep it. */
export async function rewriteFieldAction(input: z.input<typeof rewriteInput>): Promise<Result<string>> {
  try {
    const p = rewriteInput.parse(input);
    const { ctx } = await siteFor(p.slug, p.siteId);
    if (!isSectionType(p.sectionType)) return { ok: false, error: "Unknown block." };
    const field = findField(SECTIONS[p.sectionType].fields, p.fieldName);
    if (!field || (field.kind !== "text" && field.kind !== "textarea")) return { ok: false, error: "That field can't be rewritten." };
    const text = await ai.rewriteField(ctx, {
      sectionType: p.sectionType, fieldLabel: field.label, value: p.value, max: field.max ?? 400, instruction: p.instruction, section: p.section,
    });
    return { ok: true, value: text };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

async function pageFor(slug: string, siteId: string, pageId: string) {
  const { ctx, site } = await siteFor(slug, siteId);
  const id = z.uuid().safeParse(pageId);
  const page = id.success ? await sites.getPage(site.id, id.data) : null;
  if (!page) throw new ForbiddenError("That page wasn't found.");
  return { ctx, site, page };
}

/** Suggests Google and sharing text for a page from its saved draft. Nothing is saved. */
export async function suggestSeoAction(input: { slug: string; siteId: string; pageId: string }): Promise<Result<ai.SeoSuggestion>> {
  try {
    const { ctx, site, page } = await pageFor(String(input.slug), String(input.siteId), String(input.pageId));
    const draft = contentToPage(page.path, { title: page.title, seo: page.seo, sections: page.sections });
    const value = await ai.suggestPageSeo(ctx, { title: page.title, path: page.path, sections: draft.sections, focusKeyword: draft.seo.focusKeyword }, site.name);
    return { ok: true, value };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

/**
 * From the SEO page: fills a page's empty Google and sharing fields with AI suggestions and
 * saves them to the draft. Fields the owner already wrote are left alone.
 */
export async function fixPageSeoAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { ctx, site, page } = await pageFor(String(form.get("slug") ?? ""), String(form.get("siteId") ?? ""), String(form.get("pageId") ?? ""));
    const seo = parsePageSeo(page.seo);
    const draft = contentToPage(page.path, { title: page.title, seo, sections: page.sections });
    const s = await ai.suggestPageSeo(ctx, { title: page.title, path: page.path, sections: draft.sections, focusKeyword: seo.focusKeyword }, site.name);
    const next = parsePageSeo({
      ...seo,
      title: seo.title || s.title,
      description: seo.description || s.description,
      ogTitle: seo.ogTitle || s.ogTitle,
      ogDescription: seo.ogDescription || s.ogDescription,
      focusKeyword: seo.focusKeyword || s.focusKeyword,
    });
    await sites.updatePageDetails(site.id, page.id, { title: page.title, path: page.path, seo: next, noindex: page.noindex, show_in_nav: page.show_in_nav });
    await auditIfImpersonating(ctx, "page.seo_ai", "page", page.id);
    revalidatePath(`/app/${ctx.tenant.slug}/seo`);
    revalidatePath(`/app/${ctx.tenant.slug}/websites/${site.id}`, "layout");
    return { ok: true, message: "Suggestions saved to the draft. Publish to make them live." };
  } catch (e) {
    return { error: friendly(e) };
  }
}

/** Describes one photo from the business's own image library. */
export async function describeImageAction(input: { slug: string; siteId: string; url: string; context: string }): Promise<Result<string>> {
  try {
    const { ctx } = await siteFor(String(input.slug), String(input.siteId));
    const url = String(input.url);
    if (!url.startsWith(mediaPublicUrl(`${ctx.tenant.id}/`))) return { ok: false, error: "Only photos from your image library can be described." };
    const text = await ai.describeImage(ctx, url, String(input.context).slice(0, 300));
    return { ok: true, value: text };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}
