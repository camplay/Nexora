import { z } from "zod";
import { normalizePhone } from "@/lib/crm";
import { TRIGGER_LABELS, TRIGGERS } from "@/lib/automations";

/**
 * AI actions as people see them, plus the details each action needs. Pure: safe for client
 * components and unit tests. The database (ai_action_types) holds the list of actions, their
 * risk, Nexora's ceiling and who may approve; these keys must match it.
 */

export const AI_MODES = ["off", "advisory", "approval", "autonomous"] as const;
export type AiMode = (typeof AI_MODES)[number];

export const MODE_LABELS: Record<AiMode, string> = {
  off: "Off",
  advisory: "Suggest only",
  approval: "Ask me first",
  autonomous: "Do it automatically",
};

export const MODE_HELP: Record<AiMode, string> = {
  off: "AI never does this.",
  advisory: "AI suggests it. A person does it.",
  approval: "AI prepares it. A person approves it first.",
  autonomous: "AI does it straight away, within the daily limit.",
};

export function modeRank(m: AiMode) {
  return AI_MODES.indexOf(m);
}

/** Modes a business may choose, up to Nexora's ceiling for the action. */
export function modesUpTo(max: AiMode) {
  return AI_MODES.filter((m) => modeRank(m) <= modeRank(max));
}

const uuid = z.uuid();
const text = (max: number) => z.string().trim().min(1).max(max);

/** What each action needs. AI output is checked against these before it is saved or run. */
export const ACTION_PARAMS = {
  "reply.draft": z.object({ conversationId: uuid.optional(), contactId: uuid.optional(), body: text(1600) }),
  "task.create": z.object({
    title: text(200),
    dueAt: z.iso.datetime({ offset: true }).nullish(),
    contactId: uuid.nullish(),
    leadId: uuid.nullish(),
  }),
  "lead.create": z.object({ contactId: uuid, title: text(160), service: z.string().trim().max(120).nullish() }),
  "contact.note": z.object({ contactId: uuid, body: text(5000) }),
  "contact.tag": z.object({ contactId: uuid, tags: z.array(z.string().trim().toLowerCase().min(1).max(40)).min(1).max(10) }),
  "contact.update": z
    .object({
      contactId: uuid,
      name: text(160).optional(),
      email: z.email().max(254).toLowerCase().nullish(),
      phone: z
        .string()
        .refine((s) => normalizePhone(s) !== null, "Not a phone number.")
        .transform((s) => normalizePhone(s)!)
        .nullish(),
      address: z.string().trim().max(300).nullish(),
    })
    .refine((v) => v.name !== undefined || v.email !== undefined || v.phone !== undefined || v.address !== undefined, "Nothing to change."),
  "lead.move": z.object({ leadId: uuid, stageId: uuid }),
  "sms.send": z.object({ conversationId: uuid, body: text(480) }),
  "appointment.book": z.object({
    contactId: uuid,
    serviceId: uuid,
    startsAt: z.iso.datetime({ offset: true }),
    // For the approval card only; the handler uses the service's current name.
    serviceName: z.string().trim().max(120).nullish(),
    notes: z.string().trim().max(1000).nullish(),
  }),
  // A draft is saved switched off; a person reviews and turns it on in Automations.
  "automation.draft": z.object({
    name: text(120),
    trigger: z.enum(TRIGGERS),
    steps: z.array(z.discriminatedUnion("type", [
      z.object({ type: z.literal("wait"), minutes: z.number().int().min(1).max(129600) }),
      z.object({ type: z.literal("text"), body: text(640) }),
      z.object({ type: z.literal("task"), title: text(200), due_days: z.number().int().min(0).max(365) }),
      z.object({ type: z.literal("tag"), tag: text(40) }),
    ])).min(1).max(10),
  }),
} as const;

export type RunnableAction = keyof typeof ACTION_PARAMS;
export type ActionParams<K extends RunnableAction> = z.output<(typeof ACTION_PARAMS)[K]>;

export function isRunnable(type: string): type is RunnableAction {
  return Object.hasOwn(ACTION_PARAMS, type);
}

/** The one field an approver can change before approving, if any. */
export const EDITABLE_FIELD: Partial<Record<RunnableAction, { key: string; label: string; multiline: boolean; max: number }>> = {
  "reply.draft": { key: "body", label: "Reply", multiline: true, max: 1600 },
  "task.create": { key: "title", label: "Task", multiline: false, max: 200 },
  "lead.create": { key: "title", label: "Lead title", multiline: false, max: 160 },
  "contact.note": { key: "body", label: "Note", multiline: true, max: 5000 },
  "sms.send": { key: "body", label: "Text", multiline: true, max: 480 },
  "automation.draft": { key: "name", label: "Automation name", multiline: false, max: 120 },
};

