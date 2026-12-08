import { z } from "zod";
import { image, link, text } from "./fields";

/**
 * A search-console verification code. People often paste the whole meta tag, so the code is
 * pulled out of content="…" when present. Only token characters are allowed.
 */
export const verificationCode = () =>
  z.preprocess(
    (v) => {
      const s = String(v ?? "").trim();
      const m = s.match(/content\s*=\s*["']([^"']*)["']/i);
      return m ? m[1].trim() : s;
    },
    z.string().max(120).regex(/^[A-Za-z0-9_\-=+/.:]*$/, "Paste just the code, or the whole meta tag Google or Bing gives you.").default(""),
  );

/** An optional canonical address: a full https:// link to the page this one duplicates. */
export const canonicalUrlField = () =>
  z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || /^https:\/\/[^\s"'<>]+$/.test(v), "Use a full https:// link.")
    .default("");

/** Site-wide settings stored on sites.settings: header, footer and SEO defaults. */
export const siteSettingsSchema = z.object({
  headerCta: link(),
  showPhoneInHeader: z.boolean().default(true),
  footerText: text(400),
  seo: z
    .object({
      titleSuffix: text(60),
      description: text(300),
      ogImage: image(),
      // Advanced
      googleVerification: verificationCode(),
      bingVerification: verificationCode(),
    })
    .default({ titleSuffix: "", description: "", ogImage: "", googleVerification: "", bingVerification: "" }),
});
export type SiteSettings = z.output<typeof siteSettingsSchema>;

export function parseSettings(raw: unknown): SiteSettings {
  const r = siteSettingsSchema.safeParse(raw ?? {});
  return r.success ? r.data : siteSettingsSchema.parse({});
}

/** Per-page SEO stored on pages.seo. Empty values fall back to the site defaults. */
export const pageSeoSchema = z.object({
  title: text(70),
  description: text(300),
  ogImage: image(),
  // Advanced: social sharing text, canonical address and the phrase the page should rank for.
  ogTitle: text(90),
  ogDescription: text(200),
  canonical: canonicalUrlField(),
  focusKeyword: text(60),
});
export type PageSeo = z.output<typeof pageSeoSchema>;

export function parsePageSeo(raw: unknown): PageSeo {
  const r = pageSeoSchema.safeParse(raw ?? {});
  return r.success ? r.data : pageSeoSchema.parse({});
}

/** Page paths: '' is home; otherwise lowercase words joined by - and /. Mirrors the DB check. */
export const pagePathSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/^\/+|\/+$/g, "").toLowerCase())
  .refine((v) => v === "" || /^[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)*$/.test(v), "Use lowercase letters, numbers and dashes, like services/lawn-care.")
  .refine((v) => v.length <= 200, "Keep the address under 200 characters.")
  .refine((v) => !["sitemap.xml", "robots.txt"].includes(v), "That address is reserved.")
  // Customers' change/cancel links live at /appointment/<code>.
  .refine((v) => !v.startsWith("appointment/"), "Addresses under appointment/ are reserved for booking links.");
