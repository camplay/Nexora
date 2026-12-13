import { formatTimeInZone } from "@/lib/booking";
import { formatDay, NOTE_TYPE_LABELS, type NoteType } from "@/lib/crm";

/**
 * One line of wording for a timeline entry (public.activities). Shared by the contact page and
 * the Overview so the same event reads the same everywhere. Pure: safe on server and client.
 */

export type ActivityLike = {
  type: string;
  body: string | null;
  meta: Record<string, unknown>;
};

const APPOINTMENT_EVENTS: Record<string, string> = {
  booked: "Booked",
  rescheduled: "Rescheduled",
  cancelled: "Cancelled",
  completed: "Completed",
  no_show: "No-show",
  restored: "Back on the calendar",
};

const AI_ACTIVITY: Record<string, string> = {
  "task.create": "Task added by AI",
  "lead.create": "Lead opened by AI",
  "contact.note": "Note added by AI",
  "contact.tag": "Tagged by AI",
  "contact.update": "Details updated by AI",
  "lead.move": "Lead moved by AI",
  "sms.send": "Text sent by AI",
  "reply.draft": "Reply drafted by AI",
  "appointment.book": "Appointment booked by AI",
  "automation.draft": "Automation drafted by AI",
};

export function activityTitle(a: ActivityLike, tz: string, now: Date) {
  const m = a.meta as Record<string, string | undefined>;
  switch (a.type) {
    case "appointment": {
      const when = m.starts_at ? ` for ${formatDay(m.starts_at, tz, now)}, ${formatTimeInZone(m.starts_at, tz)}` : "";
      const how = m.event === "booked" && m.source === "website" ? " online" : "";
      return `${APPOINTMENT_EVENTS[m.event ?? ""] ?? "Appointment"}${how}: ${a.body ?? "appointment"}${m.event === "cancelled" ? "" : when}${m.reason ? ` (${m.reason})` : ""}`;
    }
    case "created":
      return `New lead: ${a.body ?? ""}${m.stage ? ` (${m.stage})` : ""}`;
    case "stage_change":
      return `${a.body ?? "Lead"} moved from ${m.from ?? "?"} to ${m.to ?? "?"}`;
    case "form":
      return `Website form${m.page ? ` on ${m.page}` : ""}`;
    case "ai":
      return `${AI_ACTIVITY[m.action_type ?? ""] ?? "Done by AI"}${String(m.autonomous) === "true" ? " automatically" : m.approved_by_name ? `, approved by ${m.approved_by_name}` : ""}`;
    default:
      return NOTE_TYPE_LABELS[a.type as NoteType] ?? a.type;
  }
}

/** Whether the entry's body is worth showing under the title (form messages, notes, calls). */
export function activityShowsBody(type: string) {
  return !["appointment", "created", "stage_change"].includes(type);
}
