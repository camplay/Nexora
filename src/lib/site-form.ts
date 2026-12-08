import { z } from "zod";
import { normalizePhone } from "@/lib/crm";

// The website contact form's rules, shared by the form (instant feedback) and the server
// (the real check). The database checks the same things again.

export const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "referrer"] as const;

export const siteFormSchema = z
  .object({
    siteId: z.uuid(),
    name: z.string().trim().min(1, "Please enter your name.").max(160, "That name is too long."),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .refine((s) => !s || z.email().safeParse(s).success, "Please check your email address.")
      .transform((s) => s || null),
    phone: z
      .string()
      .trim()
      .max(40)
      .refine((s) => !s || normalizePhone(s) !== null, "Please enter a phone number with area code.")
      .transform((s) => (s ? normalizePhone(s) : null)),
    message: z.string().trim().min(1, "Please tell us what you need.").max(5000, "Please keep your message under 5,000 characters."),
    service: z.string().trim().max(120).default("").transform((s) => s || null),
    page: z.string().trim().max(500).default("/"),
    utm: z.record(z.string(), z.string().max(300)).default({}).transform((u) => {
      const out: Record<string, string> = {};
      for (const k of UTM_KEYS) if (u[k]) out[k] = u[k];
      return out;
    }),
    /** Honeypot: hidden from people, filled in by simple bots. */
    website: z.string().max(500).default(""),
    turnstileToken: z.string().max(4096).default(""),
  })
  .superRefine((v, ctx) => {
    if (!v.email && !v.phone) ctx.addIssue({ code: "custom", path: ["phone"], message: "Please give us a phone number or email so we can reply." });
  });
export type SiteFormInput = z.input<typeof siteFormSchema>;
export type SiteFormData = z.output<typeof siteFormSchema>;

export type SiteFormResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };
