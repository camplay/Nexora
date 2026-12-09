/**
 * The zod-free part of the website contact form's rules. The form on client websites imports
 * from here so public pages don't download zod (about 31 KB gzipped). The schema itself is in
 * ./site-form.ts, which re-exports these.
 */

export const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "referrer"] as const;

export type SiteFormResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };
