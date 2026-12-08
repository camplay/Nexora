import "server-only";
import { z } from "zod";
import { serverEnv } from "@/env";
import type { TenantContext } from "@/server/auth/tenant";
import { createUserClient } from "@/server/db/server";
import { friendlyDbError } from "@/server/services/invitations";
import { listMedia } from "@/server/services/media";
import { getBusinessForSite } from "@/server/services/sites";
import { AiError, AiRefusedError } from "@/server/ai/errors";
import { aiAvailable, runAi } from "@/server/ai/gateway";
import { getAiBalance } from "@/server/ai/wallet";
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
 * AI features for a business. Every request goes through the AI gateway, which holds the
 * business's credits before Claude runs and charges the real cost afterwards.
 */

export { AiError, AiRefusedError, getAiBalance };
/** Whether AI can run on this deployment at all (key set, not paused). */
export const aiConfigured = aiAvailable;

/** Whether this person may use "Build my site with AI" (platform admins first, owners once switched on). */
export function canUseSiteBuilder(ctx: TenantContext) {
  return aiAvailable() && (ctx.profile.is_platform_admin || serverEnv().AI_SITE_BUILDER_FOR_OWNERS);
}

const user = (ctx: TenantContext) => ({ kind: "user" as const, ctx });

function businessSummary(b: Business) {
  const place = [b.city, b.region].filter(Boolean).join(", ");
  return [`Business: ${b.name}`, b.industry && `Industry: ${b.industry}`, place && `Located in: ${place}`, b.service_area?.length && `Serves: ${b.service_area.join(", ")}`, b.phone && `Phone: ${b.phone}`]
    .filter(Boolean)
    .join("\n");
}

// ---------------------------------------------------------------- whole site

/** Writes a full draft website from the questionnaire and saves it. Returns the new site id. */
export async function generateSite(ctx: TenantContext, brief: SiteBrief) {
  const [business, media] = await Promise.all([getBusinessForSite(ctx.tenant.id), listMedia(ctx.tenant.id)]);
  // Claude looks at the newest photos so it can place them sensibly and describe them.
  const photos = media.slice(0, 10).map((m) => ({ url: m.url }));
  const ask = (withPhotos: typeof photos) =>
    runAi(user(ctx), "site_generate", {
      system: SITE_SYSTEM_PROMPT,
      content: [
        { type: "text", text: siteBriefPrompt(brief, { ...business, name: brief.name }, withPhotos) },
        ...withPhotos.flatMap((p) => [
          { type: "text" as const, text: `Photo URL: ${p.url}` },
          { type: "image" as const, source: { type: "url" as const, url: p.url } },
        ]),
      ],
      schema: generatedSiteSchema,
      effort: "medium",
    });
  let result;
  try {
    result = await ask(photos);
  } catch (e) {
    // A photo Claude can't open shouldn't sink the whole site: try once more without photos.
    // (Credit refusals are final: retrying wouldn't change the balance.)
    if (!photos.length || !(e instanceof AiError) || e instanceof AiRefusedError) throw e;
    photos.length = 0;
    result = await ask(photos);
  }
  const { data } = result;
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
  const business = await getBusinessForSite(ctx.tenant.id);
  const sectionDef = SECTIONS[input.sectionType];
  const { data } = await runAi(user(ctx), "field_rewrite", {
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
    effort: "low",
  });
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
  const business = await getBusinessForSite(ctx.tenant.id);
  const { data } = await runAi(user(ctx), "seo_suggest", {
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
    effort: "low",
  });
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
  const business = await getBusinessForSite(ctx.tenant.id);
  const { data } = await runAi(user(ctx), "alt_text", {
    system:
      "Write alt text for a photo on a local business website: one plain sentence under 125 characters describing what is visible, " +
      "useful to someone who can't see it. Mention the kind of work shown when it's clear. Don't start with \"Image of\" or \"Photo of\". Return it in \"text\".",
    content: [
      { type: "image", source: { type: "url", url } },
      { type: "text", text: `${businessSummary(business)}\nWhere the photo appears: ${context}` },
    ],
    schema: rewriteSchema,
  });
  return trimToLength(data.text.trim(), 200);
}
