import { z } from "zod";

/**
 * Automations (Phase 7): "when <trigger>, do these steps". Shared by the builder (browser),
 * the server actions and the runner. The database checks the same shape again
 * (app.automation_steps_ok in supabase/migrations/20261209110000_automations.sql).
 */

export const TRIGGERS = ["lead_created", "lead_stage_changed", "appointment_booked", "appointment_completed", "appointment_cancelled"] as const;
export type Trigger = (typeof TRIGGERS)[number];

export const TRIGGER_LABELS: Record<Trigger, string> = {
  lead_created: "A new lead comes in",
  lead_stage_changed: "A lead moves to a stage",
  appointment_booked: "An appointment is booked",
  appointment_completed: "A job is marked completed",
  appointment_cancelled: "An appointment is cancelled",
};

/** Which filter each trigger offers. */
export const TRIGGER_FILTER: Record<Trigger, "source" | "stage" | "service"> = {
  lead_created: "source",
  lead_stage_changed: "stage",
  appointment_booked: "service",
  appointment_completed: "service",
  appointment_cancelled: "service",
};

export const LEAD_SOURCES = ["manual", "website", "phone", "referral", "import", "other"] as const;

export const STEP_TYPES = ["wait", "text", "task", "tag", "stage", "ai"] as const;
export type StepType = (typeof STEP_TYPES)[number];
export const STEP_LABELS: Record<StepType, string> = {
  wait: "Wait",
  text: "Send a text",
  task: "Add a follow-up task",
  tag: "Tag the contact",
  stage: "Move the lead to a stage",
  ai: "Ask AI",
};

/** What an AI step does. It only suggests; AI settings decide what needs approval. */
export const AI_TASKS = ["follow_up", "reply", "qualify", "summarize"] as const;
export type AiTask = (typeof AI_TASKS)[number];
export const AI_TASK_LABELS: Record<AiTask, { label: string; help: string }> = {
  follow_up: { label: "Plan the follow-up", help: "Suggests a follow-up task and a message to send, based on the customer's record." },
  reply: { label: "Write a reply to the customer", help: "Writes a text or reply draft for the customer." },
  qualify: { label: "Rate the lead", help: "Rates how good the lead is, tags it, and can suggest a stage." },
  summarize: { label: "Summarize the customer", help: "Adds a short summary note to the customer's timeline." },
};

const uuid = z.string().regex(/^[0-9a-f-]{36}$/, "Choose a stage.");

export const stepSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("wait"), minutes: z.coerce.number().int().min(1, "Wait at least a minute.").max(129600, "Wait at most 90 days.") }),
  z.object({ type: z.literal("text"), body: z.string().trim().min(1, "Write the text.").max(640, "Keep texts under 640 characters.") }),
  z.object({ type: z.literal("task"), title: z.string().trim().min(1, "Name the task.").max(200), due_days: z.coerce.number().int().min(0).max(365).default(0) }),
  z.object({ type: z.literal("tag"), tag: z.string().trim().min(1, "Enter a tag.").max(40) }),
  z.object({ type: z.literal("stage"), stage_id: uuid }),
  z.object({
    type: z.literal("ai"),
    task: z.enum(AI_TASKS),
    instructions: z.string().trim().max(300, "Keep instructions under 300 characters.").default(""),
  }),
]);
export type Step = z.infer<typeof stepSchema>;

export const automationSchema = z.object({
  name: z.string().trim().min(1, "Give it a name.").max(120),
  trigger: z.enum(TRIGGERS),
  filter: z.object({ stage_id: uuid.optional(), service_id: uuid.optional(), source: z.enum(LEAD_SOURCES).optional() }).default({}),
  steps: z.array(stepSchema).min(1, "Add at least one step.").max(20, "Use at most 20 steps."),
});
export type AutomationInput = z.infer<typeof automationSchema>;

/** Keeps only the filter key the trigger supports. */
export function cleanFilter(trigger: Trigger, filter: AutomationInput["filter"]): AutomationInput["filter"] {
  const key = TRIGGER_FILTER[trigger];
  if (key === "source") return filter.source ? { source: filter.source } : {};
  if (key === "stage") return filter.stage_id ? { stage_id: filter.stage_id } : {};
  return filter.service_id ? { service_id: filter.service_id } : {};
}

