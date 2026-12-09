import { zonedToIso } from "./booking";
import { dateInZoneToIso, isoToDateInZone } from "./crm";

/**
 * Business numbers from public.business_metrics(): counts only, no customer details.
 * Pure helpers shared by the Insights page and the AI prompts.
 */

export type BusinessMetrics = {
  from: string;
  to: string;
  new_contacts: number;
  leads: {
    new: number;
    by_source: Record<string, number>;
    top_services: { service: string; count: number }[];
    won: number;
    won_value_cents: number;
    lost: number;
    open_now: number;
    open_untouched_7d: number;
  };
  response: { reached: number; not_reached: number; within_1h: number; median_minutes: number | null };
  appointments: { booked: number; booked_online: number; held: number; scheduled: number; cancelled: number; no_show: number };
  texts: { received: number; sent: number; sent_automatically: number };
  tasks: { created: number; done: number; overdue_now: number };
};

export const INSIGHT_PERIODS = [7, 30, 90] as const;
export type InsightPeriod = (typeof INSIGHT_PERIODS)[number];

export function parseInsightPeriod(value: string | undefined): InsightPeriod {
  const n = Number(value);
  return (INSIGHT_PERIODS as readonly number[]).includes(n) ? (n as InsightPeriod) : 30;
}

export type MetricRow = {
  key: string;
  label: string;
  value: number | null;
  previous: number | null;
  /** "up" when a higher number is good, "down" when lower is good. */
  better: "up" | "down";
  format: "count" | "percent" | "minutes" | "money";
};

const pct = (n: number, d: number) => (d > 0 ? Math.round((100 * n) / d) : null);

/** The headline numbers, with the previous period alongside when given. */
export function metricRows(cur: BusinessMetrics, prev?: BusinessMetrics | null): MetricRow[] {
  const row = (key: string, label: string, get: (m: BusinessMetrics) => number | null, better: MetricRow["better"], format: MetricRow["format"] = "count"): MetricRow =>
    ({ key, label, value: get(cur), previous: prev ? get(prev) : null, better, format });
  return [
    row("new_leads", "New leads", (m) => m.leads.new, "up"),
    row("won", "Leads won", (m) => m.leads.won, "up"),
    row("won_value", "Value won", (m) => m.leads.won_value_cents, "up", "money"),
    row("win_rate", "Win rate (closed leads)", (m) => pct(m.leads.won, m.leads.won + m.leads.lost), "up", "percent"),
    row("reached_1h", "Leads contacted within an hour", (m) => pct(m.response.within_1h, m.leads.new), "up", "percent"),
    row("median_response", "Typical time to first contact", (m) => m.response.median_minutes, "down", "minutes"),
    row("not_reached", "New leads not contacted yet", (m) => m.response.not_reached, "down"),
    row("booked", "Appointments booked", (m) => m.appointments.booked, "up"),
    row("booked_online", "Booked online", (m) => m.appointments.booked_online, "up"),
    row("no_show_rate", "No-show rate", (m) => pct(m.appointments.no_show, m.appointments.held + m.appointments.no_show), "down", "percent"),
    row("cancelled", "Appointments cancelled", (m) => m.appointments.cancelled, "down"),
    row("texts_received", "Texts received", (m) => m.texts.received, "up"),
    row("tasks_done", "Tasks done", (m) => m.tasks.done, "up"),
  ];
}

export function formatMetric(value: number | null, format: MetricRow["format"]) {
  if (value == null) return "None";
  switch (format) {
    case "percent": return `${value}%`;
    case "money": return `$${Math.round(value / 100).toLocaleString("en-US")}`;
    case "minutes":
      if (value < 60) return `${value} min`;
      if (value < 60 * 48) return `${Math.round(value / 6) / 10} hours`;
      return `${Math.round(value / 1440)} days`;
    default: return value.toLocaleString("en-US");
  }
}

/** Change against the previous period, or null when there is nothing to compare. */
export function change(row: MetricRow): { text: string; good: boolean | null } | null {
  if (row.value == null || row.previous == null) return null;
  const diff = row.value - row.previous;
  if (diff === 0) return { text: "no change", good: null };
  const unit = row.format === "percent" ? " pts" : "";
  const text = `${diff > 0 ? "+" : "-"}${formatMetric(Math.abs(diff), row.format === "percent" ? "count" : row.format)}${unit}`;
  return { text, good: row.better === "up" ? diff > 0 : diff < 0 };
}

/** Plain-text summary of the numbers for a prompt. */
export function metricsText(cur: BusinessMetrics, prev: BusinessMetrics | null, periodLabel: string) {
  const lines = metricRows(cur, prev).map((r) => {
    const c = change(r);
    return `- ${r.label}: ${formatMetric(r.value, r.format)}${r.previous != null ? ` (previous period ${formatMetric(r.previous, r.format)}${c ? `, ${c.text}` : ""})` : ""}`;
  });
  const sources = Object.entries(cur.leads.by_source).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${n}`).join(", ") || "none";
  const services = cur.leads.top_services.map((s) => `${s.service} ${s.count}`).join(", ") || "none named";
  return [
    `Period: ${periodLabel}.`,
    ...lines,
    `- New leads by source: ${sources}`,
    `- Services asked about most: ${services}`,
    `- Open leads right now: ${cur.leads.open_now} (${cur.leads.open_untouched_7d} untouched for 7+ days)`,
    `- Tasks overdue right now: ${cur.tasks.overdue_now}`,
    `- New contacts: ${cur.new_contacts}; texts sent ${cur.texts.sent} (${cur.texts.sent_automatically} automatic)`,
  ].join("\n");
}

const DAY = 86_400_000;

/** The last full Monday-to-Monday week (UTC) before `now`, for weekly insights. */
export function lastWeek(now = new Date()) {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const sinceMonday = (new Date(midnight).getUTCDay() + 6) % 7;
  const to = new Date(midnight - sinceMonday * DAY);
  return { from: new Date(to.getTime() - 7 * DAY), to };
}

/** Today, midnight to midnight, in the business's time zone (for "plan my day"). */
export function todayRange(timeZone: string, now = new Date()) {
  const today = isoToDateInZone(now, timeZone);
  // Noon today plus a day is always tomorrow, even across a daylight-saving change.
  const tomorrow = isoToDateInZone(new Date(new Date(dateInZoneToIso(today, timeZone)!).getTime() + DAY), timeZone);
  return { start: zonedToIso(today, "00:00", timeZone)!, end: zonedToIso(tomorrow, "00:00", timeZone)! };
}
