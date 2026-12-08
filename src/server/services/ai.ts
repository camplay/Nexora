import "server-only";
import { z } from "zod";
import { serverEnv } from "@/env";
import type { TenantContext } from "@/server/auth/tenant";
import { createUserClient } from "@/server/db/server";
import { friendlyDbError } from "@/server/services/invitations";
import { listMedia } from "@/server/services/media";
import { getBusinessForSite } from "@/server/services/sites";
import { AiError, aiConfigured, generateJson, MODELS, type AiUsage } from "@/server/integrations/anthropic";
import { trimToLength } from "@/lib/ai/json-schema";
import { cleanGeneratedSite, generatedSiteSchema, SITE_SYSTEM_PROMPT, siteBriefPrompt } from "@/lib/ai/site-generation";
import type { SiteBrief } from "@/lib/ai/site-brief";
import { REWRITE_INSTRUCTIONS, type RewriteInstruction } from "@/lib/ai/rewrite";
import { pageText } from "@/site-engine/seo-checks";
import { parseSettings } from "@/site-engine/settings";
import { SECTIONS, type ParsedSection, type SectionType } from "@/site-engine/registry";
import { PALETTES, parseTheme } from "@/site-engine/theme";
import type { Business } from "@/site-engine/types";

/**
 * AI features for a business. Every request checks the business's monthly AI allowance
 * first and records what it cost afterwards. Platform admins are not limited.
 */

type Feature = "site_generate" | "field_rewrite" | "seo_suggest" | "alt_text";

export { AiError, aiConfigured };

export async function aiSpend(tenantId: string) {
  const supabase = await createUserClient();
  const { data } = await supabase.rpc("ai_spend_this_month", { p_tenant: tenantId });
  const spentUsd = Number(data ?? 0) / 1_000_000;
  const limitUsd = serverEnv().AI_MONTHLY_BUDGET_USD;
  return { spentUsd, limitUsd };
}

/** Whether this person may use "Build my site with AI" (platform admins first, owners once switched on). */
export function canUseSiteBuilder(ctx: TenantContext) {
  return aiConfigured() && (ctx.profile.is_platform_admin || serverEnv().AI_SITE_BUILDER_FOR_OWNERS);
}

async function guard(ctx: TenantContext) {
  if (!aiConfigured()) throw new AiError("AI isn't set up yet. It turns on once the AI key is added.");
  if (ctx.profile.is_platform_admin) return;
  const { spentUsd, limitUsd } = await aiSpend(ctx.tenant.id);
  if (spentUsd >= limitUsd) throw new AiError("This month's AI allowance is used up. It resets on the 1st.");
}

async function record(ctx: TenantContext, feature: Feature, usage: AiUsage, metadata: Record<string, string> = {}) {
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("record_ai_usage", {
    p_tenant: ctx.tenant.id, p_feature: feature, p_model: usage.model,
    p_input: usage.inputTokens, p_output: usage.outputTokens, p_cost: usage.costMicroUsd, p_metadata: metadata,
  });
  if (error) throw new Error(friendlyDbError(error.message));
}

function businessSummary(b: Business) {
  const place = [b.city, b.region].filter(Boolean).join(", ");
  return [`Business: ${b.name}`, b.industry && `Industry: ${b.industry}`, place && `Located in: ${place}`, b.service_area?.length && `Serves: ${b.service_area.join(", ")}`, b.phone && `Phone: ${b.phone}`]
    .filter(Boolean)
    .join("\n");
}

// ---------------------------------------------------------------- whole site

/** Writes a full draft website from the questionnaire and saves it. Returns the new site id. */
export async function generateSite(ctx: TenantContext, brief: SiteBrief) {
  await guard(ctx);
  const [business, media] = await Promise.all([getBusinessForSite(ctx.tenant.id), listMedia(ctx.tenant.id)]);
  // Claude looks at the newest photos so it can place them sensibly and describe them.
  const photos = media.slice(0, 10).map((m) => ({ url: m.url }));
  const ask = (withPhotos: typeof photos) =>
    generateJson({
      model: MODELS.site,
      system: SITE_SYSTEM_PROMPT,
      content: [
        { type: "text", text: siteBriefPrompt(brief, { ...business, name: brief.name }, withPhotos) },
        ...withPhotos.flatMap((p) => [
          { type: "text" as const, text: `Photo URL: ${p.url}` },
          { type: "image" as const, source: { type: "url" as const, url: p.url } },
        ]),
      ],
      schema: generatedSiteSchema,
      maxTokens: 32000,
      effort: "medium",
    });
  let result;
  try {
    result = await ask(photos);
  } catch (e) {
    // A photo Claude can't open shouldn't sink the whole site: try once more without photos.
    if (!photos.length || !(e instanceof AiError)) throw e;
    photos.length = 0;
    result = await ask(photos);
  }
  const { data, usage } = result;
  await record(ctx, "site_generate", usage);
  const clean = cleanGeneratedSite(data, new Set(photos.map((p) => p.url)));
  const palette = PALETTES.find((p) => p.key === clean.palette) ?? PALETTES[0];
  const theme = parseTheme({ colors: palette.colors, fonts: clean.fonts });
  const home = clean.pages.find((p) => p.path === "");
  const settings = parseSettings({
    headerCta: business.phone ? { label: "Call now", href: `tel:${business.phone.replace(/[^\d+]/g, "")}` } : { label: "Contact us", href: clean.pages.some((p) => p.path === "contact") ? "/contact" : "/" },
    seo: { titleSuffix: brief.name, description: home?.seo.description ?? "" },
  });

  const supabase = await createUserClient();
  const { data: site, error } = await supabase
    .from("sites")
    .insert({ tenant_id: ctx.tenant.id, name: brief.name, slug: brief.siteSlug, theme, settings })
    .select("id")
    .single();
  if (error) throw new Error(friendlyDbError(error.message));
  const siteId = (site as { id: string }).id;
  const { error: pagesError } = await supabase
    .from("pages")
    .insert(clean.pages.map((p) => ({ tenant_id: ctx.tenant.id, site_id: siteId, title: p.title, path: p.path, position: p.position, seo: p.seo, sections: p.sections })));
  if (pagesError) {
    // Leave no half-built site behind.
    await supabase.from("pages").delete().eq("site_id", siteId);
    throw new Error(friendlyDbError(pagesError.message));
  }
  return siteId;
}

