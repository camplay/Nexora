import { z } from "zod";

/**
 * Typed, validated environment variables. Import `env` (server) or `publicEnv` (anywhere).
 * Only NEXT_PUBLIC_* values may ever reach the browser.
 */
const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  NEXT_PUBLIC_SITE_URL: z.url().default("http://localhost:3000"),
  /** Cloudflare Turnstile site key for website forms. Public by design. */
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().min(10).optional(),
});

const serverSchema = publicSchema.extend({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
  // AI features. Without a key the AI buttons are hidden and AI actions say it's not set up.
  ANTHROPIC_API_KEY: z.string().min(20).optional(),
  /** "true" stops all AI at once, even if the database can't be reached (emergency switch). */
  AI_DISABLED: z.enum(["true", "false"]).optional(),
  /** Vercel Cron sends it as a bearer token; jobs refuse to run without it. */
  CRON_SECRET: z.string().min(16).optional(),
  /** "true" lets business owners use "Build my site with AI"; otherwise only platform admins see it. */
  AI_SITE_BUILDER_FOR_OWNERS: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  // Website contact form: spam check (Cloudflare Turnstile) and owner emails (Resend).
  TURNSTILE_SECRET_KEY: z.string().min(10).optional(),
  /** Hostnames listed on the Turnstile widget (free plan: up to 10). Forms elsewhere rely on the honeypot and rate limits. */
  TURNSTILE_HOSTNAMES: z.string().optional(),
  IP_HASH_SALT: z.string().min(16).optional(),
  RESEND_API_KEY: z.string().startsWith("re_").optional(),
  EMAIL_FROM: z.string().min(3).optional(),
});

/** On Vercel without an explicit site URL: production uses its main domain, previews their own URL. */
function vercelUrl() {
  const host =
    process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : (process.env.NEXT_PUBLIC_VERCEL_BRANCH_URL ?? process.env.VERCEL_BRANCH_URL ?? process.env.VERCEL_URL);
  return host ? `https://${host}` : undefined;
}

export const publicEnv = publicSchema.parse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || vercelUrl(),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || undefined,
});

export function serverEnv() {
  if (typeof window !== "undefined") {
    throw new Error("serverEnv() must not be called in the browser");
  }
  return serverSchema.parse(process.env);
}
