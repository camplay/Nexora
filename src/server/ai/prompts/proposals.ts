import { z } from "zod";
import { ACTION_PARAMS, isRunnable, type RunnableAction } from "@/lib/ai-actions";
import { TRIGGERS } from "@/lib/automations";
import type { ProposeInput } from "@/server/ai/actions/execute";
import type { KnownRecords } from "@/server/ai/context/records";

/**
 * How AI answers say "I suggest doing X". A flat shape (every field present, unused ones
 * null) works well with structured outputs; toProposal() turns it into an action and drops
 * anything that points at a record the prompt didn't contain.
 */
export const proposalSchema = z.object({
  type: z.enum(["task.create", "lead.create", "contact.note", "contact.tag", "contact.update", "lead.move", "sms.send", "reply.draft", "appointment.book", "automation.draft"]),
  summary: z.string().max(200).describe("One line a person reads to decide, e.g. 'Call Pat back about the spring cleanup quote'."),
  contactId: z.string().nullable(),
  leadId: z.string().nullable(),
  stageId: z.string().nullable(),
  conversationId: z.string().nullable(),
  title: z.string().max(200).nullable().describe("Task or lead title."),
  body: z.string().max(1600).nullable().describe("Note, text or reply wording."),
  tags: z.array(z.string().max(40)).max(5),
  dueInDays: z.number().int().min(0).max(60).nullable(),
  serviceId: z.string().nullable().describe("appointment.book: the service's id from a [service:id] reference."),
  startsAt: z.string().nullable().describe("appointment.book: start time in the business's time zone, as YYYY-MM-DDTHH:MM (24-hour)."),
  automation: z.object({
    trigger: z.enum(TRIGGERS),
    steps: z.array(z.object({
      type: z.enum(["wait", "text", "task", "tag"]),
      minutes: z.number().int().nullable().describe("wait: how long, in minutes."),
      text: z.string().max(640).nullable().describe("text: the message; task: the task title; tag: the tag."),
      dueDays: z.number().int().nullable().describe("task: due in N days."),
    })).max(10),
  }).nullable().describe("automation.draft only: when it starts and its steps. The name goes in title."),
});
export type Proposal = z.output<typeof proposalSchema>;

export function proposalGuide(types: readonly RunnableAction[]) {
  const lines: Record<string, string> = {
    "task.create": "task.create: a follow-up task. Needs title; contactId/leadId if about a customer; dueInDays.",
    "lead.create": "lead.create: open a new lead for an existing customer. Needs contactId and title.",
    "contact.note": "contact.note: add a note to a customer's timeline. Needs contactId and body.",
    "contact.tag": "contact.tag: tag a customer. Needs contactId and tags (lowercase words).",
    "contact.update": "contact.update: correct a customer's details. Needs contactId; put the new value in body as 'field: value' only for name, email, phone or address.",
    "lead.move": "lead.move: move a lead to another stage. Needs leadId and stageId.",
    "sms.send": "sms.send: text the customer back in an existing conversation. Needs conversationId and body (under 480 characters, no links except the business's website, no other phone numbers or emails).",
    "reply.draft": "reply.draft: a reply draft for a person to send. Needs body; contactId or conversationId if known.",
    "appointment.book": "appointment.book: book a customer in. Needs contactId, serviceId and startsAt (a time inside the business's hours that isn't already taken; only when the person asked to book). A person approves it first.",
    "automation.draft": "automation.draft: draft an automation (saved switched off for a person to review). Needs title (its name) and automation (trigger and up to 10 steps: wait, text, task, tag). Texts may use {first_name}, {business}, {service}, {date}, {time}.",
  };
  return types.map((t) => `- ${lines[t]}`).join("\n");
}

const DAY = 86_400_000;