// ---------------------------------------------------------------- one field

const rewriteSchema = z.object({ text: z.string() });

export async function rewriteField(
  ctx: TenantContext,
  input: { sectionType: SectionType; fieldLabel: string; value: string; max: number; instruction: RewriteInstruction; section: Record<string, unknown> },
) {
  await guard(ctx);
  const business = await getBusinessForSite(ctx.tenant.id);
  const sectionDef = SECTIONS[input.sectionType];
  const { data, usage } = await generateJson({
    model: MODELS.edit,
    system:
      "You edit one field of a small local business's website. Return only the new text for that field in \"text\". " +
      "Use only facts from the business details, the block's other fields and the current text; never invent reviews, prices, awards, licenses, years in business or guarantees. " +
      `Keep it under ${input.max} characters. Plain text only: no markdown, no quotes around it, no emoji.`,
    content: [
      businessSummary(business),
      `\nBlock: ${sectionDef.label} (${sectionDef.description})`,
      `Field: ${input.fieldLabel}`,
      `Other fields in this block (JSON): ${JSON.stringify(input.section).slice(0, 4000)}`,
      `\nCurrent text: ${input.value ? input.value : "(empty)"}`,
      `\nTask: ${REWRITE_INSTRUCTIONS[input.instruction].prompt}`,
    ].join("\n"),
    schema: rewriteSchema,
    maxTokens: 2000,
    effort: "low",
  });
  await record(ctx, "field_rewrite", usage, { section: input.sectionType });
  return trimToLength(data.text.trim(), input.max);
}

// ---------------------------------------------------------------- SEO

const seoSuggestionSchema = z.object({
  title: z.string(),
  description: z.string(),
  ogTitle: z.string(),
  ogDescription: z.string(),
  focusKeyword: z.string(),
});
export type SeoSuggestion = z.output<typeof seoSuggestionSchema>;

export async function suggestPageSeo(ctx: TenantContext, page: { title: string; path: string; sections: ParsedSection[]; focusKeyword: string }, siteName: string) {
  await guard(ctx);
  const business = await getBusinessForSite(ctx.tenant.id);
  const { data, usage } = await generateJson({
    model: MODELS.edit,
    system:
      "You are a local SEO specialist. Suggest search settings for one page of a small local business website. " +
      "title: the Google title, 30 to 60 characters, leading with the main service and town; the site name is added after it automatically, so don't include it. " +
      "description: 120 to 155 characters, a concrete benefit and a call to action. " +
      "ogTitle and ogDescription: friendlier versions for social sharing (under 90 and 200 characters). " +
      "focusKeyword: the 2 to 4 word phrase a local customer would search, in lowercase, e.g. \"lawn aeration boise\". Keep the current one if it is good. " +
      "Use only facts from the page; never invent prices, reviews or awards.",
    content: [
      businessSummary(business),
      `Site name: ${siteName}`,
      `\nPage: ${page.title} (address: /${page.path})`,
      page.focusKeyword ? `Current focus keyword: ${page.focusKeyword}` : "",
      `\nPage text:\n${pageText(page.sections).slice(0, 8000)}`,
    ].join("\n"),
    schema: seoSuggestionSchema,
    maxTokens: 1500,
    effort: "low",
  });
  await record(ctx, "seo_suggest", usage, { path: page.path });
  return {
    title: trimToLength(data.title.trim(), 70),
    description: trimToLength(data.description.trim(), 300),
    ogTitle: trimToLength(data.ogTitle.trim(), 90),
    ogDescription: trimToLength(data.ogDescription.trim(), 200),
    focusKeyword: trimToLength(data.focusKeyword.trim().toLowerCase(), 60),
  } satisfies SeoSuggestion;
}

/** A short description of one photo for screen readers and Google. */
export async function describeImage(ctx: TenantContext, url: string, context: string) {
  await guard(ctx);
  const business = await getBusinessForSite(ctx.tenant.id);
  const { data, usage } = await generateJson({
    model: MODELS.fast,
    system:
      "Write alt text for a photo on a local business website: one plain sentence under 125 characters describing what is visible, " +
      "useful to someone who can't see it. Mention the kind of work shown when it's clear. Don't start with \"Image of\" or \"Photo of\". Return it in \"text\".",
    content: [
      { type: "image", source: { type: "url", url } },
      { type: "text", text: `${businessSummary(business)}\nWhere the photo appears: ${context}` },
    ],
    schema: rewriteSchema,
    maxTokens: 500,
  });
  await record(ctx, "alt_text", usage);
  return trimToLength(data.text.trim(), 200);
}
