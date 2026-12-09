import { z } from "zod";

/**
 * Where a website visitor came from, captured in their browser when they land and sent
 * along with a form or booking. Cookieless: it lives in sessionStorage for the visit only.
 * The database cleans every value again (marketing_record_touch).
 */

export const TOUCH_STORAGE_KEY = "nx_touch";
export const UTM_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;
export const CLICK_ID_PARAMS = ["gclid", "gbraid", "wbraid", "fbclid", "msclkid", "ttclid"] as const;

const short = z.string().trim().min(1).max(100);
const clickId = z.string().regex(/^[A-Za-z0-9._~-]{1,300}$/);

export const touchSchema = z.object({
  utm_source: short.optional(),
  utm_medium: short.optional(),
  utm_campaign: short.optional(),
  utm_term: short.optional(),
  utm_content: short.optional(),
  gclid: clickId.optional(),
  gbraid: clickId.optional(),
  wbraid: clickId.optional(),
  fbclid: clickId.optional(),
  msclkid: clickId.optional(),
  ttclid: clickId.optional(),
  landing_page: z.string().max(500).regex(/^\//).optional(),
  referrer_host: z.string().max(255).regex(/^[a-z0-9.-]+$/).optional(),
  landed_at: z.iso.datetime({ offset: true }).optional(),
});
export type Touch = z.infer<typeof touchSchema>;

/** Accepts anything and keeps only the valid parts, so a bad value never blocks a form. */
export function cleanTouch(raw: unknown): Touch | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const field = touchSchema.shape[k as keyof Touch];
    if (!field || typeof v !== "string") continue;
    const r = field.safeParse(v);
    if (r.success && r.data) out[k] = r.data;
  }
  return Object.keys(out).length ? (out as Touch) : undefined;
}

function hasCampaignData(t: Touch) {
  return UTM_PARAMS.some((k) => t[k]) || CLICK_ID_PARAMS.some((k) => t[k]);
}

/**
 * Works out the touch for a page view. A landing with campaign tags or click ids replaces
 * what was stored (the latest campaign wins within a visit); otherwise the first landing of
 * the visit is kept.
 */
export function touchForPageView(
  url: string,
  referrer: string,
  stored: Touch | undefined,
  now: Date,
  basePath = "",
): Touch | undefined {
  const u = URL.parse(url);
  if (!u) return stored;
  const fresh: Record<string, string> = {};
  for (const k of [...UTM_PARAMS, ...CLICK_ID_PARAMS]) {
    const v = u.searchParams.get(k);
    if (v) fresh[k] = v.slice(0, k.startsWith("utm_") ? 100 : 300);
  }
  const ref = URL.parse(referrer);
  if (ref && ref.host !== u.host && /^https?:$/.test(ref.protocol)) fresh.referrer_host = ref.hostname.toLowerCase();
  const path = basePath && u.pathname.startsWith(basePath) ? u.pathname.slice(basePath.length) || "/" : u.pathname;
  fresh.landing_page = path.slice(0, 500);
  fresh.landed_at = now.toISOString();
  const touch = cleanTouch(fresh);
  if (!touch) return stored;
  if (!stored || hasCampaignData(touch)) return touch;
  return stored;
}

/** Reads the touch saved for this visit (browser only). */
export function readStoredTouch(): Touch | undefined {
  try {
    return cleanTouch(JSON.parse(window.sessionStorage.getItem(TOUCH_STORAGE_KEY) ?? "null"));
  } catch {
    return undefined;
  }
}
