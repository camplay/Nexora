import { z } from "zod";

// Marketing rules shared by the forms and the server. The database checks the same things.

export const CHANNELS = [
  "paid_search", "paid_social", "social", "email", "sms", "organic_search", "referral", "display", "direct", "offline", "other",
] as const;
export type Channel = (typeof CHANNELS)[number];

export const CHANNEL_LABELS: Record<Channel | "untracked" | "mixed", string> = {
  paid_search: "Paid search",
  paid_social: "Paid social",
  social: "Social media",
  email: "Email",
  sms: "Text messages",
  organic_search: "Search engines",
  referral: "Other websites",
  display: "Display ads",
  direct: "Direct visits",
  offline: "Offline (flyers, phone, signs)",
  other: "Other",
  mixed: "Several channels",
  untracked: "Not tracked",
};

/** Channels a campaign or spend entry can be for (traffic-only ones like "direct" are left out). */
export const CAMPAIGN_CHANNELS = ["paid_search", "paid_social", "social", "email", "sms", "display", "offline", "referral", "other", "mixed"] as const;
export const SPEND_CHANNELS = ["paid_search", "paid_social", "social", "email", "sms", "display", "offline", "referral", "other"] as const;

export const GOALS = ["leads", "bookings", "sales", "awareness", "retention", "reviews"] as const;
export const GOAL_LABELS: Record<(typeof GOALS)[number], string> = {
  leads: "Get leads",
  bookings: "Get bookings",
  sales: "Win sales",
  awareness: "Get known",
  retention: "Bring customers back",
  reviews: "Get reviews",
};

export const STATUSES = ["draft", "active", "paused", "ended"] as const;
export type CampaignStatus = (typeof STATUSES)[number];
export const STATUS_LABELS: Record<CampaignStatus, string> = { draft: "Draft", active: "Active", paused: "Paused", ended: "Ended" };

/** "Spring Cleanup 2027!" -> "spring-cleanup-2027" */
export function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
}

const money = z
  .string()
  .trim()
  .transform((s) => s.replace(/[$,\s]/g, ""))
  .refine((s) => s === "" || /^\d{1,8}(\.\d{1,2})?$/.test(s), "Enter an amount like 250 or 99.50.")
  .transform((s) => (s === "" ? null : Math.round(Number(s) * 100)));

const date = z
  .string()
  .trim()
  .refine((s) => s === "" || /^\d{4}-\d{2}-\d{2}$/.test(s), "Pick a date.")
  .transform((s) => s || null);

const tag = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{0,59}$/, "Use lowercase letters, numbers, dots, dashes or underscores.");

export const campaignSchema = z
  .object({
    name: z.string().trim().min(1, "Name the campaign.").max(120, "Keep the name under 120 characters."),
    slug: z.string().trim().transform((s) => slugify(s)).refine((s) => s.length > 0, "Enter a short name for links."),
    goal: z.enum(GOALS),
    channel: z.enum(CAMPAIGN_CHANNELS),
    status: z.enum(STATUSES),
    startsOn: date,
    endsOn: date,
    budget: money,
    notes: z.string().trim().max(2000, "Keep notes under 2,000 characters.").transform((s) => s || null),
  })
  .refine((v) => !v.startsOn || !v.endsOn || v.endsOn >= v.startsOn, { path: ["endsOn"], message: "The end date is before the start." });
export type CampaignInput = z.output<typeof campaignSchema>;

export const linkSchema = z.object({
  label: z.string().trim().min(1, "Name the link, like \"Facebook ad\".").max(80),
  destination: z
    .string()
    .trim()
    .max(1000)
    .refine((s) => {
      const u = URL.parse(s);
      return !!u && (u.protocol === "https:" || u.protocol === "http:");
    }, "Enter the full page address, starting with https://"),
  source: tag,
  medium: tag,
  content: z.union([z.literal(""), tag]).transform((s) => s || null),
  term: z.string().trim().max(100).transform((s) => s || null),
});
export type LinkInput = z.output<typeof linkSchema>;

