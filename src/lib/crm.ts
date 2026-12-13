import { z } from "zod";

// Shared CRM rules: the same checks run in forms, Server Actions and (where it matters)
// again as database constraints.

export const CONTACT_SOURCES = ["manual", "website", "phone", "referral", "import", "other"] as const;
export type ContactSource = (typeof CONTACT_SOURCES)[number];
export const SOURCE_LABELS: Record<ContactSource, string> = {
  manual: "Added by hand",
  website: "Website",
  phone: "Phone call",
  referral: "Referral",
  import: "Import",
  other: "Other",
};

export const CONTACTS_PAGE_SIZE = 50;

/** A 1-based page number from the URL; anything odd is page 1. */
export function parsePage(value: unknown) {
  const n = typeof value === "string" && /^\d{1,5}$/.test(value) ? Number(value) : 1;
  return n >= 1 ? n : 1;
}

export const STAGE_KINDS = ["open", "won", "lost"] as const;
export type StageKind = (typeof STAGE_KINDS)[number];
export const STAGE_KIND_LABELS: Record<StageKind, string> = { open: "Open", won: "Won", lost: "Lost" };

export const NOTE_TYPES = ["note", "call", "email", "sms"] as const;
export type NoteType = (typeof NOTE_TYPES)[number];
export const NOTE_TYPE_LABELS: Record<NoteType, string> = { note: "Note", call: "Call", email: "Email", sms: "Text" };

/**
 * Turns what people type into one phone format (E.164, like +12085551234) so the same
 * number always matches. Numbers without a country code are treated as US/Canada.
 * Returns null when it can't be a phone number.
 */
export function normalizePhone(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (/[a-z]/i.test(raw.replace(/\s*(ext\.?|x)\s*\d+$/i, ""))) return null;
  const withoutExt = raw.replace(/\s*(ext\.?|x)\s*\d+$/i, "");
  const digits = withoutExt.replace(/\D/g, "");
  if (withoutExt.trim().startsWith("+")) {
    return /^[1-9]\d{6,14}$/.test(digits) ? `+${digits}` : null;
  }
  if (withoutExt.trim().startsWith("00")) {
    const intl = digits.slice(2);
    return /^[1-9]\d{6,14}$/.test(intl) ? `+${intl}` : null;
  }
  if (digits.length === 10 && /^[2-9]/.test(digits)) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1") && /^[2-9]/.test(digits[1])) return `+${digits}`;
  return null;
}

/** +12085551234 → (208) 555-1234. Other countries keep the international form. */
export function formatPhone(e164: string | null | undefined) {
  if (!e164) return "";
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

/** "Lawn care, VIP,  vip" → ["lawn care", "vip"]. Lowercase, trimmed, unique, at most 20. */
export function parseTags(input: string): string[] {
  const out: string[] = [];
  for (const part of input.split(",")) {
    const tag = part.trim().replace(/\s+/g, " ").toLowerCase().slice(0, 40);
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out;
}

/** "$1,250.50" → 125050 cents. Empty → null. Invalid → NaN. */
export function parseMoney(input: string): number | null {
  const s = input.trim().replace(/[$,\s]/g, "");
  if (!s) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return Number.NaN;
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

export function formatMoney(cents: number | null | undefined, opts: { whole?: boolean } = {}) {
  if (cents == null) return "";
  const whole = opts.whole ?? cents % 100 === 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(cents / 100);
}

/** A sort key between two neighbors, so moving a card only updates that card. */
export function positionBetween(before: number | null, after: number | null) {
  if (before == null && after == null) return 0;
  if (before == null) return (after as number) - 1;
  if (after == null) return before + 1;
  return (before + after) / 2;
}

/** Strips characters that would change the meaning of a search filter. */
export function cleanSearch(q: string) {
  return q.replace(/[%_,()*\\"'.:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

// ---------------------------------------------------------------- dates in the business's time zone

function zoneOffsetMs(utcMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - utcMs;
}

/** "2026-12-10" in the business's time zone → the UTC instant of 12:00 that day. */
export function dateInZoneToIso(date: string, timeZone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  if (Number.isNaN(guess)) return null;
  return new Date(guess - zoneOffsetMs(guess, timeZone)).toISOString();
}

/** The calendar date (YYYY-MM-DD) of an instant in the business's time zone. */
export function isoToDateInZone(iso: string | Date, timeZone: string) {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export type DueState = "overdue" | "today" | "upcoming" | "none";
export function dueState(dueAt: string | null, now: Date, timeZone: string): DueState {
  if (!dueAt) return "none";
  const due = isoToDateInZone(dueAt, timeZone);
  const today = isoToDateInZone(now, timeZone);
  return due < today ? "overdue" : due === today ? "today" : "upcoming";
}

// ---------------------------------------------------------------- form schemas

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((s) => s || null);

export const contactSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a name.").max(160),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .refine((s) => !s || z.email().safeParse(s).success, "Enter a valid email.")
      .transform((s) => s || null),
    phone: z
      .string()
      .trim()
      .refine((s) => !s || normalizePhone(s) !== null, "Enter a phone number with area code.")
      .transform((s) => (s ? normalizePhone(s) : null)),
    address: optionalText(300),
    source: z.enum(CONTACT_SOURCES).default("manual"),
    tags: z
      .string()
      .default("")
      .transform(parseTags)
      .refine((t) => t.length <= 20, "Use 20 tags or fewer."),
  });
export type ContactInput = z.infer<typeof contactSchema>;

export const leadSchema = z.object({
  title: z.string().trim().min(1, "Describe the job.").max(160),
  service: optionalText(120),
  value: z
    .string()
    .default("")
    .transform(parseMoney)
    .refine((v) => v === null || (Number.isFinite(v) && v <= 100_000_000), "Enter an amount like 450 or 1,250.50."),
});
export type LeadInput = z.infer<typeof leadSchema>;

/** "Dec 8" (or "Dec 8, 2025" for other years), in the business's time zone. */
export function formatDay(iso: string, timeZone: string, now = new Date()) {
  const d = new Date(iso);
  const sameYear = isoToDateInZone(d, timeZone).slice(0, 4) === isoToDateInZone(now, timeZone).slice(0, 4);
  return new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) }).format(d);
}

/** "Dec 8, 3:42 PM" in the business's time zone. */
export function formatDateTime(iso: string, timeZone: string, now = new Date()) {
  return `${formatDay(iso, timeZone, now)}, ${new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(iso))}`;
}

/** PostgREST filter matching a name, email or phone, or null for an empty search. */
export function contactSearchFilter(input: string) {
  const q = cleanSearch(input);
  if (!q) return null;
  const digits = q.replace(/\D/g, "");
  const ors = [`name.ilike.%${q}%`, `email.ilike.%${q}%`];
  if (digits.length >= 3) ors.push(`phone.like.%${digits}%`);
  return ors.join(",");
}
