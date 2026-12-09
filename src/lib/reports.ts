import { isoToDateInZone } from "./crm";

/**
 * Shapes returned by public.report_traffic() and public.report_trends(), plus the
 * date-range helper the Analytics page uses. Days are whole days in the business's time zone.
 */

export type TrafficReport = {
  views: number;
  by_day: { day: string; views: number }[];
  top_pages: { path: string; views: number }[];
  top_sources: { source: string; medium: string; views: number }[];
  top_campaigns: { campaign: string; views: number }[];
};

export type TrendsReport = {
  by_day: { day: string; leads: number; booked: number; won_cents: number; forms: number }[];
  forms_by_page: { page: string; count: number }[];
  pipeline: { stage: string; kind: "open" | "won" | "lost"; count: number }[];
  automations: { name: string; runs: number; done: number; stopped: number }[];
};

const DAY = 86_400_000;

/** Add whole days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * DAY).toISOString().slice(0, 10);
}

/** The last `days` whole days ending today in the business's time zone (today included). */
export function dayRange(days: number, timeZone: string, now = new Date()) {
  const to = isoToDateInZone(now, timeZone);
  return { from: addDays(to, -(days - 1)), to };
}

/** "Dec 8" for a YYYY-MM-DD date (no time zone shift: the date is already local). */
export function shortDay(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Where a visit came from, in plain words. */
export function sourceLabel(source: string, medium: string) {
  if (source === "direct" || source === "") return "Direct or unknown";
  return medium && medium !== "referral" ? `${source} (${medium})` : source;
}
