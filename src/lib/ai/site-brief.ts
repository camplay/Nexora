import { z } from "zod";
import { slugSchema } from "@/lib/validation";

/** The questionnaire behind "Build my site with AI". Shared by the form and the server action. */

export const TONES = {
  friendly: "Friendly and down to earth",
  premium: "Polished and premium",
  straightforward: "Straightforward, no fluff",
} as const;
export type Tone = keyof typeof TONES;

export const OPTIONAL_PAGES = {
  services: "Services",
  about: "About us",
  faq: "Questions (FAQ)",
  contact: "Contact",
} as const;
export type OptionalPage = keyof typeof OPTIONAL_PAGES;

const answer = (max: number, message?: string) =>
  z.string().trim().max(max, `Keep this under ${max} characters.`).refine((v) => !message || v.length > 0, message ?? "");

export const siteBriefSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(120),
  siteSlug: slugSchema,
  about: answer(1500, "Tell us what your business does."),
  services: answer(3000, "List at least one service."),
  serviceArea: answer(600),
  different: answer(1000),
  facts: answer(800),
  tone: z.enum(Object.keys(TONES) as [Tone, ...Tone[]]).default("friendly"),
  pages: z.array(z.enum(Object.keys(OPTIONAL_PAGES) as [OptionalPage, ...OptionalPage[]])).max(4).default(["services", "about", "contact"]),
});
export type SiteBrief = z.output<typeof siteBriefSchema>;
