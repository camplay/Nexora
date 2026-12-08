import { z } from "zod";
import { image, link, text } from "./fields";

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
    })
    .default({ titleSuffix: "", description: "", ogImage: "" }),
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
  .refine((v) => !["sitemap.xml", "robots.txt"].includes(v), "That address is reserved.");