/** Turns one proposal into an action, or null if it is incomplete or points somewhere unknown. */
export function toProposal(
  p: Proposal,
  opts: {
    known: KnownRecords; allowed: readonly RunnableAction[]; stageIds?: Set<string>; usageId: string; key: string; now?: number;
    /** Bookable services by id, and the business's time zone, for appointment.book. */
    services?: Map<string, string>; timeZone?: string;
  },
): ProposeInput | null {
  if (!isRunnable(p.type) || !opts.allowed.includes(p.type)) return null;
  const isKind = (id: string | null, kind: string) => !!id && opts.known.get(id)?.kind === kind;
  const contactId = isKind(p.contactId, "contact") ? p.contactId : null;
  const leadId = isKind(p.leadId, "lead") ? p.leadId : null;
  const conversationId = isKind(p.conversationId, "conversation") ? p.conversationId : null;
  let params: Record<string, unknown>;
  switch (p.type) {
    case "task.create":
      params = { title: p.title, contactId, leadId, dueAt: p.dueInDays == null ? null : new Date((opts.now ?? Date.now()) + p.dueInDays * DAY).toISOString() };
      break;
    case "lead.create":
      if (!contactId) return null;
      params = { contactId, title: p.title };
      break;
    case "contact.note":
      if (!contactId) return null;
      params = { contactId, body: p.body };
      break;
    case "contact.tag":
      if (!contactId) return null;
      params = { contactId, tags: p.tags };
      break;
    case "contact.update": {
      if (!contactId || !p.body) return null;
      const m = /^\s*(name|email|phone|address)\s*:\s*(.+)$/i.exec(p.body);
      if (!m) return null;
      params = { contactId, [m[1].toLowerCase()]: m[2].trim() };
      break;
    }
    case "lead.move":
      if (!leadId || !p.stageId || !opts.stageIds?.has(p.stageId)) return null;
      params = { leadId, stageId: p.stageId };
      break;
    case "sms.send":
      if (!conversationId) return null;
      params = { conversationId, body: p.body };
      break;
    case "reply.draft":
      params = { body: p.body, ...(contactId ? { contactId } : {}), ...(conversationId ? { conversationId } : {}) };
      break;
    case "appointment.book": {
      if (!contactId || !p.serviceId || !opts.services?.has(p.serviceId) || !p.startsAt || !opts.timeZone) return null;
      const startsAt = zonedToIso(p.startsAt, opts.timeZone);
      if (!startsAt || Date.parse(startsAt) < (opts.now ?? Date.now())) return null;
      params = { contactId, serviceId: p.serviceId, serviceName: opts.services.get(p.serviceId), startsAt, notes: p.body || null };
      break;
    }
    case "automation.draft": {
      if (!p.automation || !p.title) return null;
      const steps = p.automation.steps.map((st) => {
        if (st.type === "wait") return { type: "wait", minutes: st.minutes };
        if (st.type === "text") return { type: "text", body: st.text };
        if (st.type === "task") return { type: "task", title: st.text, due_days: st.dueDays ?? 0 };
        return { type: "tag", tag: st.text?.toLowerCase() };
      });
      params = { name: p.title, trigger: p.automation.trigger, steps };
      break;
    }
    default:
      return null;
  }
  if (!ACTION_PARAMS[p.type].safeParse(params).success || !p.summary.trim()) return null;
  return { type: p.type, params, summary: p.summary.trim(), contactId, leadId, usageId: opts.usageId, idempotencyKey: opts.key };
}

/**
 * "2026-12-18T09:30" in a business's time zone to an ISO instant, or null. AI gives local
 * wall-clock times; the offset is worked out here so daylight saving is handled.
 */
export function zonedToIso(local: string, timeZone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const offsetAt = (t: number) => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(t)).reduce<Record<string, number>>((a, p) => (p.type === "literal" ? a : { ...a, [p.type]: Number(p.value) }), {});
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - t;
  };
  let t = guess - offsetAt(guess);
  t = guess - offsetAt(t);
  const back = new Date(t + offsetAt(t));
  if (back.getUTCHours() !== h || back.getUTCMinutes() !== mi) return null; // a time skipped by daylight saving
  return new Date(t).toISOString();
}
