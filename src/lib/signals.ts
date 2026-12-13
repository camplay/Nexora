/**
 * "Needs a look": rules that spot work slipping, with no AI and no cost. Each rule turns
 * plain rows into signals; a signal has a stable key (kind + record), so a person can put it
 * off for the day and it won't come back until tomorrow. The list is ranked and capped.
 * Pure: unit-tested, and shared by the Command Center home and the morning briefing.
 */

export const SIGNAL_KINDS = ["uncontacted_lead", "waiting_text", "missed_appointment", "automation_failing", "leads_down"] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];

export type Signal = {
  key: string;
  kind: SignalKind;
  title: string;
  detail: string;
  /** Path after /app/<slug>. */
  path: string;
  action: string;
  /** Higher first. */
  weight: number;
};

/** How many show at once, per person. */
export const SIGNAL_CAP = 5;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Rule thresholds, in one place. */
export const SIGNAL_RULES = {
  /** A new lead nobody has called, texted, noted or booked after this long. */
  uncontactedAfterMs: 2 * HOUR,
  uncontactedWithinMs: 14 * DAY,
  /** A customer's text still unread after this long. */
  textWaitingMs: 2 * HOUR,
  /** An appointment still "scheduled" this long after it ended, or marked no-show, with no follow-up since. */
  missedAfterMs: 2 * HOUR,
  missedWithinMs: 7 * DAY,
  /** Failed automation runs in the last week before it shows. */
  automationFailures: 2,
  /** Leads this week vs last: at least this many last week, and down by at least this share. */
  leadsDownMinBefore: 5,
  leadsDownShare: 0.5,
} as const;

function ago(ms: number) {
  const h = Math.round(ms / HOUR);
  if (h < 48) return `${Math.max(1, h)} hour${h === 1 ? "" : "s"}`;
  const d = Math.round(ms / DAY);
  return `${d} days`;
}

export type LeadRow = { id: string; title: string; contact_id: string; contact_name: string | null; created_at: string };
export type TouchRow = { contact_id: string; at: string };

/** New leads with no call, note, text or booking since they came in. */
export function uncontactedLeads(leads: LeadRow[], touches: TouchRow[], now: number): Signal[] {
  const lastTouch = new Map<string, number>();
  for (const t of touches) lastTouch.set(t.contact_id, Math.max(lastTouch.get(t.contact_id) ?? 0, Date.parse(t.at)));
  return leads.flatMap((l) => {
    const created = Date.parse(l.created_at);
    const age = now - created;
    if (age < SIGNAL_RULES.uncontactedAfterMs || age > SIGNAL_RULES.uncontactedWithinMs) return [];
    if ((lastTouch.get(l.contact_id) ?? 0) >= created) return [];
    const who = l.contact_name ?? "A customer";
    return [{
      key: `uncontacted_lead:${l.id}`,
      kind: "uncontacted_lead" as const,
      title: `${who} hasn't heard from you`,
      detail: `New lead "${l.title}" came in ${ago(age)} ago and nobody has called, texted or booked them yet.`,
      path: `/contacts/${l.contact_id}`,
      action: "Open customer",
      // Fresh leads matter most: the first hours decide most jobs.
      weight: 90 - Math.min(40, Math.floor(age / DAY) * 5),
    }];
  });
}

export type ConversationRow = { id: string; contact_name: string | null; phone: string; last_message_at: string; unread_count: number };

export function waitingTexts(rows: ConversationRow[], now: number): Signal[] {
  return rows.flatMap((c) => {
    const age = now - Date.parse(c.last_message_at);
    if (c.unread_count < 1 || age < SIGNAL_RULES.textWaitingMs) return [];
    return [{
      key: `waiting_text:${c.id}`,
      kind: "waiting_text" as const,
      title: `${c.contact_name ?? c.phone} is waiting for a reply`,
      detail: `${c.unread_count === 1 ? "Their text has" : `${c.unread_count} texts have`} been unread for ${ago(age)}.`,
      path: `/conversations?c=${c.id}`,
      action: "Reply",
      weight: 80 - Math.min(30, Math.floor(age / DAY) * 5),
    }];
  });
}

