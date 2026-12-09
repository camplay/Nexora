/**
 * The contact timeline merges several sources (activities, texts, follow-ups) into one list,
 * newest first, with a cursor for "Show older". Pure helpers: safe on server and client.
 */

export const TIMELINE_FILTERS = ["all", "notes", "texts", "leads", "tasks"] as const;
export type TimelineFilter = (typeof TIMELINE_FILTERS)[number];

export const TIMELINE_FILTER_LABELS: Record<TimelineFilter, string> = {
  all: "Everything",
  notes: "Notes and calls",
  texts: "Texts",
  leads: "Leads and bookings",
  tasks: "Follow-ups",
};

/** Activity types shown under each filter. Texts also include the texts themselves. */
export const ACTIVITY_TYPES_BY_FILTER: Record<TimelineFilter, readonly string[] | null> = {
  all: null,
  notes: ["note", "call", "email", "ai"],
  texts: ["sms"],
  leads: ["created", "stage_change", "form", "appointment"],
  tasks: [],
};

export function parseTimelineFilter(value: unknown): TimelineFilter {
  return TIMELINE_FILTERS.includes(value as TimelineFilter) ? (value as TimelineFilter) : "all";
}

/** Cursor = "<timestamp>|<id>" of the last entry shown. Anything else is ignored. */
export type TimelineCursor = { at: string; id: string };

const TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseTimelineCursor(value: unknown): TimelineCursor | null {
  if (typeof value !== "string") return null;
  const [at, id, ...rest] = value.split("|");
  if (rest.length || !at || !id || !TS.test(at) || !UUID.test(id)) return null;
  return { at, id };
}

export function formatTimelineCursor(c: TimelineCursor) {
  return `${c.at}|${c.id}`;
}

/** Microsecond-precise comparison of Postgres timestamps (JS Dates only keep milliseconds). */
function epochMicros(ts: string) {
  const m = /\.(\d{1,6})/.exec(ts);
  const micros = m ? Number(m[1].padEnd(6, "0")) : 0;
  const ms = Date.parse(ts.replace(/\.\d{1,6}/, ""));
  return ms * 1000 + micros;
}

/** Newest first; ties broken by id, descending, the same way the database orders them. */
export function compareTimeline(a: TimelineCursor, b: TimelineCursor) {
  const d = epochMicros(b.at) - epochMicros(a.at);
  if (d !== 0) return d;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** Whether an entry sorts after (is older than) the cursor. */
export function isBefore(entry: TimelineCursor, cursor: TimelineCursor | null) {
  return !cursor || compareTimeline(entry, cursor) > 0;
}

/**
 * Merges sources fetched with the same cursor and limit. Each source says whether it may have
 * more rows than it returned. Returns the newest `limit` entries and a cursor for the next page,
 * or null when every source is exhausted.
 */
export function mergeTimeline<T extends TimelineCursor>(
  sources: { items: T[]; more: boolean }[],
  limit: number,
): { items: T[]; next: TimelineCursor | null } {
  const all = sources.flatMap((s) => s.items).sort(compareTimeline);
  const items = all.slice(0, limit);
  const more = all.length > limit || sources.some((s) => s.more);
  const last = items.at(-1);
  return { items, next: more && last ? { at: last.at, id: last.id } : null };
}

const TEXT_KIND_LABELS: Record<string, string> = {
  confirmation: "Booking confirmation texted",
  reminder: "Reminder texted",
  change: "Booking change texted",
  auto_reply: "Automatic reply texted",
  owner_alert: "Alert texted",
  automation: "Automation texted",
};

/** One line for a text message on the timeline. */
export function textTitle(t: { direction: "inbound" | "outbound"; kind: string; status: string }) {
  if (t.direction === "inbound") return "Text received";
  const base = TEXT_KIND_LABELS[t.kind] ?? "Text sent";
  if (t.status === "failed" || t.status === "undelivered") return `${base} (not delivered)`;
  if (t.status === "blocked") return `${base} (blocked)`;
  if (t.status === "simulated") return `${base} (test mode, not sent)`;
  return base;
}

/** Link for a timeline page, keeping the filter and dropping defaults. */
export function timelineHref(base: string, filter: TimelineFilter, before: TimelineCursor | null) {
  const s = new URLSearchParams();
  if (filter !== "all") s.set("show", filter);
  if (before) s.set("before", formatTimelineCursor(before));
  const qs = s.toString();
  return qs ? `${base}?${qs}#timeline` : `${base}#timeline`;
}
