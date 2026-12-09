import { z } from "zod";
import { cleanTouch } from "@/lib/marketing/touch";
import { normalizePhone } from "@/lib/crm";

// Booking rules shared by the dashboard forms, the website widget and the server. The
// database checks the same limits again.

/** ISO weekdays, as stored: 1 = Monday ... 7 = Sunday. */
export const WEEKDAYS = [
  { n: 1, short: "Mon", label: "Monday" },
  { n: 2, short: "Tue", label: "Tuesday" },
  { n: 3, short: "Wed", label: "Wednesday" },
  { n: 4, short: "Thu", label: "Thursday" },
  { n: 5, short: "Fri", label: "Friday" },
  { n: 6, short: "Sat", label: "Saturday" },
  { n: 7, short: "Sun", label: "Sunday" },
] as const;

export const APPOINTMENT_STATUSES = ["scheduled", "completed", "cancelled", "no_show"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  scheduled: "Scheduled",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No-show",
};

/** Badge colour for each appointment status (see StatusBadge). */
export const STATUS_TONES: Record<AppointmentStatus, "info" | "success" | "neutral" | "warning"> = { scheduled: "info", completed: "success", cancelled: "neutral", no_show: "warning" };

export const SLOT_INTERVALS = [10, 15, 20, 30, 45, 60, 90, 120] as const;

/** "1 hr 30 min", "45 min", "2 hr". */
export function formatDuration(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

/** "9:00 AM" → keeps "HH:MM" from a Postgres time ("09:00:00"). */
export function timeValue(t: string) {
  return t.slice(0, 5);
}

export function formatClock(t: string) {
  const [h, m] = timeValue(t).split(":").map(Number);
  const d = new Date(Date.UTC(2000, 0, 1, h, m));
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" }).format(d);
}

/** Time of an instant in the business's time zone, like "9:30 AM". */
export function formatTimeInZone(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

/** "Wednesday, December 16" in the business's time zone. */
export function formatLongDay(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric" }).format(new Date(iso));
}

/** Adds days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The Monday on or before a YYYY-MM-DD date. */
export function weekStart(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

/** "Mon, Dec 14" for a YYYY-MM-DD date. */
export function formatDateLabel(date: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...opts }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

/**
 * The instant for a wall-clock date and time in a time zone, e.g. ("2026-12-16", "09:30",
 * "America/Boise"). Correct across daylight-saving changes.
 */
export function zonedToIso(date: string, time: string, timeZone: string): string | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const tm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!dm || !tm) return null;
  const wall = Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +tm[1], +tm[2]);
  let guess = wall;
  for (let i = 0; i < 3; i++) {
    const offset = offsetAt(guess, timeZone);
    const next = wall - offset;
    if (next === guess) break;
    guess = next;
  }
  return Number.isNaN(guess) ? null : new Date(guess).toISOString();
}

function offsetAt(utcMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(utcMs));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute")) - Math.floor(utcMs / 60_000) * 60_000;
}

/** "HH:MM" of an instant in a time zone, for time inputs. */
export function isoToTimeInZone(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

// ---------------------------------------------------------------- dashboard forms

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((s) => s || null);

const minutes = (min: number, max: number, label: string) =>
  z.coerce
    .number({ message: `Enter ${label} in minutes.` })
    .int(`Use whole minutes for ${label}.`)
    .min(min, `${label[0].toUpperCase()}${label.slice(1)} must be at least ${min} minutes.`)
    .max(max, `${label[0].toUpperCase()}${label.slice(1)} can be at most ${max} minutes.`);

export const serviceSchema = z.object({
  name: z.string().trim().min(1, "Give the service a name.").max(120, "Keep the name under 120 characters."),
  description: optionalText(1000),
  duration_min: minutes(5, 1440, "length"),
  buffer_before_min: minutes(0, 240, "time before"),
  buffer_after_min: minutes(0, 240, "time after"),
  price: z
    .string()
    .trim()
    .transform((s) => s.replace(/[$,\s]/g, ""))
    .refine((s) => !s || /^\d{1,7}(\.\d{1,2})?$/.test(s), "Enter a price like 75 or 75.50.")
    .transform((s) => (s ? Math.round(Number(s) * 100) : null)),
  is_bookable: z.boolean(),
});
export type ServiceInput = Omit<z.output<typeof serviceSchema>, "price"> & { price_cents: number | null };

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time.");
export const hoursWindowSchema = z
  .object({ weekday: z.coerce.number().int().min(1).max(7), start: clock, end: clock })
  .refine((w) => w.end > w.start, { path: ["end"], message: "The end must be after the start." });

export const blockedDatesSchema = z
  .object({
    starts_on: z.iso.date("Pick a start date."),
    ends_on: z.string().trim(),
    reason: optionalText(200),
  })
  .transform((v) => ({ ...v, ends_on: v.ends_on || v.starts_on }))
  .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v.ends_on) && v.ends_on >= v.starts_on, { path: ["ends_on"], message: "The end date can't be before the start." });