export type AppointmentRow = { id: string; service_name: string; contact_id: string; contact_name: string | null; ends_at: string; status: string };

/** Appointments that look missed (no-show, or never marked done) with no follow-up task since. */
export function missedAppointments(rows: AppointmentRow[], followUps: TouchRow[], now: number): Signal[] {
  return rows.flatMap((a) => {
    const ended = Date.parse(a.ends_at);
    const since = now - ended;
    if (since > SIGNAL_RULES.missedWithinMs) return [];
    const noShow = a.status === "no_show";
    const unmarked = a.status === "scheduled" && since >= SIGNAL_RULES.missedAfterMs;
    if (!noShow && !unmarked) return [];
    if (followUps.some((f) => f.contact_id === a.contact_id && Date.parse(f.at) >= ended)) return [];
    const who = a.contact_name ?? "A customer";
    return [{
      key: `missed_appointment:${a.id}`,
      kind: "missed_appointment" as const,
      title: noShow ? `${who} missed their ${a.service_name}` : `Was ${who}'s ${a.service_name} done?`,
      detail: noShow ? "No follow-up has been set since. Reach out to rebook." : "It ended but is still marked scheduled. Mark it done or follow up.",
      path: `/appointments/${a.id}`,
      action: noShow ? "Follow up" : "Update it",
      weight: noShow ? 70 : 50,
    }];
  });
}

export type FailureRow = { automation_id: string; name: string; failures: number; last_error: string | null };

export function failingAutomations(rows: FailureRow[]): Signal[] {
  return rows.filter((r) => r.failures >= SIGNAL_RULES.automationFailures).map((r) => ({
    key: `automation_failing:${r.automation_id}`,
    kind: "automation_failing" as const,
    title: `"${r.name}" keeps failing`,
    detail: `${r.failures} runs failed this week${r.last_error ? `. Last error: ${r.last_error}` : "."}`,
    path: `/automations/${r.automation_id}`,
    action: "Check it",
    weight: 60,
  }));
}

/** New leads in the last 7 days against the 7 before. `dayKey` makes it once a day. */
export function leadsDown(thisWeek: number, lastWeek: number, dayKey: string): Signal[] {
  if (lastWeek < SIGNAL_RULES.leadsDownMinBefore || thisWeek > lastWeek * (1 - SIGNAL_RULES.leadsDownShare)) return [];
  const pct = Math.round((1 - thisWeek / lastWeek) * 100);
  return [{
    key: `leads_down:${dayKey}`,
    kind: "leads_down",
    title: `New leads are down ${pct}%`,
    detail: `${thisWeek} in the last 7 days, against ${lastWeek} the week before. Check your website and ads are still working.`,
    path: "/analytics",
    action: "See numbers",
    weight: 40,
  }];
}

/** Highest weight first, skipping what this person put off today, at most `cap`. */
export function pickSignals(all: Signal[], dismissed: Set<string>, cap = SIGNAL_CAP) {
  const seen = new Set<string>();
  const ranked = all
    .filter((s) => !dismissed.has(s.key) && !seen.has(s.key) && seen.add(s.key))
    .sort((a, b) => b.weight - a.weight || a.key.localeCompare(b.key));
  return { shown: ranked.slice(0, cap), more: Math.max(0, ranked.length - cap) };
}

/** A signal key as sent back by the browser: kind plus a uuid or a date. */
export function isSignalKey(value: unknown): value is string {
  return typeof value === "string" && /^[a-z_]{3,40}:([0-9a-f-]{36}|\d{4}-\d{2}-\d{2})$/i.test(value)
    && (SIGNAL_KINDS as readonly string[]).includes(value.split(":")[0]);
}