/** Ready-made source + medium pairs so tags stay consistent. */
export const LINK_PRESETS = [
  { label: "Facebook ad", source: "facebook", medium: "cpc" },
  { label: "Instagram ad", source: "instagram", medium: "cpc" },
  { label: "Google ad", source: "google", medium: "cpc" },
  { label: "Facebook post", source: "facebook", medium: "social" },
  { label: "Instagram bio or post", source: "instagram", medium: "social" },
  { label: "Nextdoor post", source: "nextdoor", medium: "social" },
  { label: "Email", source: "newsletter", medium: "email" },
  { label: "Text message", source: "sms", medium: "sms" },
  { label: "Flyer or sign QR code", source: "flyer", medium: "offline" },
  { label: "Google Business Profile", source: "google", medium: "organic" },
] as const;

/** The link to share: the destination with the campaign's tags added (existing tags replaced). */
export function trackedUrl(
  link: { destination: string; utm_source: string; utm_medium: string; utm_content?: string | null; utm_term?: string | null },
  campaignSlug: string,
) {
  const u = new URL(link.destination);
  for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) u.searchParams.delete(k);
  u.searchParams.set("utm_source", link.utm_source);
  u.searchParams.set("utm_medium", link.utm_medium);
  u.searchParams.set("utm_campaign", campaignSlug);
  if (link.utm_content) u.searchParams.set("utm_content", link.utm_content);
  if (link.utm_term) u.searchParams.set("utm_term", link.utm_term);
  return u.toString();
}

export const spendSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, "Pick a month."),
  channel: z.enum(SPEND_CHANNELS),
  amount: money.refine((c) => c !== null, "Enter the amount."),
  note: z.string().trim().max(300).transform((s) => s || null),
});
export type SpendInput = z.output<typeof spendSchema>;

export const settingsSchema = z.object({
  windowDays: z.coerce.number().int().min(7, "Use 7 to 90 days.").max(90, "Use 7 to 90 days."),
  model: z.enum(["first", "last"]),
});

// ---------------------------------------------------------------- report maths

export type ReportRow = { leads: number; booked: number; won: number; revenue_cents: number; spend_cents: number };

/** Cost per lead, cost per customer and return on spend; null when it can't be worked out. */
export function ratios(r: ReportRow) {
  return {
    cpl: r.spend_cents > 0 && r.leads > 0 ? Math.round(r.spend_cents / r.leads) : null,
    cac: r.spend_cents > 0 && r.won > 0 ? Math.round(r.spend_cents / r.won) : null,
    roas: r.spend_cents > 0 ? r.revenue_cents / r.spend_cents : null,
    bookedRate: r.leads > 0 ? r.booked / r.leads : null,
    wonRate: r.leads > 0 ? r.won / r.leads : null,
  };
}

export function formatCents(cents: number | null | undefined, opts: { exact?: boolean } = {}) {
  if (cents == null) return "–";
  const exact = opts.exact || Math.abs(cents) < 100_000;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: exact && cents % 100 !== 0 ? 2 : 0,
    maximumFractionDigits: exact && cents % 100 !== 0 ? 2 : 0,
  }).format(cents / 100);
}

export function formatRoas(roas: number | null) {
  return roas == null ? "–" : `${roas >= 10 ? Math.round(roas) : roas.toFixed(1)}x`;
}

export function formatPercent(v: number | null) {
  return v == null ? "–" : `${Math.round(v * 100)}%`;
}

/** Report periods offered on the marketing pages. */
export const PERIODS = { "30d": 30, "90d": 90, "365d": 365 } as const;
export type PeriodKey = keyof typeof PERIODS;
export function periodRange(key: string | undefined, now = new Date()) {
  const k: PeriodKey = key && key in PERIODS ? (key as PeriodKey) : "30d";
  const to = new Date(now.getTime() + 60_000);
  const from = new Date(now.getTime() - PERIODS[k] * 86_400_000);
  return { key: k, from, to };
}