export const bookingSettingsSchema = z.object({
  slot_interval_min: z.coerce.number().refine((n) => (SLOT_INTERVALS as readonly number[]).includes(n), "Pick a step."),
  min_notice_min: minutes(0, 20160, "notice"),
  max_days_ahead: z.coerce.number().int().min(1, "At least 1 day.").max(365, "At most 365 days."),
  cancel_notice_min: minutes(0, 20160, "cancellation notice"),
});
export type BookingSettings = z.output<typeof bookingSettingsSchema>;
export const DEFAULT_BOOKING_SETTINGS: BookingSettings = { slot_interval_min: 30, min_notice_min: 120, max_days_ahead: 60, cancel_notice_min: 1440 };

export const appointmentSchema = z
  .object({
    contactId: z.uuid("Pick a customer."),
    serviceId: z.string().trim(),
    serviceName: optionalText(120),
    date: z.iso.date("Pick a date."),
    time: clock,
    duration: z.string().trim(),
    address: optionalText(300),
    notes: optionalText(5000),
    assignedTo: z.string().trim(),
  })
  .superRefine((v, ctx) => {
    if (!v.serviceId && !v.serviceName) ctx.addIssue({ code: "custom", path: ["serviceName"], message: "Pick a service or type what the job is." });
    if (v.serviceId && !z.uuid().safeParse(v.serviceId).success) ctx.addIssue({ code: "custom", path: ["serviceId"], message: "Pick a service." });
    if (v.duration && !/^\d{1,4}$/.test(v.duration)) ctx.addIssue({ code: "custom", path: ["duration"], message: "Enter the length in minutes." });
    if (v.duration && (Number(v.duration) < 5 || Number(v.duration) > 1440)) ctx.addIssue({ code: "custom", path: ["duration"], message: "Between 5 minutes and 24 hours." });
    if (v.assignedTo && !z.uuid().safeParse(v.assignedTo).success) ctx.addIssue({ code: "custom", path: ["assignedTo"], message: "Pick someone on your team." });
  });

// ---------------------------------------------------------------- website booking

/** Missing or null text fields count as empty, so the field-level message is the one shown. */
const text = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v == null ? "" : v), schema);

export const siteBookingSchema = z.object({
  siteId: z.uuid(),
  serviceId: z.uuid({ message: "Please pick a service." }),
  startsAt: z.iso.datetime({ offset: true, message: "Please pick a time." }),
  name: text(z.string().trim().min(1, "Please enter your name.").max(160, "That name is too long.")),
  phone: text(z
    .string()
    .trim()
    .min(1, "Please enter your mobile number.")
    .max(40)
    .refine((s) => normalizePhone(s) !== null, "Please enter a phone number with area code.")
    .transform((s) => normalizePhone(s)!)),
  email: text(z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .refine((s) => !s || z.email().safeParse(s).success, "Please check your email address.")
    .transform((s) => s || null)),
  address: text(z.string().trim().max(300, "Please shorten the address.").transform((s) => s || null)),
  notes: text(z.string().trim().max(2000, "Please keep notes under 2,000 characters.").transform((s) => s || null)),
  smsOptIn: z.boolean().default(false),
  /** Where the visitor came from (see lib/marketing/touch.ts). Bad parts are dropped, never refused. */
  touch: z.unknown().optional().transform(cleanTouch),
  /** Honeypot: hidden from people, filled in by simple bots. */
  website: text(z.string().max(500)),
  turnstileToken: text(z.string().max(4096)),
});
export type SiteBookingInput = z.input<typeof siteBookingSchema>;
export type SiteBookingData = z.output<typeof siteBookingSchema>;

export type BookingService = { id: string; name: string; description: string | null; duration_min: number; price_cents: number | null };
export type BookingOptions = { timezone: string; max_days_ahead: number; has_hours: boolean; services: BookingService[] };

export type BookingResult =
  | { ok: true; startsAt: string; serviceName: string; timezone: string; manageUrl: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string>; slotTaken?: boolean };

/** Groups ISO start times by their date in the business's time zone. */
export function groupSlotsByDay(slots: string[], timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const out = new Map<string, string[]>();
  for (const s of slots) {
    const day = fmt.format(new Date(s));
    const list = out.get(day);
    if (list) list.push(s);
    else out.set(day, [s]);
  }
  return out;
}

/** The text a customer receives in their confirmation link. */
export const MANAGE_PATH = "appointment";
