import { z } from "zod";
import { text } from "@/site-engine/fields";
import { SECTIONS, newSection, newSectionId, parseSection, type SectionType, type StoredSection } from "@/site-engine/registry";
import { pagePathSchema, pageSeoSchema } from "@/site-engine/settings";
import { FONT_CHOICES, PALETTES, type FontKey } from "@/site-engine/theme";
import type { Business } from "@/site-engine/types";
import { OPTIONAL_PAGES, TONES, type SiteBrief } from "./site-brief";

/**
 * Turning a questionnaire into a draft website. Claude returns pages made of the same
 * blocks the editor uses; this file builds the request and cleans up the answer.
 * Pure functions only, so it can be tested without Claude or a database.
 */

/** Blocks the AI may write. Reviews and numbers are left out (they must come from the owner), and so is booking (it needs services and hours set up first). */
export const AI_SECTION_TYPES = (Object.keys(SECTIONS) as SectionType[]).filter((t) => !["testimonials", "stats", "booking"].includes(t) && !("custom" in SECTIONS[t]));

const sectionUnion = z.union(
  AI_SECTION_TYPES.map((t) => z.object({ type: z.literal(t), data: SECTIONS[t].schema })) as unknown as [z.ZodObject, z.ZodObject, ...z.ZodObject[]],
);

const paletteKeys = PALETTES.map((p) => p.key) as [string, ...string[]];
const fontKeys = Object.keys(FONT_CHOICES) as [FontKey, ...FontKey[]];

export const generatedSiteSchema = z.object({
  palette: z.enum(paletteKeys),
  headingFont: z.enum(fontKeys),
  bodyFont: z.enum(fontKeys),
  pages: z
    .array(
      z.object({
        title: text(60),
        path: z.string().max(80),
        seoTitle: text(70),
        seoDescription: text(300),
        focusKeyword: text(60),
        sections: z.array(sectionUnion).max(12),
      }),
    )
    .min(1)
    .max(6),
});
export type GeneratedSite = z.output<typeof generatedSiteSchema>;

export const SITE_SYSTEM_PROMPT = `You write websites for small local home-service businesses (lawn care, cleaning, plumbing, roofing and similar) on the Nexora platform.

You return the site as JSON: a color palette, two fonts, and pages built from a fixed set of blocks. Each block has a "type" and a "data" object whose fields are shown in the schema.

Rules you must follow:
- Use only facts given to you about the business. Never invent reviews, testimonials, star ratings, awards, licenses, certifications, insurance, guarantees, years in business, team size, prices, discounts or statistics. If a fact isn't given, leave it out.
- Write in plain, warm English a customer can skim on a phone: short sentences, concrete benefits, no jargon, no exclamation marks in headings.
- Match the requested tone.
- Help local search: mention the main town and service area naturally in headings and text, and give each page a distinct Google title (under 60 characters) and description (120 to 155 characters), plus a focus keyword such as "lawn care boise".
- Keep within each field's length; short fields are headlines, not sentences.
- Buttons: use "tel:" links with the business phone when given, otherwise link to "/contact". Internal links must point to pages you create, written like "/services".
- Photos: only use the photo URLs listed under "Photos you may use", with a short factual description in the matching alt or imageAlt field. Otherwise leave image fields empty.
- The home page has path "" and comes first. Other paths are short, lowercase and dashed, like "services" or "about".
- The home page should usually have: hero, services, features (why choose us), process (how it works), serviceArea, faq, cta. Aim for 300+ words on the home page.
- A services page can describe each service in more depth. An about page tells the story using only the facts given. A contact page uses the contact block and a short intro.`;

