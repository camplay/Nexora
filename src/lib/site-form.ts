import { z } from "zod";
import { normalizePhone } from "@/lib/crm";
import { cleanTouch } from "@/lib/marketing/touch";

// The website contact form's rules, shared by the form (instant feedback) and the server
// (the real check). The database checks the same things again.

export const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "referrer"] as const;

/** Missing or null text fields count as empty, so the field-level message is the one shown. */
const text = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v == null ? "" : v), schema);

export const siteFormSchema = z
  .object({
    siteId: z.uuid(),
    name: text(z.string().trim().min(1, "Please enter your name.").max(160, "That name is too long.")),
    email: text(z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .refine((s) => !s || z.email().safeParse(s).success, "Please check your email address.")
      .transform((s) => s || null)),
    phone: text(z
      .string()
      .trim()
      .max(40)
      .refine((s) => !s || normalizePhone(s) !== null, "Please enter a phone number with area code.")
      .transform((s) => (s ? normalizePhone(s) : null))),
    message: text(z.string().trim().min(1, "Please tell us what you need.").max(5000, "Please keep your message under 5,000 characters.")),
    service: text(z.string().trim().max(120).transform((s) => s || null)),
    page: z.string().trim().max(500).default("/"),
    utm: z.record(z.string(), z.string().max(300)).default({}).transform((u) => {
      const out: Record<string, string> = {};
      for (const k of UTM_KEYS) if (u[k]) out[k] = u[k];
      return out;
    }),
    /** Where the visitor came from (see lib/marketing/touch.ts). Bad parts are dropped, never refused. */
    touch: z.unknown().optional().transform(cleanTouch),
    /** Honeypot: hidden from people, filled in by simple bots. */
    website: text(z.string().max(500)),
    turnstileToken: text(z.string().max(4096)),
  })
  .superRefine((v, ctx) => {
    if (!v.email && !v.phone) ctx.addIssue({ code: "custom", path: ["phone"], message: "Please give us a phone number or email so we can reply." });
  });
export type SiteFormInput = z.input<typeof siteFormSchema>;
export type SiteFormData = z.output<typeof siteFormSchema>;

export type SiteFormResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** The Nexora app's own host plus the comma-separated list registered with Cloudflare. */
export function turnstileHostList(siteUrl: string | undefined, listed: string | undefined): string[] {
  const own = siteUrl ? (URL.parse(siteUrl)?.hostname ?? "") : "";
  const extra = (listed ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  return [...new Set([own, ...extra].filter(Boolean))];
}
