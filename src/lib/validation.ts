import { z } from "zod";
import { MEMBER_ROLES } from "@/server/auth/roles";

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/, "Use 1-48 lowercase letters, numbers or dashes.")
  .refine((s) => !RESERVED_SLUGS.has(s), "That web address is reserved. Pick another.");

/** Slugs used by Nexora itself (including the non-production demo workspace). */
const RESERVED_SLUGS = new Set(["admin", "app", "api", "www", "auth", "invite", "sign-in", "ridgeline", "demo", "nexora"]);

export const createTenantSchema = z.object({
  name: z.string().trim().min(1, "Enter the business name.").max(120),
  slug: slugSchema,
  industry: z.string().trim().max(60).optional().or(z.literal("")),
  timezone: z.string().trim().min(1).default("America/Boise"),
  ownerEmail: z.email("Enter a valid email.").trim().toLowerCase().optional().or(z.literal("")),
});

export const tenantStatusSchema = z.object({
  tenantId: z.uuid(),
  status: z.enum(["active", "suspended", "cancelled"]),
  reason: z.string().trim().max(500).optional(),
});

export const businessProfileSchema = z.object({
  legal_name: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.email("Enter a valid email.").optional().or(z.literal("")),
  website_url: z.url("Enter a full URL, like https://example.com").optional().or(z.literal("")),
  address_line1: z.string().trim().max(200).optional(),
  address_line2: z.string().trim().max(200).optional(),
  city: z.string().trim().max(100).optional(),
  region: z.string().trim().max(100).optional(),
  postal_code: z.string().trim().max(20).optional(),
  review_url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || /^https:\/\/[^\s]+$/.test(v), "Paste the full https:// link to your review page.")
    .optional(),
});

export const inviteSchema = z.object({
  email: z.email("Enter a valid email.").trim().toLowerCase(),
  role: z.enum(MEMBER_ROLES),
});

export const impersonationSchema = z.object({
  tenantId: z.uuid(),
  reason: z.string().trim().min(3, "Give a short reason; it is saved in the audit log.").max(500),
});

/** Blank strings from forms become null so they clear the column. */
export function blanksToNull<T extends Record<string, unknown>>(obj: T) {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, v === "" ? null : v])) as {
    [K in keyof T]: T[K] | null;
  };
}