export function siteBriefPrompt(brief: SiteBrief, business: Business, photos: { url: string }[]) {
  const place = [business.city, business.region].filter(Boolean).join(", ");
  const lines = [
    `Business name: ${brief.name}`,
    business.industry ? `Industry: ${business.industry}` : "",
    place ? `Based in: ${place}` : "",
    business.phone ? `Phone: ${business.phone}` : "No phone number given.",
    business.email ? `Email: ${business.email}` : "",
    (business.service_area ?? []).length ? `Service area from settings: ${business.service_area!.join(", ")}` : "",
    "",
    `What the business does:\n${brief.about}`,
    `\nServices (one per line):\n${brief.services}`,
    brief.serviceArea ? `\nService area in their words:\n${brief.serviceArea}` : "",
    brief.different ? `\nWhat makes them different:\n${brief.different}` : "",
    brief.facts ? `\nFacts they are happy to publish:\n${brief.facts}` : "\nNo other facts were given.",
    `\nTone: ${TONES[brief.tone]}`,
    `Pages to create: Home${brief.pages.map((p) => `, ${OPTIONAL_PAGES[p]}`).join("")}`,
    `\nColor palettes to choose from: ${PALETTES.map((p) => `${p.key} (${p.label})`).join("; ")}`,
    `Fonts to choose from: ${Object.entries(FONT_CHOICES).map(([k, v]) => `${k} (${v})`).join(", ")}`,
    photos.length ? `\nPhotos you may use: ${photos.length}, attached below, each right after a line giving its URL. Put the URL in image or src fields.` : "\nNo photos are available; leave image fields empty.",
  ];
  return lines.filter((l) => l !== "").join("\n");
}

export type CleanPage = { title: string; path: string; position: number; seo: z.output<typeof pageSeoSchema>; sections: StoredSection[] };

/**
 * Makes the AI's answer safe to save: valid unique paths with home first, photos only from
 * the business's own library, links only to real pages, every block re-validated, and an
 * empty, hidden Reviews block for the owner to fill with real reviews.
 */
export function cleanGeneratedSite(site: GeneratedSite, allowedImages: Set<string>): { palette: string; fonts: { heading: FontKey; body: FontKey }; pages: CleanPage[] } {
  const used = new Set<string>();
  const pages: { title: string; path: string; seo: CleanPage["seo"]; raw: GeneratedSite["pages"][number]["sections"] }[] = [];
  site.pages.forEach((p, i) => {
    let path = i === 0 ? "" : pagePathSchema.safeParse(p.path).data ?? "";
    if (i > 0 && (path === "" || used.has(path))) path = pagePathSchema.safeParse(p.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")).data ?? `page-${i}`;
    if (used.has(path)) return;
    used.add(path);
    const seo = pageSeoSchema.parse({ title: p.seoTitle, description: p.seoDescription, focusKeyword: p.focusKeyword });
    pages.push({ title: p.title || (path === "" ? "Home" : path), path, seo, raw: p.sections });
  });

  const fixHref = (href: string) => {
    if (!href) return "";
    if (/^(tel:|mailto:|#)/.test(href)) return href;
    if (href.startsWith("/")) {
      const target = href.replace(/^\/+|\/+$/g, "").split("#")[0];
      return used.has(target) ? `/${target}` : used.has("contact") ? "/contact" : "";
    }
    return ""; // No outside links from generated copy.
  };
  const scrub = (v: unknown, key = ""): unknown => {
    if (typeof v === "string") {
      if (key === "image" || key === "src") return allowedImages.has(v) ? v : "";
      if (key === "href") return fixHref(v);
      return v;
    }
    if (Array.isArray(v)) return v.map((x) => scrub(x, key));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x, k)]));
    return v;
  };

  const out: CleanPage[] = pages.map((p, i) => {
    const sections: StoredSection[] = [];
    for (const raw of p.raw) {
      const candidate = { id: newSectionId(), type: String(raw.type), hidden: false, data: scrub(raw.data) as Record<string, unknown> };
      const r = parseSection(candidate);
      if (r.ok) sections.push({ ...candidate, data: r.section.data as Record<string, unknown> });
    }
    if (p.path === "") {
      const cta = sections.findIndex((s) => s.type === "cta");
      const reviews = { ...newSection("testimonials", { heading: "What our customers say" }), hidden: true };
      sections.splice(cta >= 0 ? cta : sections.length, 0, reviews);
    }
    return { title: p.title, path: p.path, position: i * 10, seo: p.seo, sections };
  });

  return { palette: site.palette, fonts: { heading: site.headingFont, body: site.bodyFont }, pages: out };
}