/** Wait lengths the builder offers, in minutes. */
export const WAIT_CHOICES: { minutes: number; label: string }[] = [
  { minutes: 15, label: "15 minutes" },
  { minutes: 60, label: "1 hour" },
  { minutes: 180, label: "3 hours" },
  { minutes: 1440, label: "1 day" },
  { minutes: 2880, label: "2 days" },
  { minutes: 4320, label: "3 days" },
  { minutes: 10080, label: "1 week" },
  { minutes: 20160, label: "2 weeks" },
  { minutes: 43200, label: "30 days" },
];

export function waitLabel(minutes: number) {
  const hit = WAIT_CHOICES.find((w) => w.minutes === minutes);
  if (hit) return hit.label;
  if (minutes % 1440 === 0) return `${minutes / 1440} days`;
  if (minutes % 60 === 0) return `${minutes / 60} hours`;
  return `${minutes} minutes`;
}

export const TEMPLATE_FIELDS = ["first_name", "name", "business", "review_link", "service", "date", "time"] as const;

export type TemplateContext = {
  name: string;
  business: string;
  reviewUrl: string | null;
  serviceName: string | null;
  startsAt: string | null;
  timeZone: string;
};

/**
 * Fills {first_name}, {business}, {review_link}… in a text. Returns null with the missing
 * field when a placeholder can't be filled, so the runner skips the text instead of sending
 * "Leave us a review: " with nothing after it.
 */
export function renderTemplate(body: string, c: TemplateContext): { ok: true; text: string } | { ok: false; missing: string } {
  const start = c.startsAt ? new Date(c.startsAt) : null;
  const values: Record<string, string | null> = {
    first_name: c.name.trim().split(/\s+/)[0] || c.name,
    name: c.name,
    business: c.business,
    review_link: c.reviewUrl,
    service: c.serviceName,
    date: start ? new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: c.timeZone }).format(start) : null,
    time: start ? new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: c.timeZone }).format(start) : null,
  };
  let missing: string | null = null;
  const text = body.replace(/\{(\w+)\}/g, (whole, key: string) => {
    if (!(key in values)) return whole;
    const v = values[key];
    if (!v) {
      missing ??= key;
      return "";
    }
    return v;
  });
  return missing ? { ok: false, missing } : { ok: true, text: text.trim() };
}

/** Ready-made automations the builder offers in one click. */
export const RECIPES: { key: string; name: string; description: string; input: Omit<AutomationInput, "filter"> & { filter?: AutomationInput["filter"] } }[] = [
  {
    key: "review",
    name: "Ask for a review",
    description: "The day after a job is marked completed, text the customer your review link.",
    input: {
      name: "Ask for a review",
      trigger: "appointment_completed",
      steps: [
        { type: "wait", minutes: 1440 },
        { type: "text", body: "Hi {first_name}, thanks for choosing {business}! If you have a minute, a quick review helps us a lot: {review_link}" },
      ],
    },
  },
  {
    key: "speed",
    name: "Reply to new website leads",
    description: "Text new website leads right away, then remind you to call if they're still new tomorrow.",
    input: {
      name: "Reply to new website leads",
      trigger: "lead_created",
      filter: { source: "website" },
      steps: [
        { type: "text", body: "Hi {first_name}, thanks for contacting {business}! We got your message and will be in touch shortly." },
        { type: "task", title: "Call {first_name} back", due_days: 1 },
      ],
    },
  },
  {
    key: "thanks",
    name: "Thank you after booking",
    description: "Tag new customers and add a task to prepare for the job.",
    input: {
      name: "Thank you after booking",
      trigger: "appointment_booked",
      steps: [
        { type: "tag", tag: "customer" },
        { type: "task", title: "Prepare for {first_name}'s {service}", due_days: 0 },
      ],
    },
  },
  {
    key: "winback",
    name: "Win back cancellations",
    description: "Three days after a cancellation, offer to rebook.",
    input: {
      name: "Win back cancellations",
      trigger: "appointment_cancelled",
      steps: [
        { type: "wait", minutes: 4320 },
        { type: "text", body: "Hi {first_name}, sorry we missed you. Want to pick a new time with {business}? Just reply to this text." },
      ],
    },
  },
];

/** One-line summary of a step for lists. */
export function stepSummary(s: Step) {
  switch (s.type) {
    case "wait": return `Wait ${waitLabel(s.minutes)}`;
    case "text": return "Send a text";
    case "task": return "Add a task";
    case "tag": return `Tag "${s.tag}"`;
    case "stage": return STEP_LABELS.stage;
    case "ai": return `AI: ${AI_TASK_LABELS[s.task].label.toLowerCase()}`;
  }
}