/** Plain-language lines describing an action's details, for approval cards. */
export function describeParams(type: string, params: Record<string, unknown>): { label: string; value: string }[] {
  const s = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : null);
  const out: { label: string; value: string }[] = [];
  switch (type) {
    case "reply.draft":
    case "sms.send":
      if (s("body")) out.push({ label: type === "sms.send" ? "Text" : "Reply", value: s("body")! });
      break;
    case "task.create":
      if (s("title")) out.push({ label: "Task", value: s("title")! });
      if (s("dueAt")) out.push({ label: "Due", value: new Date(s("dueAt")!).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) });
      break;
    case "lead.create":
      if (s("title")) out.push({ label: "Lead", value: s("title")! });
      if (s("service")) out.push({ label: "Service", value: s("service")! });
      break;
    case "contact.note":
      if (s("body")) out.push({ label: "Note", value: s("body")! });
      break;
    case "contact.tag":
      if (Array.isArray(params.tags)) out.push({ label: "Tags", value: (params.tags as unknown[]).map(String).join(", ") });
      break;
    case "appointment.book":
      if (s("startsAt")) out.push({ label: "When", value: new Date(s("startsAt")!).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) });
      if (s("serviceName")) out.push({ label: "Service", value: s("serviceName")! });
      if (s("notes")) out.push({ label: "Notes", value: s("notes")! });
      break;
    case "automation.draft": {
      if (s("name")) out.push({ label: "Name", value: s("name")! });
      if (s("trigger")) out.push({ label: "Starts when", value: TRIGGER_LABELS[s("trigger") as keyof typeof TRIGGER_LABELS] ?? s("trigger")! });
      const steps = Array.isArray(params.steps) ? (params.steps as Record<string, unknown>[]) : [];
      steps.forEach((st, i) => out.push({ label: `Step ${i + 1}`, value: describeStep(st) }));
      break;
    }
    case "contact.update":
      for (const [k, label] of [["name", "Name"], ["email", "Email"], ["phone", "Phone"], ["address", "Address"]] as const) {
        if (k in params) out.push({ label, value: s(k) ?? "(remove)" });
      }
      break;
  }
  return out;
}

function describeStep(st: Record<string, unknown>) {
  switch (st.type) {
    case "wait": {
      const m = Number(st.minutes) || 0;
      return m % 1440 === 0 ? `Wait ${m / 1440} day${m === 1440 ? "" : "s"}` : m % 60 === 0 ? `Wait ${m / 60} hour${m === 60 ? "" : "s"}` : `Wait ${m} minutes`;
    }
    case "text": return `Text the customer: ${String(st.body ?? "")}`;
    case "task": return `Add a task: ${String(st.title ?? "")}${Number(st.due_days) ? `, due in ${st.due_days} days` : ""}`;
    case "tag": return `Tag the customer: ${String(st.tag ?? "")}`;
    default: return String(st.type ?? "Step");
  }
}

// ---------------------------------------------------------------- outgoing message checks

export type OutboundAllowlist = {
  /** The business's own website hosts (and the booking site). Subdomains count. */
  hosts: string[];
  /** The business's number and the recipient's, in +1... form. */
  phones: string[];
  emails: string[];
};

const URL_RE = /\bhttps?:\/\/[^\s<>"')]+|\bwww\.[^\s<>"')]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|us|biz|info|app|dev|ly|me|site|online|xyz|link)\b[^\s<>"')]*/gi;
const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

function hostOf(raw: string) {
  const link = raw.replace(/[.,;:!?]+$/, "");
  try {
    return new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`).hostname.toLowerCase();
  } catch {
    return link.toLowerCase();
  }
}

function hostAllowed(host: string, allowed: string[]) {
  return allowed.some((a) => {
    const h = a.toLowerCase().replace(/^www\./, "");
    const x = host.replace(/^www\./, "");
    return x === h || x.endsWith(`.${h}`);
  });
}

/**
 * Checks a message AI wants to send a customer. Any problem means a person must look at it
 * before it goes out (an autonomous send becomes an approval request).
 */
export function checkOutboundText(body: string, allow: OutboundAllowlist, opts: { maxLength?: number } = {}): string[] {
  const problems: string[] = [];
  const max = opts.maxLength ?? 480;
  if (body.trim().length === 0) problems.push("The message is empty.");
  if (body.length > max) problems.push(`The message is longer than ${max} characters.`);

  const emails = body.match(EMAIL_RE) ?? [];
  const allowedEmails = allow.emails.map((e) => e.toLowerCase());
  for (const e of emails) if (!allowedEmails.includes(e.toLowerCase())) problems.push(`It includes an email address that isn't yours: ${e}`);

  const withoutEmails = body.replace(EMAIL_RE, " ");
  for (const link of withoutEmails.match(URL_RE) ?? []) {
    if (!hostAllowed(hostOf(link), allow.hosts)) problems.push(`It includes a link to another website: ${link}`);
  }
  for (const p of withoutEmails.match(PHONE_RE) ?? []) {
    const n = normalizePhone(p);
    if (!n || !allow.phones.includes(n)) problems.push(`It includes a phone number that isn't yours or the customer's: ${p.trim()}`);
  }
  return [...new Set(problems)];
}

/** Whether someone with this role may approve or dismiss an action of this type. */
export function canApprove(role: "owner" | "admin" | "staff" | "viewer", type: { available: boolean; approver_role: "owner" | "admin" | "staff" | "viewer" | null } | undefined) {
  const rank = { owner: 4, admin: 3, staff: 2, viewer: 1 } as const;
  return !!type?.available && rank[role] >= rank[type.approver_role ?? "staff"];
}

const BOOK_MIN_LEAD_MS = 15 * 60_000;
const BOOK_MAX_AHEAD_MS = 120 * 86_400_000;

/** Whether an AI-picked start time is bookable at all: in the future and not too far out. */
export function bookingTimeProblem(startsAt: string, now = Date.now()) {
  const t = Date.parse(startsAt);
  if (!Number.isFinite(t)) return "That time isn't valid.";
  if (t < now + BOOK_MIN_LEAD_MS) return "That time has already passed.";
  if (t > now + BOOK_MAX_AHEAD_MS) return "That time is more than 120 days away.";
  return null;
}
